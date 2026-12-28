/**
 * functions/_lib/http/pagination.js
 * Layer 1 — Unified Pagination & COUNT(*) OVER() Row Extractor.
 */

export function parsePagination(urlOrParams, { defaultLimit = 25, maxLimit = 100 } = {}) {
  const params =
    urlOrParams instanceof URL
      ? urlOrParams.searchParams
      : urlOrParams instanceof URLSearchParams
        ? urlOrParams
        : new URLSearchParams(String(urlOrParams || ""));

  const rawPage = Number(params.get("page") || 1);
  const rawLimit = Number(params.get("limit") || params.get("pageSize") || defaultLimit);

  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const limitBase = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.floor(rawLimit) : defaultLimit;
  const limit = Math.min(limitBase, Math.max(1, maxLimit));
  const offset = (page - 1) * limit;

  return { page, limit, offset };
}

export function extractPaginatedRows(rows = [], { page = 1, limit = 25, countColumn = "_total_count" } = {}) {
  const list = Array.isArray(rows) ? rows : [];
  const total = list.length > 0 ? Math.max(0, Number(list[0]?.[countColumn] ?? list.length) || 0) : 0;

  const items = list.map((row) => {
    if (!row || typeof row !== "object" || !(countColumn in row)) return row;
    const copy = { ...row };
    delete copy[countColumn];
    return copy;
  });

  const safeLimit = Math.max(1, Number(limit) || 25);
  const totalPages = Math.max(1, Math.ceil(total / safeLimit));
  const safePage = Math.max(1, Number(page) || 1);

  return {
    items,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages,
      hasNext: safePage < totalPages,
      hasPrev: safePage > 1
    }
  };
}
