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

async function runClientTier2(browser) {
  console.log(`\n=== Tier 2 Client Portal (${BASE_URL}/client/) ===`);
  let passed = 0;

  const mockMe = {
    authenticated: true,
    email: "client.qa@eiu.edu.vn",
    roles: ["client"],
    permissions: {},
    clientContext: { isEiu: false, userType: "industry" }
  };
  const mockTrainees = {
    clientInfo: { clientId: "ACME", clientNameVn: "ACME Corp", isEiu: false },
    summary: { totalTrainees: 1, totalEnrollments: 1, overallAttendancePct: 100, overallSurveyPct: 100 },
    trainees: [
      {
        fullName: "Nguyen Van A",
        email: "nva@acme.vn",
        phone: "0901234567",
        position: "Engineer",
        departmentName: "R&D",
        type: "Industry",
        totalCourses: 1,
        attendance: { checkedSlots: 2, totalSlots: 2, pct: 100 },
        surveys: { submitted: 1, required: 1 },
        courses: [
          {
            courseId: "C1",
            courseName: "Leadership 101",
            sectionId: "S1",
            sectionName: "Batch 1",
            learningStart: "2026-12-28T18:30:00Z",
            learningEnd: "2026-12-29T18:30:00Z",
            checkedSlots: 2,
            totalSlots: 2,
            attendancePct: 100,
            totalSurveys: 1,
            submittedSurveys: 1,
            certificateLink: ""
          }
        ]
      }
    ]
  };
  const mockProfile = {
    "client name vn": "Cong ty ACME",
    "client name en": "ACME Corp",
    "client address vn": "Binh Duong",
    "client address en": "Binh Duong",
    "tax code": "1234567890",
    "client phone number": "0274123456",
    "representative name vn": "Nguyen Van B",
    "representative name en": "Nguyen Van B",
    "representative position vn": "Giam doc",
    "representative position en": "Director",
    "client updater email": "client.qa@eiu.edu.vn"
  };
  const mockInquiries = [
    {
      "inquiry id": "INQ-1",
      "topic interest": "AI Workshop",
      "bd incharge": "PD Team",
      "inquiry status": "IN PROGRESS",
      "main objectives of training": "Learn practical AI workflows",
      "targeted trainee profile": "Engineers and leads",
      "targeted trainee qty": "25",
      "language perfer": "English",
      "online_offline": "Offline",
      "venue": "Eastern International University",
      "desired training timeline": "Q1 2027, weekends",
      "estimated duration": "2 days",
      "client representative name": "Nguyen Van B",
      "client representative email": "client.qa@eiu.edu.vn",
      "client representative postition": "Director",
      "client representative phone number": "0901234567"
    }
  ];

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

  // C-1: Corporate Profile Update (200 / 400 / 403 / 409 / 401)
  await runCase("C-1: POST /api/client/profile/update (200/400/401/403/409)", async (page) => {
    let mode = 400;
    await page.route("**/api/**", async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/api/auth/me") {
        return route.fulfill({ status: mode === 401 ? 401 : 200, contentType: "application/json", body: JSON.stringify(mode === 401 ? { authenticated: false } : mockMe) });
      }
      if (url.pathname === "/api/log/access") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
      if (url.pathname === "/api/client/trainees") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: mockTrainees }) });
      if (url.pathname === "/api/client/profile") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: mockProfile }) });
      if (url.pathname === "/api/client/profile/update") {
        assert.equal(route.request().method(), "POST");
        const body = JSON.parse(route.request().postData() || "{}");
        assert.ok(body["client updater email"]);
        if (mode === 400) return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_PROF_400" }) });
        if (mode === 403) return route.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_PROF_403" }) });
        if (mode === 409) return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_PROF_409" }) });
        if (mode === 401) return route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_PROF_401" }) });
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
    });

    await page.goto(`${BASE_URL}/client/`, { waitUntil: "networkidle" });
    await page.click("#navCorporate");
    await page.waitForSelector("#summaryContent .fw-bold");
    await page.click("#editBtn");
    await page.check("#agreementCheckbox");

    for (const code of [400, 403, 409]) {
      mode = code;
      await page.click('#profileForm button[type="submit"]');
      await page.waitForFunction((m) => document.querySelector("#customAlertMessage")?.textContent?.includes(m), `MOCK_PROF_${code}`);
      await page.keyboard.press("Escape");
      await page.waitForTimeout(80);
    }

    mode = 200;
    await page.click('#profileForm button[type="submit"]');
    await page.waitForSelector("#customAlertModal.show");
    await page.keyboard.press("Escape");

    // 401 session expired alert
    mode = 401;
    await page.evaluate(() => { window.addEventListener("beforeunload", (e) => e.preventDefault()); });
    await page.click("#editBtn");
    await page.check("#agreementCheckbox");
    await page.click('#profileForm button[type="submit"]');
    await page.waitForSelector("#customAlertModal.show");
  });

  // C-2: Training Inquiry Update + Deep-link + Unsaved Edits Kept on 409
  await runCase("C-2: POST /api/client/inquiry/update + deep-link + 409 preserves edits", async (page) => {
    let mode = 409;
    await page.route("**/api/**", async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(mockMe) });
      if (url.pathname === "/api/log/access") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
      if (url.pathname === "/api/client/inquiries") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: mockInquiries }) });
      if (url.pathname === "/api/client/inquiry/update") {
        assert.equal(route.request().method(), "POST");
        const body = JSON.parse(route.request().postData() || "{}");
        assert.equal(body["inquiry id"], "INQ-1");
        if (mode === 400) return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_INQ_400" }) });
        if (mode === 409) return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_INQ_CLOSED_409" }) });
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
    });

    await page.goto(`${BASE_URL}/client/?inquiry=INQ-1`, { waitUntil: "networkidle" });
    await page.waitForSelector("#viewInquiryDetail.active");
    const topicInput = page.locator('#inquiryForm [name="topic interest"]');
    await topicInput.fill("UNSAVED_AI_TOPIC");

    // 409 must keep unsaved edits on screen
    mode = 409;
    await page.click('#inquiryForm button[type="submit"]');
    await page.waitForFunction(() => document.querySelector("#customAlertMessage")?.textContent?.includes("MOCK_INQ_CLOSED_409"));
    assert.equal(await topicInput.inputValue(), "UNSAVED_AI_TOPIC");
    await page.keyboard.press("Escape");

    // VI -> EN -> VI must preserve unsaved edits
    await page.click('#pdLangToggle [data-lang="en"]');
    await page.click('#pdLangToggle [data-lang="vi"]');
    assert.equal(await topicInput.inputValue(), "UNSAVED_AI_TOPIC");

    // 400 keeps edits
    mode = 400;
    await page.click('#inquiryForm button[type="submit"]');
    await page.waitForFunction(() => document.querySelector("#customAlertMessage")?.textContent?.includes("MOCK_INQ_400"));
    assert.equal(await topicInput.inputValue(), "UNSAVED_AI_TOPIC");
    await page.keyboard.press("Escape");

    // 200 succeeds and returns to list
    mode = 200;
    await page.click('#inquiryForm button[type="submit"]');
    await page.waitForSelector("#viewInquiryList.active");
  });

  // C-3: PIN Change + Trainee modal GMT+7 date + Toast z-index check
  await runCase("C-3: POST /api/auth/set-pin + trainee modal GMT+7 & toast layering", async (page) => {
    let mode = 400;
    await page.route("**/api/**", async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(mockMe) });
      if (url.pathname === "/api/log/access") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
      if (url.pathname === "/api/client/trainees") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: mockTrainees }) });
      if (url.pathname === "/api/auth/set-pin") {
        assert.equal(route.request().method(), "POST");
        const body = JSON.parse(route.request().postData() || "{}");
        assert.equal(body.pin, "1234");
        if (mode === 400) return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_PIN_400" }) });
        if (mode === 409) return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_PIN_409" }) });
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
    });

    await page.goto(`${BASE_URL}/client/`, { waitUntil: "networkidle" });
    await page.waitForSelector('[data-action="view-trainee"]');
    await page.click('[data-action="view-trainee"]');
    await page.waitForSelector("#traineeProfileModal.show");
    // 2026-12-28T18:30:00Z -> 29/12/2026 in GMT+7
    assert.ok((await page.textContent("#traineeModalBody"))?.includes("29/12/2026"), "Expected GMT+7 date 29/12/2026");

    // Toast root z-index must exceed open modal z-index
    const zCheck = await page.evaluate(() => {
      const toast = document.getElementById("appToastRoot");
      const modal = document.getElementById("traineeProfileModal");
      return {
        toastZ: Number(getComputedStyle(toast).zIndex || 0),
        modalZ: Number(getComputedStyle(modal).zIndex || 0)
      };
    });
    assert.ok(zCheck.toastZ > zCheck.modalZ && zCheck.toastZ >= 1100, `toastZ=${zCheck.toastZ} must be > modalZ=${zCheck.modalZ}`);

    await page.keyboard.press("Escape");
    await page.waitForTimeout(80);

    await page.click("#navPersonal");
    await page.fill("#changePinInput", "1234");
    await page.evaluate(() => localStorage.setItem("pdhub_session_token", "mock-tok"));

    mode = 400;
    await page.click('[data-action="update-pin"]');
    await page.waitForFunction(() => document.querySelector("#customAlertMessage")?.textContent?.includes("MOCK_PIN_400"));
    await page.keyboard.press("Escape");

    mode = 409;
    await page.click('[data-action="update-pin"]');
    await page.waitForFunction(() => document.querySelector("#customAlertMessage")?.textContent?.includes("MOCK_PIN_409"));
    await page.keyboard.press("Escape");

    mode = 200;
    await page.click('[data-action="update-pin"]');
    await page.waitForSelector("#customAlertModal.show");
    assert.equal(await page.inputValue("#changePinInput"), "");
  });

  return passed;
}

async function main() {
  const browser = await launchBrowser();
  try {
    const homePassed = await runHomeTier2(browser);
    const clientPassed = await runClientTier2(browser);
    console.log(`\nTier 2 Result: ${homePassed + clientPassed} passed, 0 failed (0 real DB writes).`);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error("❌ Tier 2 runner failed:", err);
  process.exit(1);
});
