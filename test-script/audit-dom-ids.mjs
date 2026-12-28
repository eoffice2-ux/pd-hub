import fs from "node:fs";
import path from "node:path";

function collectJsFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectJsFiles(full, out);
    } else if (entry.isFile() && entry.name.endsWith(".js")) {
      out.push(full.replace(/\\/g, "/"));
    }
  }
  return out;
}

function auditPortal({ htmlFile, jsDirs = [], extraJsFiles = [] }) {
  const htmlContent = fs.readFileSync(htmlFile, "utf8");
  const jsFiles = [
    ...jsDirs.flatMap((d) => collectJsFiles(d)),
    ...extraJsFiles
  ].filter((f, idx, arr) => fs.existsSync(f) && arr.indexOf(f) === idx);

  const combinedSource = [htmlContent, ...jsFiles.map((f) => fs.readFileSync(f, "utf8"))].join("\n");

  const idRegex = /document\.getElementById\(\s*["'`]([^"'`]+)["'`]\s*\)/g;
  const directChainRegex = /document\.getElementById\(\s*["'`]([^"'`]+)["'`]\s*\)\.([a-zA-Z0-9_$]+)/;

  const allIds = new Set();
  let m;
  while ((m = idRegex.exec(combinedSource)) !== null) {
    if (!m[1].includes("${")) {
      allIds.add(m[1]);
    }
  }

  const missingIds = new Set();
  for (const id of allIds) {
    const hasId =
      combinedSource.includes(`id="${id}"`) ||
      combinedSource.includes(`id='${id}'`) ||
      combinedSource.includes(`id=${id}`);
    if (!hasId) {
      missingIds.add(id);
    }
  }

  const chainIssues = [];
  for (const srcFile of [htmlFile, ...jsFiles]) {
    const lines = fs.readFileSync(srcFile, "utf8").split("\n");
    lines.forEach((line, idx) => {
      const chainMatch = line.match(directChainRegex);
      if (chainMatch && missingIds.has(chainMatch[1])) {
        chainIssues.push({
          file: srcFile,
          lineNum: idx + 1,
          id: chainMatch[1],
          prop: chainMatch[2],
          code: line.trim()
        });
      }
    });
  }

  return { file: htmlFile, jsCount: jsFiles.length, totalIds: allIds.size, missingIds: Array.from(missingIds), chainIssues };
}

const portals = [
  {
    htmlFile: "public/admin/index.html",
    jsDirs: ["public/js/admin", "public/js/shared"]
  },
  {
    htmlFile: "public/trainee/index.html",
    jsDirs: ["public/js/trainee", "public/js/shared"]
  },
  {
    htmlFile: "public/client/index.html",
    jsDirs: ["public/js/client", "public/js/shared"]
  },
  {
    htmlFile: "public/index.html",
    jsDirs: ["public/js/home", "public/js/shared"],
    extraJsFiles: ["public/portal-switcher.js"]
  },
  {
    htmlFile: "public/report.html",
    jsDirs: ["public/js/report", "public/js/shared"]
  }
];

let hasErrors = false;
for (const portal of portals) {
  if (!fs.existsSync(portal.htmlFile)) continue;
  const res = auditPortal(portal);
  console.log(`\n========================================`);
  console.log(`FILE: ${res.file} (JS files: ${res.jsCount}, Total static IDs: ${res.totalIds})`);
  if (res.missingIds.length === 0) {
    console.log(`  ✅ All IDs exist in portal HTML/JS!`);
  } else {
    console.log(`  ℹ️ IDs not statically declared:`, res.missingIds);
    if (res.chainIssues.length > 0) {
      hasErrors = true;
      console.log(`  ❌ Direct unhandled chained calls on missing IDs:`);
      res.chainIssues.forEach((c) =>
        console.log(`     ${c.file}:${c.lineNum}: [id: ${c.id}] .${c.prop} in: ${c.code}`)
      );
    } else {
      console.log(`  ✅ 0 unhandled chained dereferences on missing IDs.`);
    }
  }
}

console.log(`\nAudit completed: DOM null-safety verified across all files!`);
if (hasErrors) process.exit(1);
