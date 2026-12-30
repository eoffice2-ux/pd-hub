import fs from "fs";
import path from "path";
import vm from "vm";
import { execFileSync } from "child_process";
import { resolveOAuthRedirectUri } from "../functions/api/auth/oauth/login.js";
import { parseRolesList, getUserRoles, VALID_ROLES } from "../functions/_lib/user-roles.js";
import { issueSessionToken, verifySessionToken, requireAdminOrDebug } from "../functions/_lib/security.js";

let passed = 0;
let failed = 0;

function ok(name, condition, extra = "") {
  if (condition) {
    passed++;
    console.log(`✅ ${name}`);
  } else {
    failed++;
    console.error(`❌ ${name} ${extra}`);
  }
}

console.log("==================================================================");
console.log("TEST SUITE: OAuth Multi-Domain & Multi-Role RBAC (Step 54)");
console.log("==================================================================");

// 1. Test Dynamic Multi-Domain OAuth Redirect URIs
console.log("\n--- 1. Testing Dynamic OAuth Redirect URI Resolution ---");

const reqCentralHub = { url: "https://pd-onestop.centralhub.io.vn/api/auth/oauth/login?provider=google" };
const reqPagesDev = { url: "https://pd-onestop.pages.dev/api/auth/oauth/login?provider=microsoft" };
const reqBranchPreview = { url: "https://preview-123.pd-onestop.pages.dev/api/auth/oauth/login" };

ok("Resolves custom domain 'pd-onestop.centralhub.io.vn'",
  resolveOAuthRedirectUri(reqCentralHub, {}) === "https://pd-onestop.centralhub.io.vn/api/auth/oauth/callback");

ok("Resolves primary pages domain 'pd-onestop.pages.dev'",
  resolveOAuthRedirectUri(reqPagesDev, {}) === "https://pd-onestop.pages.dev/api/auth/oauth/callback");

ok("Resolves branch preview '*.pd-onestop.pages.dev'",
  resolveOAuthRedirectUri(reqBranchPreview, {}) === "https://preview-123.pd-onestop.pages.dev/api/auth/oauth/callback");

// 2. Test Multi-Role Parser & Validation
console.log("\n--- 2. Testing Multi-Role Parser ---");

ok("VALID_ROLES includes super_user and trainee",
  VALID_ROLES.includes("super_user") && VALID_ROLES.includes("trainee") && VALID_ROLES.includes("admin"));

ok("Parses array of roles and orders by privilege priority",
  JSON.stringify(parseRolesList(["trainee", "client", "report_viewer"])) === JSON.stringify(["report_viewer", "client", "trainee"]));

ok("Parses comma-separated string and orders by privilege priority",
  JSON.stringify(parseRolesList("trainee,client,report_viewer")) === JSON.stringify(["report_viewer", "client", "trainee"]));

ok("Parses JSON array string and orders by privilege priority",
  JSON.stringify(parseRolesList('["admin", "super_user"]')) === JSON.stringify(["super_user", "admin"]));

ok("Filters out invalid roles and orders by privilege priority",
  JSON.stringify(parseRolesList(["trainee", "hacker_role", "client"])) === JSON.stringify(["client", "trainee"]));

// 3. Test Session Token Multi-Role Payload
console.log("\n--- 3. Testing Session Token Multi-Role Encoding ---");

const env = { API_SESSION_SECRET: "test-secret-1234567890-test-secret" };
const email = "learner@example.com";
const extraRoles = ["trainee", "client", "report_viewer"];

const issued = await issueSessionToken(email, env, "trainee", extraRoles);
ok("Issues token with v:2 payload", issued.session.v === 2);
ok("Contains roles array", Array.isArray(issued.session.roles));
ok("Contains all granted roles",
  issued.session.roles.includes("trainee") &&
  issued.session.roles.includes("client") &&
  issued.session.roles.includes("report_viewer")
);

const verified = await verifySessionToken(issued.token, env);
ok("Cryptographically verifies multi-role session token", verified.ok === true && verified.session.email === email);

// 4. Test Super User Role Privileges & requireAdminOrDebug
console.log("\n--- 4. Testing Super User Privilege Resolution & Admin RBAC ---");

const mockEnv = {
  ADMIN_EMAILS: "superadmin@eiu.edu.vn",
  API_SESSION_SECRET: "test-secret-1234567890-test-secret"
};
const superRoles = await getUserRoles(mockEnv, "superadmin@eiu.edu.vn");
ok("ADMIN_EMAILS email receives 'super_user'", superRoles.includes("super_user"));
ok("ADMIN_EMAILS email receives 'admin'", superRoles.includes("admin"));
ok("ADMIN_EMAILS email receives 'report_viewer'", superRoles.includes("report_viewer"));

const regularRoles = await getUserRoles({ ADMIN_EMAILS: "other@eiu.edu.vn" }, "newuser@gmail.com");
ok("First-time regular user defaults to 'trainee'",
  regularRoles.includes("trainee") && !regularRoles.includes("admin"));

// Test requireAdminOrDebug with multi-role token (not in ADMIN_EMAILS)
const adminSessionNonEnv = await issueSessionToken("nonadmin_assigned@corp.vn", mockEnv, "admin", ["admin", "trainee"]);
const reqAdminAuth = {
  headers: {
    get: (k) => (String(k).toLowerCase() === "authorization" ? `Bearer ${adminSessionNonEnv.token}` : null)
  }
};

const authAdminResult = await requireAdminOrDebug(reqAdminAuth, mockEnv);
ok("requireAdminOrDebug grants access to DB-assigned admin role (not in ADMIN_EMAILS)", authAdminResult.ok === true);

