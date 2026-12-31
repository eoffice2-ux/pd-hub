/**
 * functions/_lib/domain/org-search.js
 * Pure JS acronym/initialism extractor & 5-tier bilingual organization search ranker.
 * Supports EIU, EWI (East West Industries Vietnam), BIH (Becamex International Hospital),
 * SML, PTLC (Phoenix Talent Language Center), and accent-insensitive Vietnamese search.
 */

import { normalizeVnText } from "../text-normalize.js";

const LEGAL_STOP_WORDS = new Set([
  "cong", "ty", "cty", "tnhh", "co", "phan", "cp", "mtv", "tap", "doan", "truong",
  "company", "ltd", "limited", "corp", "corporation", "inc", "llc", "jsc", "pte",
  "sdn", "bhd", "gmbh", "ag", "sa", "nv", "bv", "group", "enterprise",
  "of", "and", "the", "va", "for", "in", "at"
]);

const GEO_STOP_WORDS = new Set([
  "vietnam", "viet", "nam", "vn", "saigon", "binh", "duong", "hcmc", "hcm"
]);

export function extractOrgAcronyms(rawName) {
  const norm = normalizeVnText(rawName);
  if (!norm) return [];
  const words = norm.split(/\s+/).filter(Boolean);
  const out = new Set();

  if (words.length >= 2) {
    out.add(words.map((w) => w[0]).join(""));
  }
  const core = words.filter((w) => !LEGAL_STOP_WORDS.has(w));
  if (core.length >= 2) {
    out.add(core.map((w) => w[0]).join(""));
  }
  const coreNoGeo = core.filter((w) => !GEO_STOP_WORDS.has(w));
  if (coreNoGeo.length >= 2) {
    out.add(coreNoGeo.map((w) => w[0]).join(""));
  }

  return Array.from(out).filter((a) => a.length >= 2);
}

export function scoreOrganizationMatch(row, query) {
  const normQ = normalizeVnText(query);
  if (!normQ || normQ.length < 2) return { rank: -1, exactAcronymMatch: false };

  const compactQ = normQ.replace(/\s+/g, "");
  const idNorm = normalizeVnText(row?.id || "");
  const vnNorm = normalizeVnText(row?.name_vn || row?.nameVn || row?.name || "");
  const gbNorm = normalizeVnText(row?.name_gb || row?.nameEn || row?.name_en || "");

  // Rank 0: Exact ID or full name
  if (idNorm === normQ || vnNorm === normQ || gbNorm === normQ) {
    return { rank: 0, exactAcronymMatch: true };
  }

  const acronyms = new Set([
    ...extractOrgAcronyms(row?.name_vn || row?.nameVn || row?.name || ""),
    ...extractOrgAcronyms(row?.name_gb || row?.nameEn || row?.name_en || "")
  ]);

  // Rank 1: Exact acronym match (e.g., EWI -> East West Industries Vietnam)
  if (compactQ.length >= 2 && acronyms.has(compactQ)) {
    return { rank: 1, exactAcronymMatch: true };
  }

  const tokens = `${vnNorm} ${gbNorm}`.split(/\s+/).filter(Boolean);
  // Rank 2: Acronym prefix or word-token prefix (e.g., BIH -> BIHQ, SML -> SML Vietnam)
  if (
    compactQ.length >= 2 &&
    (Array.from(acronyms).some((a) => a.startsWith(compactQ)) || tokens.some((t) => t.startsWith(compactQ)))
  ) {
    const exactToken = tokens.some((t) => t === compactQ);
    return { rank: 2, exactAcronymMatch: exactToken };
  }

  // Rank 3: Name or ID starts with query
  if (vnNorm.startsWith(normQ) || gbNorm.startsWith(normQ) || idNorm.startsWith(normQ)) {
    return { rank: 3, exactAcronymMatch: false };
  }

  // Rank 4: All normalized tokens appear anywhere in id + vn + gb
  const qToks = normQ.split(/\s+/).filter(Boolean);
  const blob = `${idNorm} ${vnNorm} ${gbNorm}`;
  if (qToks.length > 0 && qToks.every((tk) => blob.includes(tk))) {
    return { rank: 4, exactAcronymMatch: false };
  }

  return { rank: -1, exactAcronymMatch: false };
}

function sourcePriority(src) {
  if (src === "official") return 0;
  if (src === "pd_verified") return 1;
  return 2;
}

export function rankOrganizations(rows = [], query = "", { limit = 25 } = {}) {
  const safeLimit = Math.min(Math.max(Number(limit || 25), 1), 50);
  const scored = [];
  for (const row of rows || []) {
    if (!row) continue;
    const { rank, exactAcronymMatch } = scoreOrganizationMatch(row, query);
    if (rank < 0) continue;
    scored.push({
      row: { ...row, exactAcronymMatch },
      rank,
      srcOrder: sourcePriority(row.source)
    });
  }

  scored.sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank;
    if (a.srcOrder !== b.srcOrder) return a.srcOrder - b.srcOrder;
    const na = String(a.row.name_vn || a.row.name_gb || a.row.name || "");
    const nb = String(b.row.name_vn || b.row.name_gb || b.row.name || "");
    return na.localeCompare(nb, "vi");
  });

  return scored.slice(0, safeLimit).map((s) => s.row);
}

/**
 * Finds a unique exact acronym match in a preloaded organization list (for mass-register).
 */
export function findUniqueAcronymMatch(orgOptions = [], rawQuery = "") {
  const normQ = normalizeVnText(rawQuery);
  const compactQ = normQ.replace(/\s+/g, "");
  if (compactQ.length < 2) return null;

  const hits = [];
  for (const opt of orgOptions || []) {
    const acronyms = new Set([
      ...extractOrgAcronyms(opt?.name || ""),
      ...extractOrgAcronyms(opt?.nameEn || opt?.name_gb || "")
    ]);
    if (acronyms.has(compactQ)) hits.push(opt);
  }
  return hits.length === 1 ? hits[0] : null;
}
