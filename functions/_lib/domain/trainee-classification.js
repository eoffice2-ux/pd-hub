import { normalizeEmail } from "../security.js";

/**
 * Classifies a user email into EIU Student, Staff, or external Industry trainee.
 */
export function getUserType(email) {
  const cleanEmail = normalizeEmail(email);
  if (cleanEmail.endsWith("@eiu.edu.vn")) {
    const studentRegex = /\.(bbs|sns|cit|set|mba)\d+@eiu\.edu\.vn$/;
    if (studentRegex.test(cleanEmail) || cleanEmail === "eoffice2@eiu.edu.vn") return "Student";
    return "Staff";
  }
  return "Industry";
}
