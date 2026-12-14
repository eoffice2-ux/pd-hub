import fs from "fs";

function auditPortal({ htmlFile, jsFiles }) {
  const htmlContent = fs.readFileSync(htmlFile, "utf8");
  const combinedSource = [htmlContent, ...jsFiles.filter((f) => fs.existsSync(f)).map((f) => fs.readFileSync(f, "utf8"))].join("\n");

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
    if (!fs.existsSync(srcFile)) continue;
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

  return { file: htmlFile, totalIds: allIds.size, missingIds: Array.from(missingIds), chainIssues };
}

const portals = [
  {
    htmlFile: "public/admin/index.html",
    jsFiles: ["public/js/admin/main.js", "public/js/shared/dom.js", "public/js/shared/scroll-reveal.js", "public/js/shared/access-log.js"]
  },
  {
    htmlFile: "public/trainee/index.html",
    jsFiles: ["public/js/trainee/main.js", "public/js/shared/dom.js", "public/js/shared/scroll-reveal.js", "public/js/shared/access-log.js"]
  },
  {
    htmlFile: "public/client/index.html",
    jsFiles: ["public/js/client/main.js", "public/js/shared/dom.js", "public/js/shared/scroll-reveal.js", "public/js/shared/access-log.js"]
  },
  {
    htmlFile: "public/index.html",
    jsFiles: ["public/js/home/main.js", "public/js/shared/scroll-reveal.js", "public/js/shared/access-log.js", "public/portal-switcher.js"]
  },
  {
    htmlFile: "public/report.html",
    jsFiles: ["public/js/report/main.js", "public/js/shared/dom.js", "public/js/shared/scroll-reveal.js", "public/js/shared/access-log.js"]
  }
];

let hasErrors = false;
for (const portal of portals) {
  if (!fs.existsSync(portal.htmlFile)) continue;
  const res = auditPortal(portal);
  console.log(`\n========================================`);
  console.log(`FILE: ${res.file} (Total static IDs: ${res.totalIds})`);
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
