/**
 * test-script/audit-module-boundaries.mjs
 * Pure Node ESM audit script enforcing Layer 1 / Layer 2 architecture boundaries,
 * 1:1 Portal Registry parity, banned duplicate patterns, z-index scale, and modal mounts.
 */

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const KNOWN_PORTALS = ["home", "trainee", "client", "report", "admin", "pd"];

// Documented legacy baseline allowlist (existing Production files queued for F2 or deferred).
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
    "public/oce-theme.css",
    "public/css/portal-trainee.css",
    "public/css/portal-client.css",
    "public/css/portal-report.css",
    "public/css/portal-admin.css"
  ]),
  modalMount: new Set([
    "public/trainee/index.html"
  ])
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

  if (errors.length > 0) {
    console.error(`\n❌ Boundary audit failed (${errors.length} violation(s)):`);
    for (const e of errors) console.error(`  - ${e}`);
    process.exit(1);
  }

  console.log(`✅ Cross-portal imports: 0 violations.`);
  console.log(`✅ Shared Layer 1 CSS/JS/Backend: 0 violations.`);
  console.log(`ℹ️ Legacy allowlist items tracked for F2/deferred: ${legacySkipped}.`);
  console.log(`\nResult: PASS (exit 0)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runCliAudit().catch((err) => {
    console.error("❌ Audit crashed:", err);
    process.exit(1);
  });
}
