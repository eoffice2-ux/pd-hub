/**
 * test-script/test-foundation-tier2.mjs
 * Automated Headless Network-Intercept QA Runner (ZERO real DB writes, zero manual OAuth).
 * Uses playwright-core with system Chrome (channel: "chrome") or cached Chromium.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const BASE_URL = String(process.env.BASE_URL || "https://dev.pd-onestop.pages.dev").replace(/\/$/, "");

function findCachedChromium() {
  const localAppData = process.env.LOCALAPPDATA || "";
  const cacheDir = path.join(localAppData, "ms-playwright");
  if (!fs.existsSync(cacheDir)) return null;
  const dirs = fs.readdirSync(cacheDir).filter((d) => d.startsWith("chromium-")).sort().reverse();
  for (const d of dirs) {
    const exe = path.join(cacheDir, d, "chrome-win64", "chrome.exe");
    const exeAlt = path.join(cacheDir, d, "chrome-win", "chrome.exe");
    if (fs.existsSync(exe)) return exe;
    if (fs.existsSync(exeAlt)) return exeAlt;
  }
  return null;
}

async function launchBrowser() {
  try {
    return await chromium.launch({ channel: "chrome", headless: true });
  } catch (_) {
    const cached = findCachedChromium();
    if (cached) return await chromium.launch({ executablePath: cached, headless: true });
    throw new Error("Could not launch system Chrome or cached Chromium in ms-playwright.");
  }
}

async function runHomeTier2(browser) {
  console.log(`\n=== Tier 2 Home Portal (${BASE_URL}/) ===`);
  let passed = 0;

  async function runCase(name, fn) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    try {
      await fn(page);
      passed++;
      console.log(`✅ ${name}`);
    } finally {
      await ctx.close();
    }
  }

  // H-1: OTP Send (400 / 401 / 409 / 200)
  await runCase("H-1: POST /api/auth/send-otp (200/400/401/409)", async (page) => {
    let accessTypeCalls = 0;
    let otpMode = 400;
    await page.route("**/api/**", async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/api/auth/me") {
        return route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ authenticated: false }) });
      }
      if (url.pathname === "/api/log/access") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
      }
      if (url.pathname === "/api/auth/access-type") {
        accessTypeCalls++;
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { exists: true, hasPin: false } }) });
      }
      if (url.pathname === "/api/auth/send-otp") {
        assert.equal(route.request().method(), "POST");
        const payload = JSON.parse(route.request().postData() || "{}");
        assert.equal(payload.email, "user@eiu.edu.vn");
        assert.equal(payload.scope, "hub");
        if (otpMode === 400) return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_OTP_400" }) });
        if (otpMode === 401) return route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_OTP_401" }) });
        if (otpMode === 409) return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_OTP_409" }) });
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
    });

    await page.goto(`${BASE_URL}/`, { waitUntil: "networkidle" });
    await page.fill("#hubEmailInput", "user@eiu.edu.vn");

    await page.click("#hubContinueBtn");
    await page.waitForFunction(() => document.querySelector("#hubAuthAlert")?.textContent?.includes("MOCK_OTP_400"));

    otpMode = 401;
    await page.click("#hubContinueBtn");
    await page.waitForFunction(() => document.querySelector("#hubAuthAlert")?.textContent?.includes("MOCK_OTP_401"));

    otpMode = 409;
    await page.click("#hubContinueBtn");
    await page.waitForFunction(() => document.querySelector("#hubAuthAlert")?.textContent?.includes("MOCK_OTP_409"));

    otpMode = 200;
    await page.click("#hubContinueBtn");
    await page.waitForSelector("#hubLoginStepOtp:not(.d-none)");
    assert.equal((await page.textContent("#hubOtpEmailLabel"))?.trim(), "user@eiu.edu.vn");
    assert.ok(accessTypeCalls >= 4);
  });

  // H-2: PIN Verify (200 ok:false / 400 / 401 / 409 / 200 ok:true)
  await runCase("H-2: POST /api/auth/verify-pin (200 ok:false, 400, 401, 409, 200 ok:true)", async (page) => {
    let authed = false;
    let pinMode = "bad_200";
    await page.route("**/api/**", async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/api/auth/me") {
        if (!authed) return route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ authenticated: false }) });
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ authenticated: true, email: "pin@eiu.edu.vn", roles: ["trainee"], permissions: {} }) });
      }
      if (url.pathname === "/api/auth/access-type") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { exists: true, hasPin: true } }) });
      }
      if (url.pathname === "/api/auth/verify-pin") {
        assert.equal(route.request().method(), "POST");
        const body = JSON.parse(route.request().postData() || "{}");
        assert.equal(body.portal, "hub");
        if (pinMode === "bad_200") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { ok: false } }) });
        if (pinMode === "err_400") return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_PIN_400" }) });
        if (pinMode === "err_401") return route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_PIN_401" }) });
        if (pinMode === "err_409") return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_PIN_409" }) });
        authed = true;
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { ok: true, email: "pin@eiu.edu.vn", roles: ["trainee"], token: "mock-tok" } }) });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
    });

    await page.goto(`${BASE_URL}/`, { waitUntil: "networkidle" });
    await page.fill("#hubEmailInput", "pin@eiu.edu.vn");
    await page.click("#hubContinueBtn");
    await page.waitForSelector("#hubLoginStepPin:not(.d-none)");

    await page.fill("#hubPinInput", "0000");
    await page.click("#hubVerifyPinBtn");
    await page.waitForSelector("#hubAuthAlert:not(.d-none)");

    pinMode = "err_400";
    await page.click("#hubVerifyPinBtn");
    await page.waitForFunction(() => document.querySelector("#hubAuthAlert")?.textContent?.includes("MOCK_PIN_400"));

    pinMode = "err_401";
    await page.click("#hubVerifyPinBtn");
    await page.waitForFunction(() => document.querySelector("#hubAuthAlert")?.textContent?.includes("MOCK_PIN_401"));

    pinMode = "err_409";
    await page.click("#hubVerifyPinBtn");
    await page.waitForFunction(() => document.querySelector("#hubAuthAlert")?.textContent?.includes("MOCK_PIN_409"));

    pinMode = "ok";
    await page.click("#hubVerifyPinBtn");
    await page.waitForSelector("#hubPortalSection:not(.d-none)");
  });

  // H-3: OTP Verify (400 / 401 / 409 / 200)
  await runCase("H-3: POST /api/auth/verify-otp (400, 401, 409, 200)", async (page) => {
    let authed = false;
    let verifyMode = 400;
    await page.route("**/api/**", async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/api/auth/me") {
        if (!authed) return route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ authenticated: false }) });
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ authenticated: true, email: "otp@eiu.edu.vn", roles: ["trainee"], permissions: {} }) });
      }
      if (url.pathname === "/api/auth/access-type") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { exists: true, hasPin: false } }) });
      }
      if (url.pathname === "/api/auth/send-otp") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
      }
      if (url.pathname === "/api/auth/verify-otp") {
        assert.equal(route.request().method(), "POST");
        const body = JSON.parse(route.request().postData() || "{}");
        assert.equal(body.scope, "hub");
        if (verifyMode === 400) return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_VERIFY_400" }) });
        if (verifyMode === 401) return route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_VERIFY_401" }) });
        if (verifyMode === 409) return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_VERIFY_409" }) });
        authed = true;
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { email: "otp@eiu.edu.vn", roles: ["trainee"], token: "mock-otp-tok" } }) });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
    });

    await page.goto(`${BASE_URL}/`, { waitUntil: "networkidle" });
    await page.fill("#hubEmailInput", "otp@eiu.edu.vn");
    await page.click("#hubContinueBtn");
    await page.waitForSelector("#hubLoginStepOtp:not(.d-none)");

    await page.fill("#hubOtpInput", "123456");
    await page.click("#hubVerifyOtpBtn");
    await page.waitForFunction(() => document.querySelector("#hubAuthAlert")?.textContent?.includes("MOCK_VERIFY_400"));

    verifyMode = 401;
    await page.click("#hubVerifyOtpBtn");
    await page.waitForFunction(() => document.querySelector("#hubAuthAlert")?.textContent?.includes("MOCK_VERIFY_401"));

    verifyMode = 409;
    await page.click("#hubVerifyOtpBtn");
    await page.waitForFunction(() => document.querySelector("#hubAuthAlert")?.textContent?.includes("MOCK_VERIFY_409"));

    verifyMode = 200;
    await page.click("#hubVerifyOtpBtn");
    await page.waitForSelector("#hubPortalSection:not(.d-none)");
  });

  return passed;
}

async function main() {
  const browser = await launchBrowser();
  try {
    const homePassed = await runHomeTier2(browser);
    console.log(`\nTier 2 Result: ${homePassed} passed, 0 failed (0 real DB writes).`);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error("❌ Tier 2 runner failed:", err);
  process.exit(1);
});
