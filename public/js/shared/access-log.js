/**
 * Non-blocking page access telemetry logger.
 */

export function sendAccessLog({ page = "home", scope = "", emailKeys = [] } = {}) {
  try {
    let email = "";
    for (const key of emailKeys) {
      const val = localStorage.getItem(key);
      if (val) {
        email = val;
        break;
      }
    }
    const payload = JSON.stringify({
      page,
      scope: scope || page,
      path: location.pathname,
      email,
      referrer: document.referrer || ""
    });
    if (navigator.sendBeacon) {
      navigator.sendBeacon("/api/log/access", new Blob([payload], { type: "application/json" }));
    } else {
      fetch("/api/log/access", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: payload,
        keepalive: true
      }).catch(() => {});
    }
  } catch (_) {}
}
