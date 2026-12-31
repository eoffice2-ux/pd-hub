/**
 * public/js/shared/portal-registry.js
 * Layer 1 — Declarative Frontend Portal Registry (Single Source of Truth).
 * Must stay in 1:1 `id` and `path` parity with functions/_lib/auth/portal-registry.js
 * (enforced by test-script/audit-module-boundaries.mjs).
 */

function hasRole(me, role) {
  return Array.isArray(me?.roles) && me.roles.includes(role);
}

function hasAnyRole(me, roleList) {
  return roleList.some((r) => hasRole(me, r));
}

function isAdminUser(me) {
  return Boolean(
    me?.canAccessAdmin ||
    hasAnyRole(me, ["admin", "super_user"])
  );
}

export const PORTAL_REGISTRY = Object.freeze([
  Object.freeze({
    id: "home",
    path: "/",
    icon: "fa-home",
    labelKey: "switcher.home",
    card: false,
    access: () => true
  }),
  Object.freeze({
    id: "trainee",
    path: "/trainee/",
    icon: "fa-user-graduate",
    labelKey: "switcher.trainee",
    cardTitleKey: "home.card.trainee.title",
    cardDescKey: "home.card.trainee.desc",
    cardClass: "trainee",
    iconClass: "icon-trainee",
    accent: "var(--status-info-fg)",
    card: true,
    access: (me) => !Array.isArray(me?.roles) || me.roles.length > 0
  }),
  Object.freeze({
    id: "client",
    path: "/client/",
    icon: "fa-building",
    labelKey: "switcher.client",
    cardTitleKey: "home.card.client.title_fallback",
    cardDescKey: "home.card.client.desc",
    cardClass: "client",
    iconClass: "icon-client",
    accent: "var(--color-gold)",
    card: true,
    access: (me) => hasAnyRole(me, ["client", "admin", "super_user"])
  }),
  Object.freeze({
    id: "report",
    path: "/report",
    icon: "fa-chalkboard-teacher",
    labelKey: "switcher.report",
    cardTitleKey: "home.card.report.title",
    cardDescKey: "home.card.report.desc",
    cardClass: "classroom",
    iconClass: "icon-classroom",
    accent: "var(--color-navy)",
    card: true,
    access: (me) =>
      Boolean(me?.permissions?.classroom_view_export) ||
      hasAnyRole(me, ["report_viewer", "pdadmin", "admin", "super_user"])
  }),
  Object.freeze({
    id: "admin",
    path: "/admin/",
    icon: "fa-user-shield",
    labelKey: "switcher.admin",
    card: false,
    access: (me) => isAdminUser(me)
  })
]);

export function getPortalById(id) {
  return PORTAL_REGISTRY.find((p) => p.id === id) || null;
}

export function getPortalByPath(pathname) {
  const normalized = String(pathname || "/").toLowerCase();
  if (normalized === "/" || normalized === "/index.html") {
    return getPortalById("home");
  }
  return (
    PORTAL_REGISTRY.find(
      (p) => p.id !== "home" && normalized.startsWith(p.path.replace(/\/$/, ""))
    ) || null
  );
}

export function canAccessPortal(portal, me) {
  if (!portal || typeof portal.access !== "function") return false;
  return Boolean(portal.access(me || {}));
}

export function getAuthorizedNavPortals(me) {
  return PORTAL_REGISTRY.filter((p) => canAccessPortal(p, me));
}

export function getAuthorizedWorkPortals(me) {
  return PORTAL_REGISTRY.filter((p) => p.id !== "home" && canAccessPortal(p, me));
}

export function getAuthorizedHomeCards(me) {
  return PORTAL_REGISTRY.filter((p) => p.card && canAccessPortal(p, me));
}
