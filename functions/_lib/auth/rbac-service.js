/**
 * Shared RBAC constants and multi-role parsing helpers.
 */

import { getSystemSetting, setSystemSetting } from "../repos/system-settings-repo.js";

export const VALID_ROLES = ["admin", "super_user", "pdadmin", "report_viewer", "client", "trainee"];
export const ROLE_PRIORITY = ["super_user", "admin", "pdadmin", "report_viewer", "client", "trainee"];

export const RBAC_SETTING_KEY = "rbac_permissions_v1";
export const EDITABLE_RBAC_ROLES = ["pdadmin", "report_viewer", "client"];
export const LOCKED_RBAC_ROLES = ["super_user", "admin"];
export const RBAC_PERMISSION_KEYS = [
  "classroom_view_export",
  "classroom_profile_register",
  "classroom_checkin_reminder",
  "assign_business_roles"
];

export const DEFAULT_RBAC_POLICY = {
  pdadmin: {
    classroom_view_export: true,
    classroom_profile_register: true,
    classroom_checkin_reminder: true,
    assign_business_roles: true
  },
  report_viewer: {
    classroom_view_export: true,
    classroom_profile_register: false,
    classroom_checkin_reminder: false,
    assign_business_roles: false
  },
  client: {
    classroom_view_export: false,
    classroom_profile_register: false,
    classroom_checkin_reminder: false,
    assign_business_roles: false
  }
};

export function mergeRbacPolicy(rawPolicy = null) {
  const merged = {};
  for (const role of EDITABLE_RBAC_ROLES) {
    const def = DEFAULT_RBAC_POLICY[role] || {};
    const inc = rawPolicy && typeof rawPolicy === "object" && rawPolicy[role] && typeof rawPolicy[role] === "object"
      ? rawPolicy[role]
      : {};
    merged[role] = {};
    for (const key of RBAC_PERMISSION_KEYS) {
      merged[role][key] = typeof inc[key] === "boolean" ? inc[key] : Boolean(def[key]);
    }
  }
  return merged;
}

export async function getRbacPolicy(env = {}) {
  try {
    const raw = await getSystemSetting(env, RBAC_SETTING_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return mergeRbacPolicy(parsed);
    }
  } catch (_) {}
  return mergeRbacPolicy(null);
}

export async function saveRbacPolicy(env = {}, policy = {}, updatedBy = "admin") {
  const merged = mergeRbacPolicy(policy);
  await setSystemSetting(env, RBAC_SETTING_KEY, JSON.stringify(merged), updatedBy, "rbac");
  return merged;
}

export function resolveUserPermissions(roles = [], policy = null, isEnvAdmin = false) {
  const effectivePolicy = policy || DEFAULT_RBAC_POLICY;
  const roleList = Array.isArray(roles) ? roles : [];
  const isAdmin = isEnvAdmin || roleList.includes("super_user") || roleList.includes("admin");

  if (isAdmin) {
    return {
      classroom_view_export: true,
      classroom_profile_register: true,
      classroom_checkin_reminder: true,
      assign_business_roles: true
    };
  }

  const perms = {
    classroom_view_export: false,
    classroom_profile_register: false,
    classroom_checkin_reminder: false,
    assign_business_roles: false
  };

  for (const role of ["pdadmin", "report_viewer", "client"]) {
    if (!roleList.includes(role)) continue;
    const rolePerms = effectivePolicy[role] || DEFAULT_RBAC_POLICY[role] || {};
    for (const key of Object.keys(perms)) {
      if (rolePerms[key] === true) perms[key] = true;
    }
  }

  return perms;
}

/**
 * Parse raw role strings/JSON arrays/arrays into an ordered, deduplicated list of valid roles.
 */
export function parseRolesList(rawRoles, fallbackRole = "") {
  const result = new Set();

  const addItem = (val) => {
    const clean = String(val || "").toLowerCase().trim();
    if (VALID_ROLES.includes(clean)) {
      result.add(clean);
    }
  };

  if (Array.isArray(rawRoles)) {
    rawRoles.forEach(addItem);
  } else if (typeof rawRoles === "string" && rawRoles.trim()) {
    const trimmed = rawRoles.trim();
    if (trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) parsed.forEach(addItem);
      } catch (_) {
        trimmed.split(/[;,\s]+/).forEach(addItem);
      }
    } else {
      trimmed.split(/[;,\s]+/).forEach(addItem);
    }
  }

  if (fallbackRole) {
    addItem(fallbackRole);
  }

  const arr = Array.from(result);
  arr.sort((a, b) => {
    const idxA = ROLE_PRIORITY.indexOf(a);
    const idxB = ROLE_PRIORITY.indexOf(b);
    return (idxA === -1 ? 99 : idxA) - (idxB === -1 ? 99 : idxB);
  });

  return arr;
}
