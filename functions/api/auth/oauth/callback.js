import { getOAuthSettings } from "../../../_lib/repos/system-settings-repo.js";
import { escapeHtml } from "../../../_lib/html-escape.js";
import { getUserRoles } from "../../../_lib/user-roles.js";
import { isValidPortalId, getPortalConfig, canRoleAccessPortal } from "../../../_lib/auth/portal-registry.js";
import { buildSessionCookieHeader, issueSessionToken, normalizeEmail, sanitizeNextPath, timingSafeEqual, verifyHmacPayload } from "../../../_lib/security.js";
import { appendAppLog } from "../../../_lib/app-logs.js";
import { resolveAllowedOAuthOrigin, resolveOAuthRedirectUri } from "./login.js";

export function serializeInlineScriptJson(value) {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function buildOAuthCallbackResponse({
  verifiedEmail,
  token,
  expiresAt,
  roles,
  finalRedirectUrl,
  request,
  expiresInSeconds,
  clearNonceCookie
}) {
  const nonceBytes = crypto.getRandomValues(new Uint8Array(16));
  const scriptNonce = Array.from(nonceBytes, (b) => b.toString(16).padStart(2, "0")).join("");

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Authenticating...</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; background: #f8fafc; color: #1e293b; }
    .card { background: #fff; padding: 32px; border-radius: 16px; box-shadow: 0 10px 25px rgba(0,0,0,0.05); text-align: center; max-width: 400px; }
    .spinner { border: 3px solid rgba(0, 48, 135, 0.1); border-top: 3px solid #003087; border-radius: 50%; width: 36px; height: 36px; animation: spin 0.8s linear infinite; margin: 0 auto 16px; }
    @keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }
  </style>
</head>
<body>
  <div class="card">
    <div class="spinner"></div>
    <h3>Sign-in Successful</h3>
    <p style="font-size: 14px; color: #64748b;">Redirecting as <b>${escapeHtml(verifiedEmail)}</b>...</p>
  </div>
  <script nonce="${scriptNonce}">
    try {
      const email = ${serializeInlineScriptJson(verifiedEmail)};
      const token = ${serializeInlineScriptJson(token)};
      const expiresAt = ${serializeInlineScriptJson(expiresAt)};
      const roles = ${serializeInlineScriptJson(roles)};

      // 1. Admin Portal Keys (if authorized)
      if (roles.includes("admin") || roles.includes("super_user")) {
        localStorage.setItem("pdhub_admin_token", token);
        localStorage.setItem("pdhub_admin_exp", expiresAt);
        localStorage.setItem("pdhub_admin_email", email);
        localStorage.setItem("pdhub_admin_role", roles.includes("super_user") ? "super_user" : "admin");
        localStorage.setItem("adminSessionToken", token);
        localStorage.setItem("adminEmail", email);
      } else {
        localStorage.removeItem("pdhub_admin_token");
        localStorage.removeItem("pdhub_admin_exp");
        localStorage.removeItem("pdhub_admin_email");
        localStorage.removeItem("pdhub_admin_role");
        localStorage.removeItem("adminSessionToken");
        localStorage.removeItem("adminEmail");
      }

      // 2. Report / Classroom Management Portal Keys (if authorized)
      if (roles.includes("report_viewer") || roles.includes("pdadmin") || roles.includes("admin") || roles.includes("super_user")) {
        localStorage.setItem("pdhub_report_token", token);
        localStorage.setItem("pdhub_report_exp", expiresAt);
        localStorage.setItem("pdhub_report_email", email);
        localStorage.setItem("pdhub_report_role", roles.includes("super_user") ? "super_user" : roles.includes("admin") ? "admin" : roles.includes("pdadmin") ? "pdadmin" : "report_viewer");
      } else {
        localStorage.removeItem("pdhub_report_token");
        localStorage.removeItem("pdhub_report_exp");
        localStorage.removeItem("pdhub_report_email");
        localStorage.removeItem("pdhub_report_role");
      }

      // 3. Trainee Portal Keys (Available for all signed in users)
      localStorage.setItem("pdc_trainee_token", token);
      localStorage.setItem("pdc_email", email);

      // 4. Corporate Client Portal Keys (if authorized)
      if (roles.includes("client") || roles.includes("admin") || roles.includes("super_user")) {
        localStorage.setItem("pdhub_session_token", token);
        localStorage.setItem("pdhub_session_email", email);
        localStorage.setItem("pdhub_session_time", Date.now().toString());
        localStorage.setItem("pdhub_session_expires_at", expiresAt);
        localStorage.setItem("clientEmail", email);
      } else {
        localStorage.removeItem("pdhub_session_token");
        localStorage.removeItem("pdhub_session_email");
        localStorage.removeItem("pdhub_session_time");
        localStorage.removeItem("pdhub_session_expires_at");
        localStorage.removeItem("clientEmail");
      }

      // 5. Unified Keys
      localStorage.setItem("userEmail", email);
      localStorage.setItem("traineeEmail", email);
      localStorage.setItem("sessionToken", token);
      localStorage.setItem("userRoles", JSON.stringify(roles));

      // pd_session is set strictly via HttpOnly Set-Cookie response header
    } catch(e) {
      console.error(e);
    }
    window.location.replace(${serializeInlineScriptJson(finalRedirectUrl)});
  </script>
</body>
</html>`;

  const headers = new Headers({
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "content-security-policy": `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${scriptNonce}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`
  });
  headers.append("set-cookie", buildSessionCookieHeader(token, request, expiresInSeconds));
  if (clearNonceCookie) {
    headers.append("set-cookie", clearNonceCookie);
  }

  return new Response(html, { headers });
}

function getCookieValue(request, name) {
  const cookieHeader = request?.headers?.get("cookie") || "";
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return "";
}

function parseJwtPayload(token) {
  try {
    const parts = token.split(".");
    if (parts.length < 2) return null;
    let b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const pad = b64.length % 4;
    if (pad) b64 += "=".repeat(4 - pad);
    const binStr = atob(b64);
    const bytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
    const jsonStr = new TextDecoder("utf-8").decode(bytes);
    return JSON.parse(jsonStr);
  } catch (err) {
    return null;
  }
}

export async function onRequestGet(context) {
  const env = context.env || {};
  const request = context.request;
  const url = new URL(request.url);

  const code = url.searchParams.get("code");
  const stateStr = url.searchParams.get("state") || "";
  const error = url.searchParams.get("error");
  const errorDescription = url.searchParams.get("error_description");

  const stateVerification = await verifyHmacPayload(stateStr, env);
  const state = stateVerification.ok ? stateVerification.payload : { portal: "trainee", provider: "google" };

  const rawPortal = String(state.portal || "trainee").toLowerCase().trim();
  const portal = isValidPortalId(rawPortal) ? rawPortal : "trainee";
  const portalCfg = getPortalConfig(portal);
  const provider = String(state.provider || "google").toLowerCase().trim();
  const origin = resolveAllowedOAuthOrigin(request, env, state.origin);
  const nextPath = sanitizeNextPath(state.next || "");
  const portalPath = portal === "report"
    ? "/report.html"
    : (portalCfg ? portalCfg.path.replace(/\/$/, "") || "/" : "/trainee");

  const secureFlag = url.protocol === "https:" ? "; Secure" : "";
  const clearNonceCookie = `pd_oauth_nonce=; Path=/api/auth/oauth; HttpOnly; SameSite=Lax; Max-Age=0${secureFlag}`;

  if (error) {
    const errorMsg = errorDescription ? `${error}: ${errorDescription}` : error;
    return new Response(null, {
      status: 302,
      headers: {
        Location: `${origin}${portalPath}?oauth_error=${encodeURIComponent(errorMsg)}`,
        "Set-Cookie": clearNonceCookie
      }
    });
  }

  if (!code) {
    return new Response(null, {
      status: 302,
      headers: {
        Location: `${origin}${portalPath}?oauth_error=${encodeURIComponent("Missing authorization code from OAuth provider.")}`,
        "Set-Cookie": clearNonceCookie
      }
    });
  }

  const cookieNonce = getCookieValue(request, "pd_oauth_nonce");
  if (!stateVerification.ok || !state.nonce || !cookieNonce || !timingSafeEqual(state.nonce, cookieNonce)) {
    return new Response(null, {
      status: 302,
      headers: {
        Location: `${origin}${portalPath}?oauth_error=${encodeURIComponent("Invalid or expired OAuth state. Please try signing in again.")}`,
        "Set-Cookie": clearNonceCookie
      }
    });
  }

  const redirectUri = resolveOAuthRedirectUri(request, env);
  const settings = await getOAuthSettings(env);

  let verifiedEmail = "";
  let userName = "";

  try {
    if (provider === "google") {
      if (!settings.google.clientSecret) {
        throw new Error("Google OAuth Client Secret is not configured. An administrator must set the Client Secret in the Admin portal.");
      }
      const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code,
          client_id: settings.google.clientId,
          client_secret: settings.google.clientSecret,
          redirect_uri: redirectUri,
          grant_type: "authorization_code"
        })
      });

      const tokenJson = await tokenRes.json();
      if (!tokenRes.ok || !tokenJson.id_token) {
        throw new Error(tokenJson.error_description || tokenJson.error || "Failed to exchange Google OAuth code.");
      }

      const idPayload = parseJwtPayload(tokenJson.id_token);
      if (!idPayload || !idPayload.email) {
        throw new Error("Unable to extract verified email from Google ID token.");
      }
      if (idPayload.email_verified === false) {
        throw new Error("Google email address is not verified.");
      }

      verifiedEmail = normalizeEmail(idPayload.email);
      userName = idPayload.name || "";
    } else if (provider === "microsoft" || provider === "ms") {
      if (!settings.microsoft.clientSecret) {
        throw new Error("Microsoft OAuth Client Secret is not configured. An administrator must set the Client Secret in the Admin portal.");
      }
      const tokenRes = await fetch("https://login.microsoftonline.com/common/oauth2/v2.0/token", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code,
          client_id: settings.microsoft.clientId,
          client_secret: settings.microsoft.clientSecret,
          redirect_uri: redirectUri,
          grant_type: "authorization_code"
        })
      });

      const tokenJson = await tokenRes.json();
      if (!tokenRes.ok || !tokenJson.id_token) {
        throw new Error(tokenJson.error_description || tokenJson.error || "Failed to exchange Microsoft OAuth code.");
      }

      const idPayload = parseJwtPayload(tokenJson.id_token);
      verifiedEmail = normalizeEmail(idPayload?.preferred_username || idPayload?.email || idPayload?.upn || "");
      if (!verifiedEmail) {
        throw new Error("Unable to extract verified email from Microsoft ID token.");
      }
      userName = idPayload.name || "";
    } else {
      throw new Error(`Unsupported OAuth provider: ${provider}`);
    }

    // RBAC Multi-Role Resolution
    const roles = await getUserRoles(env, verifiedEmail);

    // Determine target portal and check authorization via Portal Registry
    const targetPortal = portal;
    const accessDenied = !canRoleAccessPortal(targetPortal, { roles });

    // Issue session token containing full multi-role bundle
    const effectiveScope = accessDenied ? "trainee" : targetPortal;
    const sessionRes = await issueSessionToken(verifiedEmail, env, effectiveScope, roles);
    const expiresAt = sessionRes.expiresAt;

    // Log login event
    await appendAppLog(env, {
      event: `oauth_login_${provider}`,
      scope: effectiveScope,
      email: verifiedEmail,
      success: true,
      provider,
      detail: JSON.stringify({ roles, targetPortal, accessDenied, origin }),
      request
    });

    // Map portal destination URL
    let destPath = "/trainee";
    if (accessDenied) {
      if (portal === "admin") {
        destPath = `/admin?access_denied=1&email=${encodeURIComponent(verifiedEmail)}`;
      } else if (portal === "report") {
        destPath = `/report.html?access_denied=1&email=${encodeURIComponent(verifiedEmail)}`;
      } else if (portal === "client") {
        destPath = `/client?access_denied=1&email=${encodeURIComponent(verifiedEmail)}`;
      }
    } else if (nextPath) {
      destPath = nextPath;
    } else {
      if (targetPortal === "hub") destPath = "/";
      else if (targetPortal === "client") destPath = "/client";
      else if (targetPortal === "report") destPath = "/report.html";
      else if (targetPortal === "admin") destPath = "/admin";
    }

    // Build landing HTML that sets localStorage and pd_session cookie, then redirects
    const finalRedirectUrl = `${origin}${destPath}`;

    return buildOAuthCallbackResponse({
      verifiedEmail,
      token: sessionRes.token,
      expiresAt,
      roles,
      finalRedirectUrl,
      request,
      expiresInSeconds: sessionRes.expiresInSeconds,
      clearNonceCookie
    });
  } catch (err) {
    await appendAppLog(env, {
      event: `oauth_login_error`,
      scope: "auth",
      email: verifiedEmail || "unknown",
      success: false,
      provider,
      detail: err.message || String(err),
      request
    });

    return new Response(null, {
      status: 302,
      headers: {
        Location: `${origin}${portalPath}?oauth_error=${encodeURIComponent(err.message || String(err))}`,
        "Set-Cookie": clearNonceCookie
      }
    });
  }
}
