import { getSystemSetting, setSystemSetting } from "./repos/system-settings-repo.js";

export const CHECKIN_IP_WHITELIST_KEY = "checkin_ip_whitelist_v1";
export const CHECKIN_IP_WHITELIST_CATEGORY = "checkin";
export const BYPASS_ELIGIBLE_SECTION_TYPES = new Set(["industry", "community"]);

export const MIN_IPV4_PREFIX = 16;
export const MAX_IPV4_PREFIX = 32;
export const MIN_IPV6_PREFIX = 48;
export const MAX_IPV6_PREFIX = 128;

function normalizeSectionTypeValue(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function getSectionTypeCandidates(section) {
  if (!section || typeof section !== "object") return [];
  const rawValues = [
    section["section type"],
    section["section trainee type"],
    section["section_type"],
    section["section_trainee_type"],
    section["trainee type"],
    section.sectionType,
    section.traineeType
  ];
  const candidates = [];
  const seen = new Set();
  for (const val of rawValues) {
    const normalized = normalizeSectionTypeValue(val);
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      candidates.push(normalized);
    }
  }
  return candidates;
}

function isCandidateBypassEligible(candidate) {
  if (!candidate) return false;
  if (BYPASS_ELIGIBLE_SECTION_TYPES.has(candidate)) return true;
  if (/\b(industry|community)\b/i.test(candidate)) return true;
  return candidate.includes("industry") || candidate.includes("community");
}

export function getSectionTypeNormalized(section) {
  const candidates = getSectionTypeCandidates(section);
  if (candidates.length === 0) return "";
  const eligible = candidates.find(isCandidateBypassEligible);
  return eligible || candidates[0];
}

export function isSectionBypassEligible(section) {
  return getSectionTypeCandidates(section).some(isCandidateBypassEligible);
}

function parseIpv4Int(str) {
  const parts = String(str || "").split(".");
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    if (part.length > 1 && part.startsWith("0")) return null;
    const num = Number(part);
    if (!Number.isInteger(num) || num < 0 || num > 255) return null;
    value = ((value << 8) | num) >>> 0;
  }
  return value >>> 0;
}

function formatIpv4Int(num) {
  const n = num >>> 0;
  return [
    (n >>> 24) & 0xff,
    (n >>> 16) & 0xff,
    (n >>> 8) & 0xff,
    n & 0xff
  ].join(".");
}

