import { appendSheetValues, batchUpdateSheetValues, getCoreSpreadsheetId, getSheetValues, getSpreadsheetMetadata, quoteSheetName } from './google-sheets.js';
import { normalizeEmail } from './security.js';
import { nowVietnamLocal } from './repos/repo-utils.js';
import { queryPostgres } from './postgres.js';
import { getTableSource } from './data-source.js';

const DEFAULT_LOG_SHEET = 'pdc_app_logs';
export const APP_LOG_HEADERS = [
  'timestamp',
  'event',
  'scope',
  'email',
  'path',
  'success',
  'provider',
  'message_id',
  'detail',
  'ip',
  'user_agent'
];

export function getAppLogSheetName(env = {}) {
  return String(env.TAB_APP_LOG_GSHEET || env.GSHEET_APP_LOG || env.APP_LOG_SHEET_NAME || DEFAULT_LOG_SHEET).trim() || DEFAULT_LOG_SHEET;
}

export async function appendAppLog(env, { event, scope = '', email = '', path = '', success = true, provider = '', messageId = '', detail = '', request = null } = {}) {
  try {
    const ip = request?.headers?.get('cf-connecting-ip') || request?.headers?.get('x-forwarded-for') || '';
    const ua = request?.headers?.get('user-agent') || '';

    if (getTableSource(env, 'APP_LOG') === 'psql') {
      const sql = `
        INSERT INTO public.pdc_app_logs ("timestamp", "event", "scope", "email", "path", "success", "provider", "message_id", "detail", "ip", "user_agent")
        VALUES (NOW(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      `;
      await queryPostgres(env, sql, [
        String(event || '').slice(0, 80),
        String(scope || '').slice(0, 40),
        normalizeEmail(email || ''),
        String(path || request?.url || '').slice(0, 300),
        success ? 'TRUE' : 'FALSE',
        String(provider || '').slice(0, 80),
        String(messageId || '').slice(0, 160),
        stringifyDetail(detail).slice(0, 16000),
        String(ip || '').slice(0, 120),
        String(ua || '').slice(0, 400)
      ]);
      return { ok: true };
    }

    const spreadsheetId = getCoreSpreadsheetId(env);
    if (!spreadsheetId) return { ok: false, skipped: true, reason: 'Missing core spreadsheet id.' };
    const sheetName = getAppLogSheetName(env);
    await ensureAppLogHeader(env, spreadsheetId, sheetName);
    const row = [
      nowVietnamLocal(),
      String(event || '').slice(0, 80),
      String(scope || '').slice(0, 40),
      normalizeEmail(email || ''),
      String(path || request?.url || '').slice(0, 300),
      success ? 'TRUE' : 'FALSE',
      String(provider || '').slice(0, 80),
      String(messageId || '').slice(0, 160),
      stringifyDetail(detail).slice(0, 1000),
      String(ip || '').slice(0, 120),
      String(ua || '').slice(0, 400)
    ];
    await appendSheetValues(env, spreadsheetId, `${quoteSheetName(sheetName)}!A:K`, [row], 'USER_ENTERED');
    return { ok: true };
  } catch (err) {
    // Logging must never break user-facing flows.
    return { ok: false, error: err?.message || String(err) };
  }
}

