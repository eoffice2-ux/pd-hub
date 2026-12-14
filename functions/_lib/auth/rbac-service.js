/**
 * Shared RBAC constants and multi-role parsing helpers.
 */

export const VALID_ROLES = ["admin", "super_user", "report_viewer", "client", "trainee"];
export const ROLE_PRIORITY = ["super_user", "admin", "report_viewer", "client", "trainee"];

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
