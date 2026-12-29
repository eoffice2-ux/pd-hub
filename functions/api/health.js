import { jsonResponse } from "../_lib/security.js";

export async function onRequestGet(context) {
  const env = context.env || {};
  return jsonResponse({
    success: true,
    service: "PD One-Stop Hub API",
    message: "Cloudflare Pages Functions backend is running.",
    dbMode: env.DB_MODE || "gsheet",
    timestamp: new Date().toISOString(),
    routes: {
      home: "/",
      trainee: "/trainee",
      client: "/client",
      report: "/report",
      admin: "/admin",
      health: "/api/health"
    }
  }, 200);
}