export async function readAppLogs(env, { limit = 50 } = {}) {
  const safeLimit = Math.max(1, Math.min(Number(limit) || 50, 200));

  if (getTableSource(env, 'APP_LOG') === 'psql') {
    try {
      const kpiSql = `
        SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE "timestamp" >= NOW() - INTERVAL '24 hours')::int AS total_24h,
          COUNT(*) FILTER (WHERE "timestamp" >= NOW() - INTERVAL '24 hours' AND "event" = 'user_access')::int AS user_access_24h,
          COUNT(*) FILTER (WHERE "timestamp" >= NOW() - INTERVAL '24 hours' AND "event" = 'otp_send' AND LOWER("success") IN ('true','1','yes','ok','success'))::int AS otp_send_ok_24h,
          COUNT(*) FILTER (WHERE "timestamp" >= NOW() - INTERVAL '24 hours' AND "event" = 'otp_send' AND LOWER(COALESCE("success", '')) NOT IN ('true','1','yes','ok','success'))::int AS otp_send_fail_24h,
          COUNT(*) FILTER (WHERE "timestamp" >= NOW() - INTERVAL '24 hours' AND "event" = 'otp_verify' AND LOWER("success") IN ('true','1','yes','ok','success'))::int AS otp_verify_ok_24h,
          COUNT(*) FILTER (WHERE "timestamp" >= NOW() - INTERVAL '24 hours' AND "event" = 'otp_verify' AND LOWER(COALESCE("success", '')) NOT IN ('true','1','yes','ok','success'))::int AS otp_verify_fail_24h,
          COUNT(*) FILTER (WHERE "timestamp" >= NOW() - INTERVAL '24 hours' AND "event" = 'admin_login' AND LOWER("success") IN ('true','1','yes','ok','success'))::int AS admin_login_ok_24h,
          COUNT(*) FILTER (WHERE "timestamp" >= NOW() - INTERVAL '24 hours' AND "event" = 'admin_login' AND LOWER(COALESCE("success", '')) NOT IN ('true','1','yes','ok','success'))::int AS admin_login_fail_24h,
          COUNT(*) FILTER (WHERE "timestamp" >= NOW() - INTERVAL '24 hours' AND "event" = 'trainee_login' AND LOWER("success") IN ('true','1','yes','ok','success'))::int AS trainee_login_ok_24h,
          COUNT(*) FILTER (WHERE "timestamp" >= NOW() - INTERVAL '24 hours' AND "event" = 'trainee_login' AND LOWER(COALESCE("success", '')) NOT IN ('true','1','yes','ok','success'))::int AS trainee_login_fail_24h,
          COUNT(*) FILTER (WHERE "timestamp" >= NOW() - INTERVAL '24 hours' AND "event" = 'client_login' AND LOWER("success") IN ('true','1','yes','ok','success'))::int AS client_login_ok_24h,
          COUNT(*) FILTER (WHERE "timestamp" >= NOW() - INTERVAL '24 hours' AND "event" = 'client_login' AND LOWER(COALESCE("success", '')) NOT IN ('true','1','yes','ok','success'))::int AS client_login_fail_24h,
          COUNT(*) FILTER (WHERE "timestamp" >= NOW() - INTERVAL '24 hours' AND "event" = 'course_registered')::int AS course_reg_24h,
          COUNT(*) FILTER (WHERE "timestamp" >= NOW() - INTERVAL '24 hours' AND "event" = 'attendance_checkin' AND LOWER("success") IN ('true','1','yes','ok','success'))::int AS checkin_ok_24h,
          COUNT(*) FILTER (WHERE "timestamp" >= NOW() - INTERVAL '7 days')::int AS total_7d,
          COUNT(*) FILTER (WHERE "timestamp" >= NOW() - INTERVAL '7 days' AND "event" = 'user_access')::int AS user_access_7d,
          COUNT(*) FILTER (WHERE "timestamp" >= NOW() - INTERVAL '7 days' AND "event" = 'otp_send' AND LOWER("success") IN ('true','1','yes','ok','success'))::int AS otp_send_ok_7d,
          COUNT(*) FILTER (WHERE "timestamp" >= NOW() - INTERVAL '7 days' AND "event" = 'otp_send' AND LOWER(COALESCE("success", '')) NOT IN ('true','1','yes','ok','success'))::int AS otp_send_fail_7d,
          COUNT(*) FILTER (WHERE "timestamp" >= NOW() - INTERVAL '7 days' AND "event" = 'otp_verify' AND LOWER("success") IN ('true','1','yes','ok','success'))::int AS otp_verify_ok_7d,
          COUNT(*) FILTER (WHERE "timestamp" >= NOW() - INTERVAL '7 days' AND "event" = 'otp_verify' AND LOWER(COALESCE("success", '')) NOT IN ('true','1','yes','ok','success'))::int AS otp_verify_fail_7d,
          COUNT(*) FILTER (WHERE "timestamp" >= NOW() - INTERVAL '7 days' AND "event" = 'admin_login' AND LOWER("success") IN ('true','1','yes','ok','success'))::int AS admin_login_ok_7d,
          COUNT(*) FILTER (WHERE "timestamp" >= NOW() - INTERVAL '7 days' AND "event" = 'admin_login' AND LOWER(COALESCE("success", '')) NOT IN ('true','1','yes','ok','success'))::int AS admin_login_fail_7d,
          COUNT(*) FILTER (WHERE "timestamp" >= NOW() - INTERVAL '7 days' AND "event" = 'trainee_login' AND LOWER("success") IN ('true','1','yes','ok','success'))::int AS trainee_login_ok_7d,
          COUNT(*) FILTER (WHERE "timestamp" >= NOW() - INTERVAL '7 days' AND "event" = 'trainee_login' AND LOWER(COALESCE("success", '')) NOT IN ('true','1','yes','ok','success'))::int AS trainee_login_fail_7d,
          COUNT(*) FILTER (WHERE "timestamp" >= NOW() - INTERVAL '7 days' AND "event" = 'client_login' AND LOWER("success") IN ('true','1','yes','ok','success'))::int AS client_login_ok_7d,
          COUNT(*) FILTER (WHERE "timestamp" >= NOW() - INTERVAL '7 days' AND "event" = 'client_login' AND LOWER(COALESCE("success", '')) NOT IN ('true','1','yes','ok','success'))::int AS client_login_fail_7d,
          COUNT(*) FILTER (WHERE "timestamp" >= NOW() - INTERVAL '7 days' AND "event" = 'course_registered')::int AS course_reg_7d,
          COUNT(*) FILTER (WHERE "timestamp" >= NOW() - INTERVAL '7 days' AND "event" = 'attendance_checkin' AND LOWER("success") IN ('true','1','yes','ok','success'))::int AS checkin_ok_7d
        FROM public.pdc_app_logs
      `;
      const sql = `
        SELECT "id", "timestamp", "event", "scope", "email", "path", "success", "provider", "message_id", "detail", "ip", "user_agent"
        FROM public.pdc_app_logs
        ORDER BY "timestamp" DESC
        LIMIT $1
      `;
      const [kpiRes, result] = await Promise.all([
        queryPostgres(env, kpiSql),
        queryPostgres(env, sql, [safeLimit])
      ]);
      const k = kpiRes.rows?.[0] || {};
      const totalRows = Number(k.total || 0);
      const rows = (result.rows || []).map((r, i) => ({
        ...r,
        rowNumber: i + 1,
        timestamp: r.timestamp ? new Date(r.timestamp).toISOString() : ''
      }));
      const now = Date.now();
      const within7d = rows.filter(r => dateMs(r.timestamp) >= now - 7 * 24 * 60 * 60 * 1000);
      const summary = {
        totalRows,
        last24h: {
          total: k.total_24h || 0,
          userAccess: k.user_access_24h || 0,
          otpSendOk: k.otp_send_ok_24h || 0,
          otpSendFailed: k.otp_send_fail_24h || 0,
          otpVerifyOk: k.otp_verify_ok_24h || 0,
          otpVerifyFailed: k.otp_verify_fail_24h || 0,
          adminLoginOk: k.admin_login_ok_24h || 0,
          adminLoginFailed: k.admin_login_fail_24h || 0,
          traineeLoginOk: k.trainee_login_ok_24h || 0,
          traineeLoginFailed: k.trainee_login_fail_24h || 0,
          clientLoginOk: k.client_login_ok_24h || 0,
          clientLoginFailed: k.client_login_fail_24h || 0,
          courseRegistered: k.course_reg_24h || 0,
          checkinOk: k.checkin_ok_24h || 0
        },
        last7d: {
          total: k.total_7d || 0,
          userAccess: k.user_access_7d || 0,
          otpSendOk: k.otp_send_ok_7d || 0,
          otpSendFailed: k.otp_send_fail_7d || 0,
          otpVerifyOk: k.otp_verify_ok_7d || 0,
          otpVerifyFailed: k.otp_verify_fail_7d || 0,
          adminLoginOk: k.admin_login_ok_7d || 0,
          adminLoginFailed: k.admin_login_fail_7d || 0,
          traineeLoginOk: k.trainee_login_ok_7d || 0,
          traineeLoginFailed: k.trainee_login_fail_7d || 0,
          clientLoginOk: k.client_login_ok_7d || 0,
          clientLoginFailed: k.client_login_fail_7d || 0,
          courseRegistered: k.course_reg_7d || 0,
          checkinOk: k.checkin_ok_7d || 0
        },
        byPageLast7d: groupCount(within7d, 'path'),
        byScopeLast7d: groupCount(within7d, 'scope')
      };
      return { ok: true, rows, totalRows, summary };
    } catch (err) {
      return { ok: false, rows: [], error: err?.message || String(err) };
    }
  }

  const spreadsheetId = getCoreSpreadsheetId(env);
  if (!spreadsheetId) return { ok: false, rows: [], error: 'Missing core spreadsheet id.' };
  const sheetName = getAppLogSheetName(env);
  await ensureAppLogHeader(env, spreadsheetId, sheetName);
  const values = await getSheetValues(env, spreadsheetId, `${quoteSheetName(sheetName)}!A:K`).then(r => r.values || []);
  if (values.length < 2) return { ok: true, rows: [], totalRows: 0 };
  const headers = normalizeHeaders(values[0]);
  const rows = values.slice(1).map((row, i) => rowToObject(headers, row, i + 2));
  rows.sort((a, b) => Date.parse(b.timestamp || 0) - Date.parse(a.timestamp || 0));
  return { ok: true, rows: rows.slice(0, safeLimit), totalRows: rows.length };
}

