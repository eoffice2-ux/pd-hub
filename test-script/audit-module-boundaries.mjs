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
  bannedDuplicate: new Set([]),
  cssZIndex: new Set([]),
  modalMount: new Set([])
};

// Monoliths allowed > 600 lines until their respective vertical-split wave completes.
const LEGACY_MONOLITH_ALLOWLIST = new Set([]);

// Wave-tightening anti-regression ceilings — ALL LOCKED AT 0 as of Wave 6b!
const THRESHOLDS = {
  maxWindowExports: 0,
  maxInlineHandlers: 0,
  maxBootstrapJsTags: 0,
  maxIndigoHex: 0,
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

  const isSharedEscape =
    normalized.startsWith("public/js/shared/") ||
    normalized === "functions/_lib/html-escape.js";
  const isApi = normalized.startsWith("functions/api/");
  const isBackend = normalized.startsWith("functions/");

  lines.forEach((line, idx) => {
    if (!isSharedEscape && /\bfunction\s+escapeHtml\s*\(/.test(line)) {
      violations.push(`${normalized}:${idx + 1}: Duplicate escapeHtml() outside shared helpers`);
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
    const directMatches = text.match(/\bwindow\.[a-zA-Z_$][a-zA-Z0-9_$]*\s*=(?!=)/g) || [];
    windowExports += directMatches.length;
    inlineHandlers += (text.match(/\bon(?:click|change|input|keydown|keyup|submit)\s*=/gi) || []).length;
  }

  for (const file of htmlFiles) {
    const text = fs.readFileSync(file, "utf8");
    inlineHandlers += (text.match(/\bon(?:click|change|input|keydown|keyup|submit)\s*=/gi) || []).length;
    bootstrapJsTags += (text.match(/bootstrap\.bundle\.min\.js/gi) || []).length;
    indigoHex += (text.match(/#(?:4f46e5|3730a3)\b|rgba?\(\s*(?:79\s*,\s*70\s*,\s*229|55\s*,\s*48\s*,\s*163)\b/gi) || []).length;
  }

  for (const file of cssFiles) {
    const text = fs.readFileSync(file, "utf8");
    indigoHex += (text.match(/#(?:4f46e5|3730a3)\b|rgba?\(\s*(?:79\s*,\s*70\s*,\s*229|55\s*,\s*48\s*,\s*163)\b/gi) || []).length;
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

  // 6. Phase 09f static architecture, cache & shell gates
  const p9fIssues = [];
  const profileBtnBanTargets = [
    ...htmlFiles,
    ...["admin", "client", "report", "trainee"].flatMap((p) => walkFiles(`public/js/${p}`, [".js"]))
  ];
  const profileBtnRe = /\bid=["']profileBtn["']|getElementById\s*\(\s*["']profileBtn["']\s*\)|#profileBtn\b/;
  for (const file of profileBtnBanTargets) {
    const text = fs.readFileSync(file, "utf8");
    if (profileBtnRe.test(text)) {
      p9fIssues.push(`${file}: Orphan #profileBtn reference banned — use portal-shell.js profile item`);
    }
  }

  const headerMainCardRe = /<header\b[^>]*class=["'][^"']*\bpd-main-card-header\b/i;
  for (const file of [...htmlFiles, ...walkFiles("public/js", [".js"])]) {
    const text = fs.readFileSync(file, "utf8");
    if (headerMainCardRe.test(text)) {
      p9fIssues.push(`${file}: <header class="pd-main-card-header"> banned — use <div class="pd-main-card-header">`);
    }
  }

  for (const portal of ["admin", "client", "report", "trainee"]) {
    const pFiles = walkFiles(`public/js/${portal}`, [".js"]);
    const combined = pFiles.map((f) => fs.readFileSync(f, "utf8")).join("\n");
    if (!combined.includes("shared/ui/portal-shell.js")) {
      p9fIssues.push(`public/js/${portal}/: Missing import of shared/ui/portal-shell.js`);
    }
    if (!combined.includes("shared/ui/unified-profile.js")) {
      p9fIssues.push(`public/js/${portal}/: Missing import of shared/ui/unified-profile.js`);
    }
    if (!/enableEiuAcademicFields\s*:\s*true/.test(combined)) {
      p9fIssues.push(`public/js/${portal}/: Must pass enableEiuAcademicFields: true`);
    }
  }

  const headersPath = "public/_headers";
  if (!fs.existsSync(headersPath)) {
    p9fIssues.push(`${headersPath}: Missing _headers file`);
  } else {
    const headersText = fs.readFileSync(headersPath, "utf8");
    const blocks = headersText.split(/\r?\n\s*\r?\n/);
    const getRule = (route) => {
      for (const blk of blocks) {
        const ls = blk.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        if (ls[0] === route) return ls.slice(1).join(" ");
      }
      return "";
    };
    for (const r of ["/css/*", "/js/*", "/oce-theme.css", "/dev-theme.css", "/portal-switcher.js"]) {
      const rule = getRule(r);
      if (!rule.includes("max-age=0, must-revalidate")) {
        p9fIssues.push(`${headersPath}: Route "${r}" must set max-age=0, must-revalidate`);
      }
    }
    const assetsRule = getRule("/assets/*");
    if (!assetsRule.includes("max-age=86400")) {
      p9fIssues.push(`${headersPath}: Route "/assets/*" should retain long-term cache (max-age=86400)`);
    }
  }

  for (const pf of ["public/js/shared/ui/unified-profile.js", "public/js/shared/ui/unified-profile-fields.js"]) {
    if (!fs.existsSync(pf)) continue;
    const text = fs.readFileSync(pf, "utf8");
    if (text.includes("data-profile-roles") || text.includes("profile.section.account") || text.includes("Tài khoản và Phân quyền")) {
      p9fIssues.push(`${pf}: Must NOT render RBAC card ("Tài khoản và Phân quyền" / data-profile-roles)`);
    }
  }

  const entrypoints = [
    "public/index.html",
    "public/admin/index.html",
    "public/client/index.html",
    "public/trainee/index.html",
    "public/report.html"
  ];
  for (const ep of entrypoints) {
    const text = fs.existsSync(ep) ? fs.readFileSync(ep, "utf8") : "";
    if (!/<meta\s+name=["']format-detection["'][^>]*telephone=no/i.test(text)) {
      p9fIssues.push(`${ep}: Missing <meta name="format-detection" content="telephone=no, ...">`);
    }
  }
  errors.push(...p9fIssues);

  // 7. Phase 09g deploy version stamp & force-refresh gates
  const p9gIssues = [];
  let stampedVersion = "";
  const versionJsonPath = "public/version.json";
  if (!fs.existsSync(versionJsonPath)) {
    p9gIssues.push(`${versionJsonPath}: Missing version.json — run npm run stamp:version`);
  } else {
    try {
      const parsed = JSON.parse(fs.readFileSync(versionJsonPath, "utf8"));
      stampedVersion = String(parsed?.version || "").trim();
      if (!stampedVersion) p9gIssues.push(`${versionJsonPath}: Missing non-empty "version" field`);
    } catch (err) {
      p9gIssues.push(`${versionJsonPath}: Invalid JSON (${err.message})`);
    }
  }

  if (fs.existsSync(headersPath)) {
    const headersText = fs.readFileSync(headersPath, "utf8");
    const blocks = headersText.split(/\r?\n\s*\r?\n/);
    let versionRule = "";
    for (const blk of blocks) {
      const ls = blk.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      if (ls[0] === "/version.json") versionRule = ls.slice(1).join(" ");
    }
    if (!versionRule.includes("no-store")) {
      p9gIssues.push(`${headersPath}: Route "/version.json" must include no-store`);
    }
  }

  if (stampedVersion) {
    const metaRe = new RegExp(`<meta\\s+name=["']pd-build-version["']\\s+content=["']${stampedVersion.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["']`, "i");
    for (const ep of entrypoints) {
      const text = fs.existsSync(ep) ? fs.readFileSync(ep, "utf8") : "";
      if (!metaRe.test(text)) {
        p9gIssues.push(`${ep}: Missing or mismatched <meta name="pd-build-version" content="${stampedVersion}">`);
      }
    }
  }

  for (const portal of ["home", "admin", "client", "report", "trainee"]) {
    const mainPath = `public/js/${portal}/main.js`;
    const mainText = fs.existsSync(mainPath) ? fs.readFileSync(mainPath, "utf8") : "";
    if (!mainText.includes("shared/version-guard.js") || !mainText.includes("initVersionGuard(")) {
      p9gIssues.push(`${mainPath}: Must import shared/version-guard.js and call initVersionGuard()`);
    }
  }

  const vgPath = "public/js/shared/version-guard.js";
  if (fs.existsSync(vgPath)) {
    const vgLines = fs.readFileSync(vgPath, "utf8").split(/\r?\n/).length;
    if (vgLines > 250) {
      p9gIssues.push(`${vgPath}: ${vgLines} lines exceeds 250-line cap`);
    }
  } else {
    p9gIssues.push(`${vgPath}: Missing shared force-refresh client`);
  }
  errors.push(...p9gIssues);

  // 8. Phase 09h loading-overlay & zero-reload save gates
  const p9hIssues = [];
  const loPath = "public/js/shared/ui/loading-overlay.js";
  if (!fs.existsSync(loPath)) {
    p9hIssues.push(`${loPath}: Missing unified Layer 1 loading overlay`);
  } else {
    const loText = fs.readFileSync(loPath, "utf8");
    const loLines = loText.split(/\r?\n/).length;
    if (loLines > 250) p9hIssues.push(`${loPath}: ${loLines} lines exceeds 250-line cap`);
    if (!loText.includes("export async function withGlobalLoading")) {
      p9hIssues.push(`${loPath}: Missing withGlobalLoading export`);
    }
  }
  const saveModules = [
    "public/js/admin/pending-orgs.js",
    "public/js/admin/roles-rbac.js",
    "public/js/admin/oauth-settings.js",
    "public/js/report/business-roles.js",
    "public/js/report/ip-whitelist.js",
    "public/js/report/enrollment.js",
    "public/js/report/checkin-feedback.js",
    "public/js/client/profile.js",
    "public/js/client/inquiry.js",
    "public/js/trainee/profile-org.js",
    "public/js/trainee/courses.js",
    "public/js/trainee/feedback.js",
    "public/js/shared/ui/unified-profile.js"
  ];
  for (const sm of saveModules) {
    if (!fs.existsSync(sm)) continue;
    const text = fs.readFileSync(sm, "utf8");
    if (/location\.reload\s*\(/.test(text)) {
      p9hIssues.push(`${sm}: location.reload() banned inside save module — use in-place refresh`);
    }
  }
  errors.push(...p9hIssues);

  // Phase 09i gates: policy migration, #psPolicyBtn in portal-switcher, new Layer 1 modules <= 600L
  const p9iIssues = [];
  if (!fs.existsSync("sql_migrations/04_policy_versions_and_consents.sql")) {
    p9iIssues.push("Missing sql_migrations/04_policy_versions_and_consents.sql");
  }
  const switcherSrc = fs.readFileSync("public/portal-switcher.js", "utf8");
  if (!switcherSrc.includes('id="psPolicyBtn"') || !switcherSrc.includes("pd:open-policy")) {
    p9iIssues.push("public/portal-switcher.js missing #psPolicyBtn / pd:open-policy dispatch");
  }
  for (const mod of [
    "public/js/shared/policy-content.js",
    "public/js/shared/ui/unified-profile-validation.js",
    "public/js/shared/ui/policy-consent.js",
    "public/js/shared/ui/onboarding-gate.js",
    "public/js/admin/policy-settings.js"
  ]) {
    if (!fs.existsSync(mod)) {
      p9iIssues.push(`Missing Phase 09i module: ${mod}`);
    } else {
      const cnt = fs.readFileSync(mod, "utf8").split(/\r?\n/).length;
      if (cnt > 600) p9iIssues.push(`${mod}: ${cnt} lines exceeds 600-line cap`);
    }
  }
  errors.push(...p9iIssues);

  if (errors.length > 0) {
    console.error(`\n❌ Boundary audit failed (${errors.length} violation(s)):`);
    for (const e of errors) console.error(`  - ${e}`);
    process.exit(1);
  }

  console.log(`✅ Cross-portal imports: 0 violations.`);
  console.log(`✅ Circular internal imports: 0 violations.`);
  console.log(`✅ Phase 09f static gates: 0 violations (shell, #profileBtn, <header>, _headers, RBAC card, format-detection).`);
  console.log(`✅ Phase 09g version gates: 0 violations (version.json, /version.json no-store, 5 meta tags, 5 initVersionGuard).`);
  console.log(`✅ Phase 09h loading/SPA gates: 0 violations (loading-overlay.js <= 250L, 0 save-path reloads).`);
  console.log(`✅ Phase 09i policy/validation gates: 0 violations (migration 04, #psPolicyBtn, new modules <= 600L).`);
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
