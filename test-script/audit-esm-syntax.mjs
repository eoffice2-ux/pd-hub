import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

function collectJsFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectJsFiles(full, out);
    } else if (entry.isFile() && entry.name.endsWith(".js")) {
      out.push(full);
    }
  }
  return out;
}

const files = [
  ...collectJsFiles("public/js"),
  "public/portal-switcher.js"
].filter((f) => fs.existsSync(f));

console.log(`=== ESM & Browser JS Syntax Audit (${files.length} files) ===`);
let failed = 0;

for (const file of files) {
  try {
    execFileSync(process.execPath, ["--check", file], { stdio: "pipe" });
    console.log(`✅ ${file}`);
  } catch (err) {
    failed++;
    console.error(`❌ ${file}: ${err.stderr?.toString() || err.message}`);
  }
}

console.log(`\nResult: ${files.length - failed} passed, ${failed} failed.`);
process.exit(failed > 0 ? 1 : 0);
