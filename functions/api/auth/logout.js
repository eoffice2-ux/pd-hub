import { jsonResponse } from "../../_lib/security.js";

/**
 * Server-side logout endpoint that clears HttpOnly session cookies
 * (`pd_session` and legacy `pd_user`) across all portals.
 */
export async function onRequestPost(context) {
  const isHttps = new URL(context.request.url).protocol === "https:";
  const secureFlag = isHttps ? "; Secure" : "";

  const res = jsonResponse({ success: true }, 200);
  res.headers.append(
    "set-cookie",
    `pd_session=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; SameSite=Lax${secureFlag}`
  );
  res.headers.append(
    "set-cookie",
    `pd_user=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax${secureFlag}`
  );

  return res;
}

export async function onRequestGet() {
  return jsonResponse(
    { success: false, error: "Method not allowed. Use POST /api/auth/logout" },
    405
  );
}
