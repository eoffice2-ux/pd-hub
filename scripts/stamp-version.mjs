/**
 * scripts/stamp-version.mjs
 * Stamps public/version.json and all 5 HTML entrypoints with a deterministic build ID
 * (meta[name="pd-build-version"] + ?v=<BUILD_ID> on local CSS/JS assets only).
 */

import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export const HTML_ENTRYPOINTS = [
  "public/index.html",
  "public/admin/index.html",
  "public/client/index.html",
  "public/report.html",
  "public/trainee/index.html"
];

const EXTERNAL_URL_RE = /^(?:https?:|\/\/|data:|blob:|mailto:|#)/i;

function pad2(n) {
  return String(n).padStart(2, "0");
}

export function generateBuildId(cwd = process.cwd(), now = new Date()) {
  const stamp = [
    now.getUTCFullYear(),
    pad2(now.getUTCMonth() + 1),
    pad2(now.getUTCDate())
  ].join("") + "-" + [
    pad2(now.getUTCHours()),
    pad2(now.getUTCMinutes()),
    pad2(now.getUTCSeconds())
  ].join("");

  let sha = "nogit";
  try {
    const out = execSync("git rev-parse --short HEAD", { cwd, stdio: ["ignore", "pipe", "ignore"] })
      .toString("utf8")
      .trim();
    if (out && /^[a-f0-9]+$/i.test(out)) sha = out.toLowerCase();
  } catch (_) {}

  return `${stamp}-${sha}`;
}

export function appendVersionQuery(rawUrl, buildId) {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed || EXTERNAL_URL_RE.test(trimmed)) return rawUrl;

  const hashIdx = trimmed.indexOf("#");
  const hash = hashIdx >= 0 ? trimmed.slice(hashIdx) : "";
  const withoutHash = hashIdx >= 0 ? trimmed.slice(0, hashIdx) : trimmed;

  const qIdx = withoutHash.indexOf("?");
  const pathname = qIdx >= 0 ? withoutHash.slice(0, qIdx) : withoutHash;
  const search = qIdx >= 0 ? withoutHash.slice(qIdx + 1) : "";

  const params = new URLSearchParams(search);
  params.set("v", buildId);
  return `${pathname}?${params.toString()}${hash}`;
}

export function stampHtmlContent(html, buildId) {
  let out = String(html || "");
  const metaTag = `<meta name="pd-build-version" content="${buildId}" />`;

  if (/<meta\s+name=["']pd-build-version["'][^>]*>/i.test(out)) {
    out = out.replace(/<meta\s+name=["']pd-build-version["'][^>]*>/i, metaTag);
  } else if (/<meta\s+name=["']format-detection["'][^>]*>/i.test(out)) {
    out = out.replace(
      /(<meta\s+name=["']format-detection["'][^>]*>)/i,
      `$1\n    ${metaTag}`
    );
  } else {
    out = out.replace(/(<\/head>)/i, `    ${metaTag}\n  $1`);
  }

  // Stamp local <link rel="stylesheet" href="..."> tags
  out = out.replace(/<link\b[^>]*>/gi, (tag) => {
    if (!/\brel=["'][^"']*\bstylesheet\b[^"']*["']/i.test(tag)) return tag;
    return tag.replace(/\bhref=(["'])([^"']+)\1/i, (m, q, url) => {
      const next = appendVersionQuery(url, buildId);
      return `href=${q}${next}${q}`;
    });
  });

  // Stamp local <script src="..."> tags
  out = out.replace(/<script\b[^>]*>/gi, (tag) => {
    if (!/\bsrc=/i.test(tag)) return tag;
    return tag.replace(/\bsrc=(["'])([^"']+)\1/i, (m, q, url) => {
      const next = appendVersionQuery(url, buildId);
      return `src=${q}${next}${q}`;
    });
  });

  return out;
}

export function stampProject({ rootDir = process.cwd(), version = "", dryRun = false } = {}) {
  const buildId = String(version || "").trim() || generateBuildId(rootDir);
  const builtAt = new Date().toISOString();
  const versionPayload = JSON.stringify({ version: buildId, builtAt }, null, 2) + "\n";

  const versionJsonPath = path.join(rootDir, "public/version.json");
  if (!dryRun) {
    fs.mkdirSync(path.dirname(versionJsonPath), { recursive: true });
    fs.writeFileSync(versionJsonPath, versionPayload, "utf8");
  }

  const updatedFiles = [];
  for (const rel of HTML_ENTRYPOINTS) {
    const abs = path.join(rootDir, rel);
    if (!fs.existsSync(abs)) continue;
    const prev = fs.readFileSync(abs, "utf8");
    const next = stampHtmlContent(prev, buildId);
    if (!dryRun && next !== prev) {
      fs.writeFileSync(abs, next, "utf8");
    }
    updatedFiles.push(rel);
  }

  return { buildId, builtAt, versionJsonPath, updatedFiles };
}

function parseCliArgs(argv) {
  let version = "";
  let rootDir = process.cwd();
  let dryRun = false;
  for (const arg of argv) {
    if (arg.startsWith("--version=")) version = arg.slice("--version=".length);
    else if (arg.startsWith("--root=")) rootDir = path.resolve(arg.slice("--root=".length));
    else if (arg === "--dry-run") dryRun = true;
  }
  return { version, rootDir, dryRun };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const opts = parseCliArgs(process.argv.slice(2));
  const res = stampProject(opts);
  console.log(
    `${opts.dryRun ? "[dry-run] " : ""}Stamped build version ${res.buildId} across public/version.json and ${res.updatedFiles.length} HTML entrypoints.`
  );
}
