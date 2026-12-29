/**
 * test-script/test-f2-2-fixes.mjs
 * Verification tests for Phase F2.2 targeted backend & frontend bug fixes.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import { formatVNDateTime } from "../functions/_lib/user-roles.js";
import { runSequential, runWithIndependentDb } from "../functions/_lib/postgres.js";
import { checkBannedPatterns, checkModalMount } from "./audit-module-boundaries.mjs";

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`✅ ${name}`);
}

console.log("=== Phase F2.2 Targeted Fixes Tests ===");

await test("user-roles.js: formatVNDateTime pins Asia/Ho_Chi_Minh (GMT+7) under UTC", () => {
  // 2026-12-28T18:30:05Z -> 29/12/2026 01:30:05 in GMT+7
  assert.equal(formatVNDateTime(new Date("2026-12-28T18:30:05Z")), "29/12/2026 01:30:05");
  assert.equal(formatVNDateTime("invalid-date"), "");
});

await test("postgres.js: runSequential executes tasks strictly in order", async () => {
  const events = [];
  const results = await runSequential([
    async () => {
      events.push("start-1");
      await new Promise((r) => setTimeout(r, 15));
      events.push("end-1");
      return 1;
    },
    async () => {
      events.push("start-2");
      events.push("end-2");
      return 2;
    }
  ]);
  assert.deepEqual(results, [1, 2]);
  assert.deepEqual(events, ["start-1", "end-1", "start-2", "end-2"]);
});

await test("postgres.js: runWithIndependentDb exists and executes isolated fn", async () => {
  const out = await runWithIndependentDb({}, async () => "isolated-ok");
  assert.equal(out, "isolated-ok");

  const waitUntilFiles = [
    "functions/api/log/access.js",
    "functions/api/trainee/register.js",
    "functions/api/report/mass-register.js",
    "functions/api/report/register-on-behalf.js",
    "functions/api/webhooks/appsheet/new-registration.js"
  ];
  for (const f of waitUntilFiles) {
    const src = fs.readFileSync(f, "utf8");
    assert.ok(src.includes("runWithIndependentDb"), `${f} must wrap waitUntil work with runWithIndependentDb`);
  }
});

await test("All 8 backend files have 0 Promise.all(queryPostgres) violations", () => {
  const files = [
    "functions/api/report/report-data.js",
    "functions/api/report/feedback-summary.js",
    "functions/api/trainee/organizations/search.js",
    "functions/_lib/app-logs.js",
    "functions/_lib/repos/feedback-repo.js",
    "functions/_lib/repos/registration-repo.js",
    "functions/_lib/repos/section-repo.js",
    "functions/_lib/repos/system-settings-repo.js"
  ];
  for (const f of files) {
    const src = fs.readFileSync(f, "utf8");
    assert.equal(checkBannedPatterns(f, src).length, 0, `${f} still has banned Promise.all pattern`);
    assert.equal(/Promise\.all\s*\(/.test(src), false, `${f} still contains Promise.all(`);
  }
});

await test("admin/index.html: lang='vi' & #editUserRoleModal mounted outside </main>", () => {
  const html = fs.readFileSync("public/admin/index.html", "utf8");
  assert.match(html, /<html\s+lang="vi">/);
  assert.equal(checkModalMount("public/admin/index.html", html).length, 0);
  const mainEnd = html.indexOf("</main>");
  const modalStart = html.indexOf('id="editUserRoleModal"');
  assert.ok(mainEnd !== -1 && modalStart > mainEnd, "#editUserRoleModal must appear after </main>");
});

await test("portal-admin.css: mobile button rule scoped to main button", () => {
  const css = fs.readFileSync("public/css/portal-admin.css", "utf8");
  assert.match(css, /main\s+button:not\(\.close-btn\):not\(\.copy-btn\):not\(\.dev-nav-item\)/);
  assert.equal(/^\s*button:not\(\.close-btn\):not\(\.copy-btn\):not\(\.dev-nav-item\)/m.test(css), false);
});

await test("report/sections-table.js: lastRemindedAt formatting pins Asia/Ho_Chi_Minh via formatVnDateTime", () => {
  const js = fs.readFileSync("public/js/report/sections-table.js", "utf8");
  const dateFmt = fs.readFileSync("public/js/shared/date-format.js", "utf8");
  assert.ok(dateFmt.includes('VN_TIMEZONE = "Asia/Ho_Chi_Minh"'), "date-format.js must pin Asia/Ho_Chi_Minh");
  const idx = js.indexOf("sec?.lastRemindedAt");
  assert.ok(idx !== -1);
  const slice = js.slice(Math.max(0, idx - 30), idx + 220);
  assert.ok(
    slice.includes("Asia/Ho_Chi_Minh") || slice.includes("formatVnDateTime(sec.lastRemindedAt)"),
    "lastRemindedAt must pin Asia/Ho_Chi_Minh directly or via formatVnDateTime"
  );
});

await test("client/index.html: <main> and </main> nesting is balanced around #viewPersonal", () => {
  const html = fs.readFileSync("public/client/index.html", "utf8");
  const openCount = (html.match(/<main\b/gi) || []).length;
  const closeCount = (html.match(/<\/main>/gi) || []).length;
  assert.equal(openCount, 1);
  assert.equal(closeCount, 1);
  assert.match(html, /<div id="viewPersonal" class="view-pane"><\/div>\s*<\/main>/);
});

console.log(`\nResult: ${passed} passed, 0 failed.`);