export function summarizeAppLogs(rows = []) {
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  const within24h = rows.filter(r => dateMs(r.timestamp) >= now - dayMs);
  const within7d = rows.filter(r => dateMs(r.timestamp) >= now - 7 * dayMs);
  const count = (list, event) => list.filter(r => r.event === event).length;
  const okCount = (list, event) => list.filter(r => r.event === event && boolish(r.success)).length;
  const failCount = (list, event) => list.filter(r => r.event === event && !boolish(r.success)).length;
  return {
    totalRows: rows.length,
    last24h: {
      total: within24h.length,
      userAccess: count(within24h, 'user_access'),
      otpSendOk: okCount(within24h, 'otp_send'),
      otpSendFailed: failCount(within24h, 'otp_send'),
      otpVerifyOk: okCount(within24h, 'otp_verify'),
      otpVerifyFailed: failCount(within24h, 'otp_verify'),
      adminLoginOk: okCount(within24h, 'admin_login'),
      adminLoginFailed: failCount(within24h, 'admin_login'),
      traineeLoginOk: okCount(within24h, 'trainee_login'),
      traineeLoginFailed: failCount(within24h, 'trainee_login'),
      clientLoginOk: okCount(within24h, 'client_login'),
      clientLoginFailed: failCount(within24h, 'client_login'),
      courseRegistered: count(within24h, 'course_registered'),
      checkinOk: okCount(within24h, 'attendance_checkin')
    },
    last7d: {
      total: within7d.length,
      userAccess: count(within7d, 'user_access'),
      otpSendOk: okCount(within7d, 'otp_send'),
      otpSendFailed: failCount(within7d, 'otp_send'),
      otpVerifyOk: okCount(within7d, 'otp_verify'),
      otpVerifyFailed: failCount(within7d, 'otp_verify'),
      adminLoginOk: okCount(within7d, 'admin_login'),
      adminLoginFailed: failCount(within7d, 'admin_login'),
      traineeLoginOk: okCount(within7d, 'trainee_login'),
      traineeLoginFailed: failCount(within7d, 'trainee_login'),
      clientLoginOk: okCount(within7d, 'client_login'),
      clientLoginFailed: failCount(within7d, 'client_login'),
      courseRegistered: count(within7d, 'course_registered'),
      checkinOk: okCount(within7d, 'attendance_checkin')
    },
    byPageLast7d: groupCount(within7d, 'path'),
    byScopeLast7d: groupCount(within7d, 'scope')
  };
}