const traineeSession = await issueSessionToken("trainee_only@domain.com", mockEnv, "trainee", ["trainee"]);
const reqTraineeAuth = {
  headers: {
    get: (k) => (String(k).toLowerCase() === "authorization" ? `Bearer ${traineeSession.token}` : null)
  }
};

const authTraineeResult = await requireAdminOrDebug(reqTraineeAuth, mockEnv);
ok("requireAdminOrDebug denies access to user with only trainee role", authTraineeResult.ok === false);

// 5. Test Callback Script Sets Portal-Specific LocalStorage Keys & Access Denied Redirects
console.log("\n--- 5. Testing OAuth Callback LocalStorage Key Definitions & Client RBAC ---");
const callbackFileContent = fs.readFileSync(path.join(process.cwd(), "functions/api/auth/oauth/callback.js"), "utf8");

ok("Callback sets 'pdhub_admin_token' for admin portal", callbackFileContent.includes('"pdhub_admin_token"'));
ok("Callback sets 'pdhub_admin_exp' for admin portal", callbackFileContent.includes('"pdhub_admin_exp"'));
ok("Callback sets 'pdhub_report_token' for report portal", callbackFileContent.includes('"pdhub_report_token"'));
ok("Callback sets 'pdc_trainee_token' for trainee portal", callbackFileContent.includes('"pdc_trainee_token"'));
ok("Callback sets 'pdhub_session_token' for client portal", callbackFileContent.includes('"pdhub_session_token"'));
ok("Callback enforces access_denied for client portal", callbackFileContent.includes('!canRoleAccessPortal(targetPortal, { roles })'));
ok("Callback redirects to /client with access_denied=1", callbackFileContent.includes('destPath = `/client?access_denied=1&email='));
ok("Callback clears unauthorized adminSessionToken", callbackFileContent.includes('localStorage.removeItem("adminSessionToken")'));

// 6. Validate JavaScript Syntax of Portal ES Modules & Remaining Inline Scripts
console.log("\n--- 6. Validating Portal ES Modules & HTML Script References ---");

const portalModules = [
  { html: "public/index.html", module: "public/js/home/main.js" },
  { html: "public/admin/index.html", module: "public/js/admin/main.js" },
  { html: "public/trainee/index.html", module: "public/js/trainee/main.js" },
  { html: "public/client/index.html", module: "public/js/client/main.js" },
  { html: "public/report.html", module: "public/js/report/main.js" }
];

for (const entry of portalModules) {
  const htmlContent = fs.readFileSync(path.join(process.cwd(), entry.html), "utf8");
  const modPath = path.join(process.cwd(), entry.module);
  let errors = 0;
  try {
    execFileSync(process.execPath, ["--check", modPath], { stdio: "pipe" });
  } catch (e) {
    console.error(`Syntax error in ${entry.module}:`, e.stderr?.toString() || e.message);
    errors++;
  }
  const scriptMatches = [...htmlContent.matchAll(/<script(?![^>]*src)[^>]*>([\s\S]*?)<\/script>/gi)];
  scriptMatches.forEach((m, idx) => {
    try {
      new vm.Script(m[1], { filename: `${entry.html}-script-${idx + 1}.js` });
    } catch (e) {
      console.error(`Syntax error in ${entry.html} Script #${idx + 1}:`, e.message);
      errors++;
    }
  });
  const relSrc = entry.module.replace(/^public\//, "");
  const srcRe = new RegExp(`src="/${relSrc.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:\\?v=[^"']+)?"`);
  ok(`${entry.html} -> ${entry.module} 100% valid JavaScript`, errors === 0 && srcRe.test(htmlContent));
}

const clientHtml = fs.readFileSync(path.join(process.cwd(), "public/client/index.html"), "utf8");
const clientJs = fs.readFileSync(path.join(process.cwd(), "public/js/client/main.js"), "utf8");
ok("public/client/index.html has clientLoginError banner", clientHtml.includes('id="clientLoginError"'));
ok("public/js/client/main.js handles access_denied query param", clientJs.includes('urlParams.get("access_denied") === "1"'));

// 7. Validate portal-switcher.js Syntax & Helpers
console.log("\n--- 7. Validating portal-switcher.js Syntax & Functions ---");
const switcherPath = path.join(process.cwd(), "public/portal-switcher.js");
const switcherCode = fs.readFileSync(switcherPath, "utf8");
try {
  execFileSync(process.execPath, ["--check", switcherPath], { stdio: "pipe" });
  ok("portal-switcher.js is 100% valid JavaScript", true);
} catch (e) {
  ok("portal-switcher.js syntax error", false, e.stderr?.toString() || e.message);
}
ok("portal-switcher.js defines clearMultiPortalSession", switcherCode.includes("window.clearMultiPortalSession = function"));
ok("portal-switcher.js defines syncMultiPortalSession", switcherCode.includes("window.syncMultiPortalSession = function"));

// 8. Test Role Priority & Safe Fallback Union
console.log("\n--- 8. Testing Role Priority Ordering & Fallback Union ---");
const reordered = parseRolesList(["trainee", "admin"]);
ok("Privilege priority orders 'admin' ahead of 'trainee'", reordered[0] === "admin" && reordered[1] === "trainee");

const reorderedSuper = parseRolesList(["client", "super_user", "trainee"]);
ok("Privilege priority orders 'super_user' as first element", reorderedSuper[0] === "super_user");

const mergedWithFallback = parseRolesList(["trainee"], "admin");
ok("parseRolesList merges fallbackRole with raw roles without dropping privileges",
  mergedWithFallback.includes("admin") && mergedWithFallback[0] === "admin");

console.log("\n==================================================================");
console.log(`RESULTS: ${passed} passed, ${failed} failed`);
console.log("==================================================================");
process.exit(failed > 0 ? 1 : 0);
