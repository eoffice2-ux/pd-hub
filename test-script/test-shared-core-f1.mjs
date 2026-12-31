/**
 * test-script/test-shared-core-f1.mjs
 * Lightweight unit & simulated-violation test suite for Phase F1 Layer 1 modules.
 */

import assert from "node:assert/strict";
import {
  VN_TIMEZONE,
  formatVnDate,
  formatVnDateTime,
  formatVnd,
  usToIsoDate,
  isoToUsDate
} from "../public/js/shared/date-format.js";
import {
  PORTAL_REGISTRY as FE_REG,
  canAccessPortal,
  getAuthorizedWorkPortals
} from "../public/js/shared/portal-registry.js";
import {
  PORTAL_REGISTRY as BE_REG,
  ALLOWED_PORTAL_IDS,
  canRoleAccessPortal
} from "../functions/_lib/auth/portal-registry.js";
import {
  ok,
  fail,
  conflict
} from "../functions/_lib/http/response.js";
import {
  parsePagination,
  extractPaginatedRows
} from "../functions/_lib/http/pagination.js";
import {
  requireString,
  requireEmail,
  requireIsoDate,
  requireEnum,
  assertVersionMatch
} from "../functions/_lib/http/validation.js";
import {
  checkRegistryParity,
  checkCrossPortalImport,
  checkBannedPatterns,
  checkCssZIndex,
  checkModalMount
} from "./audit-module-boundaries.mjs";

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`✅ ${name}`);
}

console.log("=== Phase F1 Shared Core Unit Tests ===");

// 1. date-format.js
await test("date-format: GMT+7 pinning & UTC midnight conversion", () => {
  assert.equal(VN_TIMEZONE, "Asia/Ho_Chi_Minh");
  // 2026-12-28T18:30:00Z = 2026-12-29 01:30 in GMT+7
  assert.equal(formatVnDate("2026-12-28T18:30:00Z"), "29/12/2026");
  assert.equal(formatVnDateTime("2026-12-28T18:30:00Z"), "29/12/2026 01:30");
  assert.equal(formatVnDate("invalid", "N/A"), "N/A");
});

await test("date-format: MM/DD/YYYY <-> YYYY-MM-DD round-trip & invalid rejection", () => {
  assert.equal(usToIsoDate("12/28/2026"), "2026-12-28");
  assert.equal(usToIsoDate("1/5/2026"), "2026-01-05");
  assert.equal(usToIsoDate("02/30/2026"), "");
  assert.equal(isoToUsDate("2026-12-28"), "12/28/2026");
  assert.equal(isoToUsDate("2026-02-30"), "");
});

await test("date-format: VND formatting", () => {
  const formatted = formatVnd(1500000);
  assert.match(formatted, /1\.500\.000/);
  assert.equal(formatVnd(null, { fallback: "-" }), "-");
});

// 2. portal-registry.js parity & access checks
await test("portal-registry: 1:1 frontend/backend parity & access rules", () => {
  assert.deepEqual(checkRegistryParity(FE_REG, BE_REG), []);
  assert.deepEqual(ALLOWED_PORTAL_IDS, ["home", "trainee", "client", "report", "admin"]);

  const adminPortal = FE_REG.find((p) => p.id === "admin");
  assert.equal(canAccessPortal(adminPortal, { roles: ["trainee"] }), false);
  assert.equal(canAccessPortal(adminPortal, { roles: ["admin"] }), true);

  assert.equal(canRoleAccessPortal("report", { roles: ["trainee"], permissions: {} }), false);
  assert.equal(canRoleAccessPortal("report", { roles: ["trainee"], permissions: { classroom_view_export: true } }), true);
  assert.equal(canRoleAccessPortal("client", { roles: ["client"] }), true);

  assert.deepEqual(getAuthorizedWorkPortals({ roles: ["trainee"] }).map((p) => p.id), ["trainee"]);
  assert.deepEqual(getAuthorizedWorkPortals({ roles: ["trainee", "client"] }).map((p) => p.id), ["trainee", "client"]);
  const adminWorks = getAuthorizedWorkPortals({ roles: ["admin"] }).map((p) => p.id);
  assert.ok(adminWorks.includes("admin") && adminWorks.length >= 2);
  assert.deepEqual(getAuthorizedWorkPortals({ roles: [] }).map((p) => p.id), []);
});

