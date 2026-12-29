/**
 * test-script/test-foundation-adapters.mjs
 * Unit tests for Wave 1 Layer 1 adapter enhancements.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import { createApiClient, ApiError } from "../public/js/shared/api-client.js";
import { mountExistingModal, closeModalByElement, getTopModalZIndex } from "../public/js/shared/ui/modal-engine.js";
import { createCombobox } from "../public/js/shared/ui/combobox.js";
import { initTabs, showTab } from "../public/js/shared/ui/tabs.js";
import { bindDataActions, bindDigitsOnly } from "../public/js/shared/ui/form-utils.js";
import { escapeHtml } from "../functions/_lib/html-escape.js";
import { onRequestGet as healthGet } from "../functions/api/health.js";
import { onRequestPost as logoutPost } from "../functions/api/auth/logout.js";

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`✅ ${name}`);
}

console.log("=== Wave 1 Layer 1 Adapter Unit Tests ===");

await test("adapter exports exist on modal-engine, combobox, tabs, form-utils", () => {
  assert.equal(typeof mountExistingModal, "function");
  assert.equal(typeof closeModalByElement, "function");
  assert.equal(typeof getTopModalZIndex, "function");
  assert.equal(getTopModalZIndex(), 0);
  assert.equal(closeModalByElement(null), false);
  assert.equal(typeof createCombobox, "function");
  assert.equal(typeof initTabs, "function");
  assert.equal(typeof showTab, "function");
  assert.equal(typeof bindDataActions, "function");
  assert.equal(typeof bindDigitsOnly, "function");
});

await test("createApiClient: Bearer injection, success:false throw, and 200 {ok:false} preserved", async () => {
  const origFetch = globalThis.fetch;
  const seenHeaders = [];
  let mode = "pin_fail";

  globalThis.fetch = async (url, opts) => {
    seenHeaders.push(opts?.headers || {});
    if (url === "/api/auth/me") {
      return new Response(JSON.stringify({ authenticated: true, email: "u@eiu.edu.vn" }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    }
    if (mode === "pin_fail") {
      return new Response(JSON.stringify({ success: true, data: { ok: false } }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    }
    if (mode === "env_fail") {
      return new Response(JSON.stringify({ success: false, message: "Bad payload" }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    }
    if (mode === "conflict") {
      return new Response(JSON.stringify({ success: false, error: "Stale row", code: "CONFLICT" }), {
        status: 409,
        headers: { "content-type": "application/json" }
      });
    }
    if (mode === "readonly") {
      return new Response(JSON.stringify({ success: false, error: "Blocked", code: "PDADMIN_PREVIEW_READONLY" }), {
        status: 403,
        headers: { "content-type": "application/json" }
      });
    }
    if (mode === "retry_401") {
      mode = "retry_ok";
      return new Response(JSON.stringify({ success: false, error: "Expired" }), {
        status: 401,
        headers: { "content-type": "application/json" }
      });
    }
    return new Response(JSON.stringify({ success: true, data: { recovered: true } }), {
      status: 200,
      headers: { "content-type": "application/json" }
    });
  };

  try {
    let conflictCaught = false;
    const client = createApiClient({
      getToken: () => "tok-123",
      onConflict: () => { conflictCaught = true; },
      mapError: (err) => {
        if (err.code === "PDADMIN_PREVIEW_READONLY") {
          return new ApiError("READONLY_MAPPED", { status: err.status, code: err.code, payload: err.payload });
        }
        return err;
      }
    });

    // 1. Preserve HTTP 200 { success: true, data: { ok: false } }
    const pinRes = await client.post("/api/auth/verify-pin", { pin: "0000" });
    assert.deepEqual(pinRes, { success: true, data: { ok: false } });
    assert.equal(seenHeaders[0].Authorization, "Bearer tok-123");

    // 2. Throw on HTTP 200 { success: false, message }
    mode = "env_fail";
    await assert.rejects(() => client.get("/api/x"), (err) => err instanceof ApiError && err.message === "Bad payload");

    // 3. 409 triggers onConflict
    mode = "conflict";
    await assert.rejects(() => client.post("/api/x", {}), (err) => err.isConflict === true);
    assert.equal(conflictCaught, true);

    // 4. mapError hook maps PDADMIN_PREVIEW_READONLY
    mode = "readonly";
    await assert.rejects(() => client.post("/api/trainee/register", {}), (err) => err.message === "READONLY_MAPPED");

    // 5. 401 cookie recovery retries WITHOUT stale Bearer header
    seenHeaders.length = 0;
    mode = "retry_401";
    const rec = await client.get("/api/protected");
    assert.deepEqual(rec, { success: true, data: { recovered: true } });
    assert.equal(seenHeaders[0].Authorization, "Bearer tok-123");
    assert.equal(seenHeaders[2].Authorization, undefined);
  } finally {
    globalThis.fetch = origFetch;
  }
});

await test("Wave 2 backend: shared html-escape, health, logout cookies & roles.js reuse", async () => {
  assert.equal(escapeHtml(`<script>'\"&`), "&lt;script&gt;&#39;&quot;&amp;");

  const healthRes = await healthGet({ env: { DB_MODE: "psql" } });
  assert.equal(healthRes.status, 200);
  assert.match(healthRes.headers.get("cache-control") || "", /no-store/);
  assert.equal(healthRes.headers.get("x-content-type-options"), "nosniff");
  const healthJson = await healthRes.json();
  assert.equal(healthJson.success, true);
  assert.equal(healthJson.dbMode, "psql");
  assert.ok(healthJson.timestamp);

  const logoutRes = await logoutPost({ request: new Request("https://dev.pd-onestop.pages.dev/api/auth/logout", { method: "POST" }) });
  assert.equal(logoutRes.status, 200);
  assert.match(logoutRes.headers.get("cache-control") || "", /no-store/);
  assert.equal(logoutRes.headers.get("x-content-type-options"), "nosniff");
  const setCookies = typeof logoutRes.headers.getSetCookie === "function"
    ? logoutRes.headers.getSetCookie()
    : [logoutRes.headers.get("set-cookie") || ""];
  const joined = setCookies.join(" | ");
  assert.ok(joined.includes("pd_session="), "logout must clear pd_session");
  assert.ok(joined.includes("pd_user="), "logout must clear pd_user");

  const rolesSrc = fs.readFileSync("functions/api/admin/roles.js", "utf8");
  assert.ok(rolesSrc.includes("assignUserRolesShared"), "roles.js must reuse assignUserRolesShared");
  assert.ok(rolesSrc.includes("revokeUserRolesShared"), "roles.js must reuse revokeUserRolesShared");
});

console.log(`\nResult: ${passed} passed, 0 failed.`);
