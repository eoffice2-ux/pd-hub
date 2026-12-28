/**
 * test-script/audit-module-boundaries.mjs
 * Pure Node ESM audit script enforcing Layer 1 / Layer 2 architecture boundaries,
 * 1:1 Portal Registry parity, banned duplicate patterns, z-index scale, modal mounts,
 * plus Wave 1 anti-regression thresholds (window.*, inline on*=, bootstrap.bundle.min.js,
 * legacy Indigo hex, <= 600 lines/file, and zero internal circular imports).
 */

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const KNOWN_PORTALS = ["home", "trainee", "client", "report", "admin", "pd"];

// Documented legacy baseline allowlist (existing Production files queued for Waves 2–6b).
// New files (especially /pd/) have ZERO exemptions.
const LEGACY_ALLOWLIST = {
  bannedDuplicate: new Set([
    "functions/api/health.js",
    "functions/api/auth/logout.js",
    "functions/api/debug/psql/table.js",
    "functions/api/auth/oauth/callback.js",
    "functions/api/report/feedback-reminder.js",
    "functions/_lib/otp.js",
    "functions/_lib/webhook-email.js"
  ]),
  cssZIndex: new Set([
    "public/css/portal-trainee.css",
    "public/css/portal-client.css",
    "public/css/portal-report.css",
    "public/css/portal-admin.css"
  ]),
  modalMount: new Set([
    "public/trainee/index.html"
  ])
};

// Monoliths allowed > 600 lines until their respective vertical-split wave completes.
const LEGACY_MONOLITH_ALLOWLIST = new Set([
  "public/js/client/main.js",
  "public/js/trainee/main.js",
  "public/js/admin/main.js",
  "public/js/report/main.js"
]);

// Wave-tightening anti-regression ceilings (tighten down to 0 by dev-pt-06b).
const THRESHOLDS = {
  maxWindowExports: 209,
  maxInlineHandlers: 248,
  maxBootstrapJsTags: 3,
  maxIndigoHex: 14,
  maxPortalJsLines: 600
};

function norm(p) {
  return String(p || "").replace(/\\/g, "/");
}

function walkFiles(dir, exts, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, exts, out);
    } else if (entry.isFile() && exts.some((ext) => entry.name.endsWith(ext))) {
      out.push(norm(full));
    }
  }
  return out;
}

export function checkRegistryParity(feRegistry, beRegistry) {
  const errors = [];
  const feMap = new Map((feRegistry || []).map((p) => [p.id, p.path]));
  const beMap = new Map((beRegistry || []).map((p) => [p.id, p.path]));

  for (const [id, fePath] of feMap.entries()) {
    if (!beMap.has(id)) {
      errors.push(`Portal id "${id}" exists in frontend registry but missing in backend registry.`);
    } else if (beMap.get(id) !== fePath) {
      errors.push(`Portal "${id}" path mismatch: frontend="${fePath}" vs backend="${beMap.get(id)}".`);
    }
  }
  for (const id of beMap.keys()) {
    if (!feMap.has(id)) {
      errors.push(`Portal id "${id}" exists in backend registry but missing in frontend registry.`);
    }
  }
  return errors;
}

