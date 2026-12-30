import { jsonResponse, requireSessionScope } from "../../../_lib/security.js";
import { getTableSource } from "../../../_lib/data-source.js";
import { searchOrganizationsPsql, searchPendingOrgsPsql, stripOrgNoiseWords } from "../../../_lib/repos/organization-repo.js";
import { normalizeVnText } from "../../../_lib/text-normalize.js";

const ALL_SCOPES = ["trainee", "client", "report_viewer", "pdadmin", "admin", "super_user", "all"];

const MOCK_ORGS = [
  { id: "EIU", name: "Eastern International University", name_gb: "Eastern International University", name_vn: "Trường Đại học Quốc tế Miền Đông" },
  { id: "ORG-DEMO-001", name: "Vietnam Singapore Industrial Park Joint Venture Company Limited", name_gb: "Vietnam Singapore Industrial Park Joint Venture Company Limited", name_vn: "Công ty TNHH Liên doanh Khu công nghiệp Việt Nam - Singapore" },
  { id: "ORG-DEMO-002", name: "Demo Manufacturing Company", name_gb: "Demo Manufacturing Company", name_vn: "Công ty Sản xuất Demo" },
  { id: "ORG-DEMO-003", name: "Demo Logistics Vietnam", name_gb: "Demo Logistics Vietnam", name_vn: "Công ty Logistics Demo Việt Nam" }
];

export async function onRequestGet(context) {
  const env = context.env || {};
  const auth = await requireSessionScope(context.request, env, ALL_SCOPES);
  if (!auth.ok) return auth.response;

  const url = new URL(context.request.url);
  const q = String(url.searchParams.get("q") || url.searchParams.get("query") || "").trim();
  const source = getTableSource(env, "ORGANIZATION");

  if (q.length < 2) {
    return jsonResponse({ success: true, source, authenticatedEmail: auth.session.email, query: q, count: 0, data: [] });
  }

  if (source === "psql") {
    try {
      const data = await searchOrganizationsFromPostgres(env, q);
      return jsonResponse({ success: true, source: "psql", authenticatedEmail: auth.session.email, query: q, count: data.length, data });
    } catch (err) {
      // Organization search is a helper/autocomplete route. If PSQL is temporarily unavailable,
      // do not break the profile UI; return a safe empty/fallback response and expose a warning.
      const fallbackData = searchMockOrganizations(q);
      return jsonResponse({
        success: true,
        source: "psql",
        fallbackSource: "mock",
        degraded: true,
        authenticatedEmail: auth.session.email,
        query: q,
        count: fallbackData.length,
        data: fallbackData,
        warning: "PostgreSQL organization search failed; returned fallback data so the UI can continue.",
        psqlError: err?.message || String(err),
        psqlHint: err?.hint || "Check DATABASE_URL, SSL, firewall, and PostgreSQL logs."
      }, 200);
    }
  }

  const data = searchMockOrganizations(q);
  return jsonResponse({ success: true, source: "mock", authenticatedEmail: auth.session.email, query: q, count: data.length, data });
}

async function searchOrganizationsFromPostgres(env, query) {
  const official = await searchOrganizationsPsql(env, query, { limit: 12 });
  const pending = await searchPendingOrgsPsql(env, query, { limit: 5 });
  const pendingFiltered = pending.filter((p) => p.resolved_status !== "OCE List Updated");
  return [
    ...official.map((o) => ({ ...o, source: "official" })),
    ...pendingFiltered
  ];
}

function searchMockOrganizations(query) {
  const clean = normalizeVnText(query);
  const token = stripOrgNoiseWords(query);
  return MOCK_ORGS.filter((item) => {
    const blob = normalizeVnText(`${item.id} ${item.name} ${item.name_gb || ""} ${item.name_vn || ""}`);
    return (clean.length >= 2 && blob.includes(clean)) || (token.length >= 2 && blob.includes(token));
  }).slice(0, 15);
}
