/**
 * public/js/shared/auth-session.js
 * Layer 1 — Single Cached /api/auth/me Session Resolver per page load.
 */

let inflightMePromise = null;
let cachedMe = null;

export async function getSessionMe({ forceRefresh = false } = {}) {
  if (!forceRefresh && cachedMe) return cachedMe;
  if (!forceRefresh && inflightMePromise) return inflightMePromise;

  inflightMePromise = (async () => {
    let headers = {};
    try {
      const token = localStorage.getItem("sessionToken") || localStorage.getItem("pdc_trainee_token") || "";
      if (token) headers = { Authorization: `Bearer ${token}` };
    } catch (_) {}

    let lastNetworkErr = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch("/api/auth/me", {
          credentials: "same-origin",
          cache: "no-store",
          headers
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data?.authenticated && data?.email) {
          cachedMe = data;
          return cachedMe;
        }
        cachedMe = { authenticated: false, email: "", roles: [], permissions: {} };
        return cachedMe;
      } catch (err) {
        lastNetworkErr = err;
        if (attempt === 0) {
          await new Promise((resolve) => setTimeout(resolve, 150));
        }
      }
    }
    return { authenticated: false, networkError: Boolean(lastNetworkErr), email: "", roles: [], permissions: {} };
  })().finally(() => {
    inflightMePromise = null;
  });

  return inflightMePromise;
}

export function clearSessionCache() {
  cachedMe = null;
  inflightMePromise = null;
}

export function sanitizeNextPath(raw) {
  const val = String(raw || "").trim();
  if (!val) return "";
  if (/^\/(?!\/)[^\x00-\x1f\x7f\\<>"'`]*$/.test(val)) return val;
  return "";
}

export function redirectToLogin(nextPath) {
  const safe = sanitizeNextPath(nextPath || `${window.location.pathname}${window.location.search}`);
  const target = safe && safe !== "/" ? `/?next=${encodeURIComponent(safe)}` : "/";
  window.location.replace(target);
}

export function hasRole(me, role) {
  return Array.isArray(me?.roles) && me.roles.includes(role);
}

export function hasAnyRole(me, roleList = []) {
  return roleList.some((r) => hasRole(me, r));
}

export function hasPermission(me, permKey) {
  return Boolean(me?.permissions && me.permissions[permKey] === true);
}

export function isAdminUser(me) {
  return Boolean(me?.canAccessAdmin || hasAnyRole(me, ["admin", "super_user"]));
}