// 3. http/response.js
await test("http/response: ok, fail, conflict (409) + NO_STORE_HEADERS", async () => {
  const rOk = ok({ id: 1 });
  assert.equal(rOk.status, 200);
  assert.match(rOk.headers.get("cache-control") || "", /no-store/);
  assert.equal(rOk.headers.get("x-content-type-options"), "nosniff");
  assert.deepEqual(await rOk.json(), { success: true, data: { id: 1 } });

  const rFail = fail("Bad input", 422, "VALIDATION_ERROR");
  assert.equal(rFail.status, 422);
  assert.deepEqual(await rFail.json(), { success: false, error: "Bad input", code: "VALIDATION_ERROR" });

  const rConflict = conflict("Stale version", { updated_at: "2026-12-28T00:00:00Z" });
  assert.equal(rConflict.status, 409);
  const body = await rConflict.json();
  assert.equal(body.success, false);
  assert.equal(body.code, "CONFLICT");
  assert.equal(body.current.updated_at, "2026-12-28T00:00:00Z");
});

// 4. http/pagination.js
await test("http/pagination: clamping & COUNT(*) OVER() stripping", () => {
  assert.deepEqual(parsePagination("page=3&limit=20", { maxLimit: 50 }), { page: 3, limit: 20, offset: 40 });
  assert.deepEqual(parsePagination("page=-5&limit=999", { maxLimit: 50 }), { page: 1, limit: 50, offset: 0 });

  const result = extractPaginatedRows(
    [
      { id: 1, name: "A", _total_count: "42" },
      { id: 2, name: "B", _total_count: "42" }
    ],
    { page: 1, limit: 2 }
  );
  assert.equal(result.items.length, 2);
  assert.equal("_total_count" in result.items[0], false);
  assert.deepEqual(result.pagination, {
    page: 1,
    limit: 2,
    total: 42,
    totalPages: 21,
    hasNext: true,
    hasPrev: false
  });
});

// 5. http/validation.js
await test("http/validation: string, email, ISO date, enum & optimistic lock 409", () => {
  assert.equal(requireString("  hello ", "name").value, "hello");
  assert.equal(requireString("   ", "name").ok, false);

  assert.equal(requireEmail(" User @EIU.EDU.VN ").value, "user@eiu.edu.vn");
  assert.equal(requireEmail("not-an-email").ok, false);

  assert.equal(requireIsoDate("2026-12-28").ok, true);
  assert.equal(requireIsoDate("2026-02-30").ok, false);

  assert.equal(requireEnum("draft", ["draft", "approved"], "status").ok, true);
  assert.equal(requireEnum("hacked", ["draft", "approved"], "status").ok, false);

  assert.equal(assertVersionMatch("2026-12-28T10:00:00Z", "2026-12-28T10:00:00.000Z").ok, true);
  const mismatch = assertVersionMatch("2026-12-28T10:00:00Z", "2026-12-28T10:05:00Z");
  assert.equal(mismatch.ok, false);
  assert.equal(mismatch.status, 409);
  assert.equal(mismatch.code, "OPTIMISTIC_LOCK_CONFLICT");
});

// 6. audit-module-boundaries.mjs simulated violation detection
await test("audit-module-boundaries: detects simulated violations", () => {
  assert.equal(checkRegistryParity([{ id: "pd", path: "/pd/" }], []).length, 1);
  assert.equal(checkCrossPortalImport("public/js/pd/main.js", `import { x } from "../report/main.js";`).length, 1);
  assert.equal(checkBannedPatterns("functions/api/pd/list.js", `await Promise.all([queryPostgres(env, "SELECT 1")]);`).length, 1);
  assert.equal(checkBannedPatterns("functions/api/pd/list.js", `return new Response(JSON.stringify({ ok: true }));`).length, 1);
  assert.equal(checkCssZIndex("public/css/portal-pd.css", `.bad { z-index: 9999; }`).length, 1);
  assert.equal(checkModalMount("public/pd/index.html", `<main><div role="dialog"></div></main>`).length, 1);
});

console.log(`\nResult: ${passed} passed, 0 failed.`);