async function ensureAppLogHeader(env, spreadsheetId, sheetName) {
  const range = `${quoteSheetName(sheetName)}!A1:K1`;
  const values = await getSheetValues(env, spreadsheetId, range).then(r => r.values || []).catch(() => []);
  const existing = (values[0] || []).map(v => String(v || '').trim().toLowerCase());
  const required = APP_LOG_HEADERS.map(h => h.toLowerCase());
  const ok = required.every((h, i) => existing[i] === h);
  if (!ok) {
    await batchUpdateSheetValues(env, spreadsheetId, [{ range, values: [APP_LOG_HEADERS] }], 'USER_ENTERED');
  }
}

function rowToObject(headers, row, rowNumber) {
  const out = { rowNumber };
  headers.forEach((h, i) => out[h] = row[i] ?? '');
  return out;
}
function normalizeHeaders(headers) { return (headers || []).map(h => String(h || '').trim().toLowerCase().replace(/\s+/g, '_')); }
function dateMs(value) { const ms = Date.parse(String(value || '')); return Number.isFinite(ms) ? ms : 0; }
function boolish(v) { return ['true','1','yes','ok','success'].includes(String(v || '').toLowerCase()); }
function stringifyDetail(detail) { if (detail == null) return ''; if (typeof detail === 'string') return detail; try { return JSON.stringify(detail); } catch { return String(detail); } }
function groupCount(rows, key) {
  const map = {};
  for (const row of rows) {
    const k = String(row[key] || '(blank)').slice(0, 120);
    map[k] = (map[k] || 0) + 1;
  }
  return Object.entries(map).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([name, count]) => ({ name, count }));
}