function parseIpv6BigInt(str) {
  let raw = String(str || "").trim().toLowerCase();
  if (!raw || raw.includes("%")) return null;

  // Handle embedded IPv4 tail (e.g., ::ffff:203.113.10.5)
  const lastColon = raw.lastIndexOf(":");
  if (lastColon !== -1 && raw.slice(lastColon + 1).includes(".")) {
    const ipv4Tail = parseIpv4Int(raw.slice(lastColon + 1));
    if (ipv4Tail === null) return null;
    const hi = ((ipv4Tail >>> 16) & 0xffff).toString(16);
    const lo = (ipv4Tail & 0xffff).toString(16);
    raw = `${raw.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const dblSplit = raw.split("::");
  if (dblSplit.length > 2) return null;

  let hextets = [];
  if (dblSplit.length === 2) {
    const left = dblSplit[0] ? dblSplit[0].split(":") : [];
    const right = dblSplit[1] ? dblSplit[1].split(":") : [];
    const missing = 8 - (left.length + right.length);
    if (missing < 1) return null;
    hextets = [...left, ...Array(missing).fill("0"), ...right];
  } else {
    hextets = raw.split(":");
    if (hextets.length !== 8) return null;
  }

  if (hextets.length !== 8) return null;
  let value = 0n;
  for (const h of hextets) {
    if (!/^[0-9a-f]{1,4}$/.test(h)) return null;
    value = (value << 16n) | BigInt(parseInt(h, 16));
  }
  return value;
}

function formatIpv6BigInt(val) {
  const groups = [];
  for (let i = 7; i >= 0; i--) {
    groups.push(Number((val >> BigInt(i * 16)) & 0xffffn).toString(16));
  }
  // Find longest run of "0"s (>= 2 groups) per RFC 5952
  let bestStart = -1;
  let bestLen = 0;
  let curStart = -1;
  let curLen = 0;
  for (let i = 0; i < 8; i++) {
    if (groups[i] === "0") {
      if (curStart === -1) curStart = i;
      curLen++;
      if (curLen > bestLen) {
        bestStart = curStart;
        bestLen = curLen;
      }
    } else {
      curStart = -1;
      curLen = 0;
    }
  }
  if (bestLen < 2) return groups.join(":");
  const left = groups.slice(0, bestStart).join(":");
  const right = groups.slice(bestStart + bestLen).join(":");
  return `${left}::${right}`;
}

function ipv4MaskInt(prefix) {
  if (prefix <= 0) return 0;
  if (prefix >= 32) return 0xffffffff >>> 0;
  return (0xffffffff << (32 - prefix)) >>> 0;
}

function ipv6MaskBigInt(prefix) {
  if (prefix <= 0) return 0n;
  if (prefix >= 128) return (1n << 128n) - 1n;
  const allOnes = (1n << 128n) - 1n;
  return allOnes ^ ((1n << BigInt(128 - prefix)) - 1n);
}

/**
 * Validate and normalize an IPv4/IPv6 address or CIDR range.
 * Allows /16-/32 for IPv4 and /48-/128 for IPv6.
 */
export function parseAndValidateIpOrCidr(raw) {
  const trimmed = String(raw || "").trim();
  if (!trimmed) {
    return { ok: false, error: "IP or CIDR is required." };
  }

  const slashParts = trimmed.split("/");
  if (slashParts.length > 2) {
    return { ok: false, error: "Invalid IP/CIDR syntax." };
  }

  const addrPart = slashParts[0].trim();
  const hasMask = slashParts.length === 2;
  let prefix = null;

  if (hasMask) {
    const maskStr = slashParts[1].trim();
    if (!/^\d{1,3}$/.test(maskStr)) {
      return { ok: false, error: "Invalid CIDR prefix length." };
    }
    prefix = Number(maskStr);
  }

  if (addrPart.includes(".") && !addrPart.includes(":")) {
    const ipInt = parseIpv4Int(addrPart);
    if (ipInt === null) {
      return { ok: false, error: "Invalid IPv4 address." };
    }
    const effPrefix = hasMask ? prefix : 32;
    if (effPrefix < MIN_IPV4_PREFIX || effPrefix > MAX_IPV4_PREFIX) {
      return {
        ok: false,
        error: `IPv4 CIDR prefix must be between /${MIN_IPV4_PREFIX} and /${MAX_IPV4_PREFIX}.`
      };
    }
    const maskInt = ipv4MaskInt(effPrefix);
    const networkInt = (ipInt & maskInt) >>> 0;
    const normalized = effPrefix === 32 && !hasMask
      ? formatIpv4Int(ipInt)
      : `${formatIpv4Int(networkInt)}/${effPrefix}`;

    return {
      ok: true,
      version: 4,
      isCidr: hasMask && effPrefix < 32,
      prefix: effPrefix,
      network: networkInt,
      mask: maskInt,
      normalized
    };
  }

  if (addrPart.includes(":")) {
    const ipBig = parseIpv6BigInt(addrPart);
    if (ipBig === null) {
      return { ok: false, error: "Invalid IPv6 address." };
    }
    const effPrefix = hasMask ? prefix : 128;
    if (effPrefix < MIN_IPV6_PREFIX || effPrefix > MAX_IPV6_PREFIX) {
      return {
        ok: false,
        error: `IPv6 CIDR prefix must be between /${MIN_IPV6_PREFIX} and /${MAX_IPV6_PREFIX}.`
      };
    }
    const maskBig = ipv6MaskBigInt(effPrefix);
    const networkBig = ipBig & maskBig;
    const normalized = effPrefix === 128 && !hasMask
      ? formatIpv6BigInt(ipBig)
      : `${formatIpv6BigInt(networkBig)}/${effPrefix}`;

    return {
      ok: true,
      version: 6,
      isCidr: hasMask && effPrefix < 128,
      prefix: effPrefix,
      network: networkBig,
      mask: maskBig,
      normalized
    };
  }

  return { ok: false, error: "Invalid IPv4 or IPv6 address." };
}

function parseExactClientIp(clientIp) {
  let addr = String(clientIp || "").trim();
  if (!addr || addr.includes("/")) return null;
  const bracketMatch = addr.match(/^\[([^\]]+)\](?::\d+)?$/);
  if (bracketMatch) {
    addr = bracketMatch[1].trim();
  } else {
    const ipv4PortMatch = addr.match(/^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/);
    if (ipv4PortMatch) {
      addr = ipv4PortMatch[1];
    }
  }
  if (addr.includes(".") && !addr.includes(":")) {
    const v4 = parseIpv4Int(addr);
    return v4 === null ? null : { version: 4, value: v4 };
  }
  if (addr.includes(":")) {
    const v6 = parseIpv6BigInt(addr);
    if (v6 === null) return null;
    // Also detect IPv4-mapped IPv6 (::ffff:0:0/96) so an IPv4 whitelist entry still matches
    const v4MappedPrefix = 0xffff00000000n;
    const isV4Mapped = (v6 >> 32n) === 0xffffn;
    return {
      version: 6,
      value: v6,
      mappedV4: isV4Mapped && (v6 & v4MappedPrefix) === v4MappedPrefix
        ? Number(v6 & 0xffffffffn) >>> 0
        : null
    };
  }
  return null;
}

/**
 * Return the first matching whitelist entry for clientIp, or null.
 */
export function matchIpAgainstWhitelist(clientIp, entries = []) {
  const parsedClient = parseExactClientIp(clientIp);
  if (!parsedClient || !Array.isArray(entries) || entries.length === 0) {
    return null;
  }

  for (const entry of entries) {
    const rawIp = typeof entry === "string" ? entry : entry?.ip;
    const parsedEntry = parseAndValidateIpOrCidr(rawIp);
    if (!parsedEntry.ok) continue;

    if (parsedEntry.version === 4) {
      const clientV4 = parsedClient.version === 4 ? parsedClient.value : parsedClient.mappedV4;
      if (clientV4 !== null && clientV4 !== undefined) {
        if (((clientV4 & parsedEntry.mask) >>> 0) === parsedEntry.network) {
          return typeof entry === "string" ? { ip: parsedEntry.normalized } : entry;
        }
      }
    } else if (parsedEntry.version === 6 && parsedClient.version === 6) {
      if ((parsedClient.value & parsedEntry.mask) === parsedEntry.network) {
        return typeof entry === "string" ? { ip: parsedEntry.normalized } : entry;
      }
    }
  }

  return null;
}

function sanitizeWhitelistEntries(rawList) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  for (const item of rawList) {
    const isStringItem = typeof item === "string";
    if (!isStringItem && (!item || typeof item !== "object")) continue;
    const ip = String(isStringItem ? item : (item.ip || "")).trim();
    const parsed = parseAndValidateIpOrCidr(ip);
    if (!parsed.ok) continue;
    out.push({
      id: isStringItem ? crypto.randomUUID() : (String(item.id || "").trim() || crypto.randomUUID()),
      ip: parsed.normalized,
      note: isStringItem ? "" : String(item.note || "").trim().slice(0, 120),
      addedBy: isStringItem ? "" : String(item.addedBy || "").trim().toLowerCase(),
      addedAt: isStringItem ? new Date().toISOString() : (String(item.addedAt || "").trim() || new Date().toISOString())
    });
  }
  return out;
}

export async function getCheckinIpWhitelist(env = {}) {
  try {
    const raw = await getSystemSetting(env, CHECKIN_IP_WHITELIST_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return sanitizeWhitelistEntries(parsed);
  } catch (_) {
    return [];
  }
}

export async function saveCheckinIpWhitelist(env = {}, entries = [], updatedBy = "admin") {
  const clean = sanitizeWhitelistEntries(entries);
  await setSystemSetting(
    env,
    CHECKIN_IP_WHITELIST_KEY,
    JSON.stringify(clean),
    String(updatedBy || "admin"),
    CHECKIN_IP_WHITELIST_CATEGORY
  );
  return clean;
}
