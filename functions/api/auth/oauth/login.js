import { getOAuthSettings } from "../../../_lib/repos/system-settings-repo.js";
import { jsonResponse, sanitizeNextPath, signHmacPayload } from "../../../_lib/security.js";

const ALLOWED_OAUTH_DOMAINS = [
  "pd-onestop.pages.dev",
  "pd-onestop.centralhub.io.vn",
  "localhost",
  "127.0.0.1"
];

export function isAllowedOAuthHost(hostname = "") {
  const h = String(hostname || "").toLowerCase().trim();
  return ALLOWED_OAUTH_DOMAINS.includes(h) || h.endsWith(".pd-onestop.pages.dev");
}

export function resolveAllowedOAuthOrigin(request, env = {}, candidateOrigin = "") {
  const fallback = `https://${String(env.OAUTH_DEFAULT_DOMAIN || "pd-onestop.centralhub.io.vn").trim()}`;
  const candidates = [candidateOrigin, request?.url].filter(Boolean);
  for (const raw of candidates) {
    try {
      const parsed = new URL(raw);
      if ((parsed.protocol === "https:" || (parsed.protocol === "http:" && (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1"))) && isAllowedOAuthHost(parsed.hostname)) {
        return `${parsed.protocol}//${parsed.host}`;
      }
    } catch (_) {}
  }
  return fallback;
}

export function resolveOAuthRedirectUri(request, env) {
  const url = new URL(request.url);
  if (isAllowedOAuthHost(url.hostname)) {
    return `${url.protocol}//${url.host}/api/auth/oauth/callback`;
  }

  const fallback = String(env.OAUTH_DEFAULT_DOMAIN || "pd-onestop.centralhub.io.vn").trim();
  return `https://${fallback}/api/auth/oauth/callback`;
}

export async function onRequestGet(context) {
  const env = context.env || {};
  const request = context.request;
  const url = new URL(request.url);

  const provider = String(url.searchParams.get("provider") || "google").toLowerCase().trim();
  const portal = String(url.searchParams.get("portal") || "trainee").toLowerCase().trim();
  const nextPath = sanitizeNextPath(url.searchParams.get("next") || "");

  let settings;
  let stateStr;
  const nonce = crypto.randomUUID().replace(/-/g, "");
  const allowedOrigin = resolveAllowedOAuthOrigin(request, env);
  const redirectUri = resolveOAuthRedirectUri(request, env);

  try {
    settings = await getOAuthSettings(env);
    stateStr = await signHmacPayload({
      nonce,
      portal,
      provider,
      origin: allowedOrigin,
      next: nextPath
    }, env, 600);
  } catch (err) {
    return jsonResponse({
      success: false,
      error: err?.message || "OAuth initialization failed."
    }, 500);
  }
  const secureFlag = url.protocol === "https:" ? "; Secure" : "";
  const nonceCookie = `pd_oauth_nonce=${encodeURIComponent(nonce)}; Path=/api/auth/oauth; HttpOnly; SameSite=Lax; Max-Age=600${secureFlag}`;

  if (provider === "google") {
    if (!settings.google.clientId) {
      return jsonResponse({
        success: false,
        error: "Google OAuth is not configured yet. An administrator must set Google Client ID in the Admin portal."
      }, 400);
    }

    const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    authUrl.searchParams.set("client_id", settings.google.clientId);
    authUrl.searchParams.set("redirect_uri", redirectUri);
    authUrl.searchParams.set("response_type", "code");
    authUrl.searchParams.set("scope", "openid email profile");
    authUrl.searchParams.set("state", stateStr);
    authUrl.searchParams.set("prompt", "select_account");

    return new Response(null, {
      status: 302,
      headers: {
        Location: authUrl.toString(),
        "Cache-Control": "no-store",
        "Set-Cookie": nonceCookie
      }
    });
  }

  if (provider === "microsoft" || provider === "ms") {
    if (!settings.microsoft.clientId) {
      return jsonResponse({
        success: false,
        error: "Microsoft OAuth is not configured yet. An administrator must set Microsoft Client ID in the Admin portal."
      }, 400);
    }

    const authUrl = new URL("https://login.microsoftonline.com/common/oauth2/v2.0/authorize");
    authUrl.searchParams.set("client_id", settings.microsoft.clientId);
    authUrl.searchParams.set("redirect_uri", redirectUri);
    authUrl.searchParams.set("response_type", "code");
    authUrl.searchParams.set("response_mode", "query");
    authUrl.searchParams.set("scope", "openid email profile User.Read");
    authUrl.searchParams.set("state", stateStr);
    authUrl.searchParams.set("prompt", "select_account");

    return new Response(null, {
      status: 302,
      headers: {
        Location: authUrl.toString(),
        "Cache-Control": "no-store",
        "Set-Cookie": nonceCookie
      }
    });
  }

  return jsonResponse({ success: false, error: "Invalid provider. Must be 'google' or 'microsoft'." }, 400);
}
