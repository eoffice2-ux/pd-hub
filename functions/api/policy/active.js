/**
 * functions/api/policy/active.js
 * GET /api/policy/active — returns the currently active platform policy (VI & EN).
 * Always sets Cache-Control: no-store so newly published versions take effect immediately.
 */

import { jsonResponse } from "../../_lib/security.js";
import { getActivePolicyPsql } from "../../_lib/repos/policy-repo.js";

export async function onRequestGet(context) {
  const env = context.env || {};
  try {
    const policy = await getActivePolicyPsql(env);
    return jsonResponse(
      { success: true, data: policy },
      200,
      { "Cache-Control": "no-store, no-cache, must-revalidate" }
    );
  } catch (err) {
    return jsonResponse({ success: false, error: err?.message || String(err) }, 500);
  }
}