export function checkCrossPortalImport(filePath, sourceText) {
  const normalized = norm(filePath);
  const feMatch = normalized.match(/^public\/js\/([^/]+)\//);
  const beMatch = normalized.match(/^functions\/api\/([^/]+)\//);
  const ownerPortal = feMatch?.[1] || beMatch?.[1] || null;
  if (!ownerPortal || !KNOWN_PORTALS.includes(ownerPortal)) return [];

  const violations = [];
  const importRegex = /(?:import\s+[^"']*from\s+|import\s*\(\s*)["']([^"']+)["']/g;
  const lines = String(sourceText || "").split(/\r?\n/);

  lines.forEach((line, idx) => {
    let m;
    while ((m = importRegex.exec(line)) !== null) {
      const spec = m[1];
      for (const other of KNOWN_PORTALS) {
        if (other === ownerPortal) continue;
        const hitsOtherFe = spec.includes(`/js/${other}/`) || spec.startsWith(`../${other}/`);
        const hitsOtherBe = spec.includes(`/api/${other}/`);
        if (hitsOtherFe || hitsOtherBe) {
          violations.push(`${normalized}:${idx + 1}: Cross-portal import "${spec}" from "${ownerPortal}" -> "${other}"`);
        }
      }
    }
  });

  return violations;
}

export function checkBannedPatterns(filePath, sourceText) {
  const normalized = norm(filePath);
  const violations = [];
  const lines = String(sourceText || "").split(/\r?\n/);

  const isSharedFe = normalized.startsWith("public/js/shared/");
  const isApi = normalized.startsWith("functions/api/");
  const isBackend = normalized.startsWith("functions/");

  lines.forEach((line, idx) => {
    if (!isSharedFe && /\bfunction\s+escapeHtml\s*\(/.test(line)) {
      violations.push(`${normalized}:${idx + 1}: Duplicate escapeHtml() outside public/js/shared/`);
    }
    if (isApi && /new\s+Response\s*\(\s*JSON\.stringify\s*\(/.test(line)) {
      violations.push(`${normalized}:${idx + 1}: Inline new Response(JSON.stringify(...)) — use http/response.js or jsonResponse()`);
    }
  });

  if (isBackend) {
    const promiseAllRegex = /Promise\.all\s*\(\s*\[[\s\S]*?\]\s*\)/g;
    let m;
    while ((m = promiseAllRegex.exec(String(sourceText || ""))) !== null) {
      if (m[0].includes("queryPostgres")) {
        const lineNum = String(sourceText).slice(0, m.index).split(/\r?\n/).length;
        violations.push(`${normalized}:${lineNum}: Promise.all() calling queryPostgres on shared request pg.Client`);
      }
    }
  }

  return violations;
}

export function checkCssZIndex(filePath, cssText) {
  const normalized = norm(filePath);
  const violations = [];
  const lines = String(cssText || "").split(/\r?\n/);
  lines.forEach((line, idx) => {
    const m = line.match(/z-index\s*:\s*([0-9]+)\b/i);
    if (!m) return;
    const val = Number(m[1]);
    if (val > 10) {
      violations.push(`${normalized}:${idx + 1}: Hardcoded z-index: ${val} (> 10) — use var(--z-*) token`);
    }
  });
  return violations;
}

export function checkModalMount(filePath, htmlText) {
  const normalized = norm(filePath);
  const violations = [];
  const text = String(htmlText || "");
  const mainRegex = /<main\b[^>]*>([\s\S]*?)<\/main>/gi;
  let m;
  while ((m = mainRegex.exec(text)) !== null) {
    const block = m[1];
    if (/\bclass=["'][^"']*\bmodal\b[^"']*["']/.test(block) || /\brole=["']dialog["']/.test(block)) {
      const lineNum = text.slice(0, m.index).split(/\r?\n/).length;
      violations.push(`${normalized}:${lineNum}: Modal/dialog mounted inside <main> — must mount into #appModalRoot under <body>`);
    }
  }
  const panelRegex = /<section\b[^>]*class=["'][^"']*\bpanel\b[^"']*["'][^>]*>([\s\S]*?)<\/section>/gi;
  while ((m = panelRegex.exec(text)) !== null) {
    const block = m[1];
    if (/\brole=["']dialog["']/.test(block) || /\bclass=["'][^"']*\brole-modal-overlay\b/.test(block)) {
      const lineNum = text.slice(0, m.index).split(/\r?\n/).length;
      violations.push(`${normalized}:${lineNum}: Modal/dialog mounted inside .panel tab container`);
    }
  }
  return violations;
}

function findCircularImports(portalFiles) {
  const graph = new Map();
  const importRegex = /import\s+(?:[^"']*from\s+)?["'](\.[^"']+)["']/g;
  const fileSet = new Set(portalFiles.map((f) => path.resolve(f)));

  for (const file of portalFiles) {
    const abs = path.resolve(file);
    const dir = path.dirname(abs);
    const text = fs.readFileSync(file, "utf8");
    const deps = [];
    let m;
    while ((m = importRegex.exec(text)) !== null) {
      const resolved = path.resolve(dir, m[1]);
      if (fileSet.has(resolved)) deps.push(resolved);
    }
    graph.set(abs, deps);
  }

  const cycles = [];
  const visiting = new Set();
  const visited = new Set();

  function dfs(node, trail) {
    if (visiting.has(node)) {
      cycles.push([...trail.slice(trail.indexOf(node)), node].map((n) => norm(path.relative(process.cwd(), n))).join(" -> "));
      return;
    }
    if (visited.has(node)) return;
    visiting.add(node);
    for (const dep of graph.get(node) || []) {
      dfs(dep, [...trail, node]);
    }
    visiting.delete(node);
    visited.add(node);
  }

  for (const node of graph.keys()) dfs(node, []);
  return cycles;
}

function countMetrics() {
  const portalJs = KNOWN_PORTALS.flatMap((p) => walkFiles(`public/js/${p}`, [".js"]));
  const htmlFiles = walkFiles("public", [".html"]);
  const cssFiles = walkFiles("public/css", [".css"]).concat(
    ["public/oce-theme.css", "public/dev-theme.css"].filter((f) => fs.existsSync(f))
  );

  let windowExports = 0;
  let inlineHandlers = 0;
  let bootstrapJsTags = 0;
  let indigoHex = 0;

  for (const file of portalJs) {
    const text = fs.readFileSync(file, "utf8");
    const assignMatches = text.matchAll(/Object\.assign\(\s*window\s*,\s*\{([\s\S]*?)\}\s*\)/g);
    for (const m of assignMatches) {
      const keys = m[1].split(",").map((s) => s.trim()).filter((s) => s && !s.startsWith("//"));
      windowExports += keys.length;
    }
    const directMatches = text.match(/\bwindow\.[a-zA-Z_$][a-zA-Z0-9_$]*\s*=/g) || [];
    windowExports += directMatches.length;
    inlineHandlers += (text.match(/\bon(?:click|change|input|keydown|keyup|submit)\s*=/gi) || []).length;
  }

  for (const file of htmlFiles) {
    const text = fs.readFileSync(file, "utf8");
    inlineHandlers += (text.match(/\bon(?:click|change|input|keydown|keyup|submit)\s*=/gi) || []).length;
    bootstrapJsTags += (text.match(/bootstrap\.bundle\.min\.js/gi) || []).length;
    indigoHex += (text.match(/#(?:4f46e5|3730a3)\b/gi) || []).length;
  }

  for (const file of cssFiles) {
    const text = fs.readFileSync(file, "utf8");
    indigoHex += (text.match(/#(?:4f46e5|3730a3)\b/gi) || []).length;
  }

  return { portalJs, windowExports, inlineHandlers, bootstrapJsTags, indigoHex };
}

async function runCliAudit() {
  console.log("=== Module Boundaries & Architecture Audit ===");
  const errors = [];
  let legacySkipped = 0;

  // 1. Registry 1:1 Parity
  const feRegUrl = pathToFileURL(path.resolve("public/js/shared/portal-registry.js")).href;
  const beRegUrl = pathToFileURL(path.resolve("functions/_lib/auth/portal-registry.js")).href;
  const { PORTAL_REGISTRY: feRegistry } = await import(feRegUrl);
  const { PORTAL_REGISTRY: beRegistry } = await import(beRegUrl);
  const parityErrors = checkRegistryParity(feRegistry, beRegistry);
  if (parityErrors.length === 0) {
    console.log(`✅ Portal registry parity OK (${feRegistry.length} portals matched 1:1).`);
  } else {
    errors.push(...parityErrors);
  }

  // 2. Cross-portal imports & banned patterns
  const jsFiles = [
    ...walkFiles("public/js", [".js"]),
    ...walkFiles("functions", [".js"]),
    "public/portal-switcher.js"
  ].filter((f) => fs.existsSync(f));

  for (const file of jsFiles) {
    const text = fs.readFileSync(file, "utf8");
    errors.push(...checkCrossPortalImport(file, text));
    const banned = checkBannedPatterns(file, text);
    if (banned.length > 0) {
      if (LEGACY_ALLOWLIST.bannedDuplicate.has(file)) {
        legacySkipped += banned.length;
      } else {
        errors.push(...banned);
      }
    }
  }

  // 3. CSS z-index scale
  const cssFiles = walkFiles("public/css", [".css"]).concat(
    ["public/oce-theme.css", "public/dev-theme.css"].filter((f) => fs.existsSync(f))
  );
  for (const file of cssFiles) {
    const text = fs.readFileSync(file, "utf8");
    const zIssues = checkCssZIndex(file, text);
    if (zIssues.length > 0) {
      if (LEGACY_ALLOWLIST.cssZIndex.has(file)) {
        legacySkipped += zIssues.length;
      } else {
        errors.push(...zIssues);
      }
    }
  }

  // 4. Modal DOM mount check
  const htmlFiles = walkFiles("public", [".html"]);
  for (const file of htmlFiles) {
    const text = fs.readFileSync(file, "utf8");
    const mIssues = checkModalMount(file, text);
    if (mIssues.length > 0) {
      if (LEGACY_ALLOWLIST.modalMount.has(file)) {
        legacySkipped += mIssues.length;
      } else {
        errors.push(...mIssues);
      }
    }
  }

  // 5. Wave 1 anti-regression thresholds & vertical modularization checks
  const { portalJs, windowExports, inlineHandlers, bootstrapJsTags, indigoHex } = countMetrics();
  for (const file of portalJs) {
    if (LEGACY_MONOLITH_ALLOWLIST.has(file)) continue;
    const lineCount = fs.readFileSync(file, "utf8").split(/\r?\n/).length;
    if (lineCount > THRESHOLDS.maxPortalJsLines) {
      errors.push(`${file}: ${lineCount} lines exceeds hard cap ${THRESHOLDS.maxPortalJsLines}`);
    }
  }

  const cycles = [];
  for (const p of KNOWN_PORTALS) {
    const files = walkFiles(`public/js/${p}`, [".js"]);
    if (files.length > 1) cycles.push(...findCircularImports(files));
  }
  if (cycles.length > 0) {
    cycles.forEach((c) => errors.push(`Circular import detected: ${c}`));
  }

  if (windowExports > THRESHOLDS.maxWindowExports) {
    errors.push(`window.* portal exports (${windowExports}) exceeded ceiling (${THRESHOLDS.maxWindowExports})`);
  }
  if (inlineHandlers > THRESHOLDS.maxInlineHandlers) {
    errors.push(`Inline on*= handlers (${inlineHandlers}) exceeded ceiling (${THRESHOLDS.maxInlineHandlers})`);
  }
  if (bootstrapJsTags > THRESHOLDS.maxBootstrapJsTags) {
    errors.push(`bootstrap.bundle.min.js tags (${bootstrapJsTags}) exceeded ceiling (${THRESHOLDS.maxBootstrapJsTags})`);
  }
  if (indigoHex > THRESHOLDS.maxIndigoHex) {
    errors.push(`Legacy Indigo hex (${indigoHex}) exceeded ceiling (${THRESHOLDS.maxIndigoHex})`);
  }

  if (errors.length > 0) {
    console.error(`\n❌ Boundary audit failed (${errors.length} violation(s)):`);
    for (const e of errors) console.error(`  - ${e}`);
    process.exit(1);
  }

  console.log(`✅ Cross-portal imports: 0 violations.`);
  console.log(`✅ Circular internal imports: 0 violations.`);
  console.log(`✅ Thresholds OK: window.*=${windowExports}/${THRESHOLDS.maxWindowExports}, on*==${inlineHandlers}/${THRESHOLDS.maxInlineHandlers}, bs.js=${bootstrapJsTags}/${THRESHOLDS.maxBootstrapJsTags}, indigo=${indigoHex}/${THRESHOLDS.maxIndigoHex}`);
  console.log(`ℹ️ Legacy allowlist items tracked for F2/deferred: ${legacySkipped}.`);
  console.log(`\nResult: PASS (exit 0)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runCliAudit().catch((err) => {
    console.error("❌ Audit crashed:", err);
    process.exit(1);
  });
}
