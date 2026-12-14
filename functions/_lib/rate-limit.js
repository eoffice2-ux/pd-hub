import { getTableSource } from "./data-source.js";
import { getPostgresConnectionString, queryPostgres } from "./postgres.js";
import { extractClientIp, jsonResponse, normalizeEmail } from "./security.js";

const memoryBuckets = new Map();

function checkMemoryWindow(bucketKey, windowMs, maxAttempts) {
  const now = Date.now();
  const cutoff = now - windowMs;
  const entries = (memoryBuckets.get(bucketKey) || []).filter((ts) => ts > cutoff);
  memoryBuckets.set(bucketKey, entries);
  return { count: entries.length, blocked: entries.length >= maxAttempts };
}

export function recordMemoryAttempt(bucketKey, windowMs = 15 * 60 * 1000) {
  if (!bucketKey) return;
  const now = Date.now();
  const cutoff = now - windowMs;
  const entries = (memoryBuckets.get(bucketKey) || []).filter((ts) => ts > cutoff);
  entries.push(now);
  memoryBuckets.set(bucketKey, entries);
  if (memoryBuckets.size > 5000) {
    const oldestKey = memoryBuckets.keys().next().value;
    memoryBuckets.delete(oldestKey);
  }
}

/**
 * Checks per-email / per-IP attempt rate limits using both isolate memory and pdc_app_logs (in psql mode).
 */
export async function checkAuthRateLimit(env = {}, request = null, {
  bucket = "auth",
  email = "",
  events = [],
  onlyFailed = true,
  windowMinutes = 15,
  maxPerEmail = 5,
  maxPerIp = 15
} = {}) {
  const cleanEmail = normalizeEmail(email);
  const ip = extractClientIp(request);
  const windowMs = windowMinutes * 60 * 1000;

  if (cleanEmail) {
    const memEmail = checkMemoryWindow(`${bucket}:email:${cleanEmail}`, windowMs, maxPerEmail);
    if (memEmail.blocked) {
      return { allowed: false, reason: "email_rate_limit", retryAfterSeconds: windowMinutes * 60 };
    }
  }
  if (ip) {
    const memIp = checkMemoryWindow(`${bucket}:ip:${ip}`, windowMs, maxPerIp);
    if (memIp.blocked) {
      return { allowed: false, reason: "ip_rate_limit", retryAfterSeconds: windowMinutes * 60 };
    }
  }

  if (getTableSource(env, "APP_LOG") === "psql" && getPostgresConnectionString(env) && events.length > 0) {
    try {
      const successFilter = onlyFailed ? `AND "success" = 'FALSE'` : "";
      if (cleanEmail) {
        const res = await queryPostgres(
          env,
          `SELECT COUNT(*)::int AS cnt
           FROM public.pdc_app_logs
           WHERE "timestamp" > NOW() - ($1::int * INTERVAL '1 minute')
             AND "event" = ANY($2::text[])
             ${successFilter}
             AND LOWER(TRIM("email")) = $3`,
          [windowMinutes, events, cleanEmail]
        );
        if ((res.rows?.[0]?.cnt || 0) >= maxPerEmail) {
          return { allowed: false, reason: "email_rate_limit", retryAfterSeconds: windowMinutes * 60 };
        }
      }
      if (ip) {
        const res = await queryPostgres(
          env,
          `SELECT COUNT(*)::int AS cnt
           FROM public.pdc_app_logs
           WHERE "timestamp" > NOW() - ($1::int * INTERVAL '1 minute')
             AND "event" = ANY($2::text[])
             ${successFilter}
             AND "ip" = $3`,
          [windowMinutes, events, ip]
        );
        if ((res.rows?.[0]?.cnt || 0) >= maxPerIp) {
          return { allowed: false, reason: "ip_rate_limit", retryAfterSeconds: windowMinutes * 60 };
        }
      }
    } catch (err) {
      console.warn("Rate-limit DB check warning:", err?.message || err);
    }
  }

  return { allowed: true, ip, email: cleanEmail };
}

export function recordAuthAttempt(request = null, { bucket = "auth", email = "", windowMinutes = 15 } = {}) {
  const cleanEmail = normalizeEmail(email);
  const ip = extractClientIp(request);
  const windowMs = windowMinutes * 60 * 1000;
  if (cleanEmail) recordMemoryAttempt(`${bucket}:email:${cleanEmail}`, windowMs);
  if (ip) recordMemoryAttempt(`${bucket}:ip:${ip}`, windowMs);
}

export function rateLimitExceededResponse(retryAfterSeconds = 900, message = "Too many attempts. Please wait and try again later.") {
  return jsonResponse(
    { success: false, error: message, retryAfterSeconds },
    429,
    { "retry-after": String(retryAfterSeconds) }
  );
}
