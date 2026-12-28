/**
 * functions/_lib/auth/portal-registry.js
 * Layer 1 — Declarative Backend Portal Registry (Single Source of Truth).
 * Must stay in 1:1 `id` and `path` parity with public/js/shared/portal-registry.js
 * (enforced by test-script/audit-module-boundaries.mjs).
 */

export const PORTAL_REGISTRY = Object.freeze([
  Object.freeze({
    id: "home",
    path: "/",
    allowedRoles: Object.freeze(["trainee", "client", "report_viewer", "pdadmin", "admin", "super_user"]),
    requiredPermission: null,
    otpAllowed: true,
    oauthAllowed: true
  }),
  Object.freeze({
    id: "trainee",
    path: "/trainee/",
    allowedRoles: Object.freeze(["trainee", "client", "report_viewer", "pdadmin", "admin", "super_user"]),
    requiredPermission: null,
    otpAllowed: true,
    oauthAllowed: true
  }),
  Object.freeze({
    id: "client",
    path: "/client/",
    allowedRoles: Object.freeze(["client", "admin", "super_user"]),
    requiredPermission: null,
    otpAllowed: true,
    oauthAllowed: true
  }),
  Object.freeze({
    id: "report",
    path: "/report",
    allowedRoles: Object.freeze(["report_viewer", "pdadmin", "admin", "super_user"]),
    requiredPermission: "classroom_view_export",
    otpAllowed: false,
    oauthAllowed: true
  }),
  Object.freeze({
    id: "admin",
    path: "/admin/",
    allowedRoles: Object.freeze(["admin", "super_user"]),
    requiredPermission: null,
    otpAllowed: false,
    oauthAllowed: true
  })
]);

export const ALLOWED_PORTAL_IDS = Object.freeze(PORTAL_REGISTRY.map((p) => p.id));

const PORTAL_ALIASES = Object.freeze({
  hub: "home"
});

export function resolvePortalId(id) {
  const key = String(id || "").toLowerCase().trim();
  return PORTAL_ALIASES[key] || key;
}

export function getPortalConfig(id) {
  const key = resolvePortalId(id);
  return PORTAL_REGISTRY.find((p) => p.id === key) || null;
}

export function isValidPortalId(id) {
  return Boolean(getPortalConfig(id));
}

export function canRoleAccessPortal(id, { roles = [], permissions = {}, isEnvAdmin = false } = {}) {
  const cfg = getPortalConfig(id);
  if (!cfg) return false;
  if (isEnvAdmin) return true;

  const roleList = Array.isArray(roles) ? roles : [];
  if (roleList.includes("super_user") || roleList.includes("admin")) {
    return true;
  }
  if (cfg.requiredPermission && permissions && permissions[cfg.requiredPermission] === true) {
    return true;
  }
  return cfg.allowedRoles.some((r) => roleList.includes(r));
}
