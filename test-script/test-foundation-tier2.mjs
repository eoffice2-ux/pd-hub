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
    await page.waitForFunction(() => !document.getElementById("customAlertModal")?.classList.contains("show"));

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
    await page.waitForFunction(() => !document.getElementById("customAlertModal")?.classList.contains("show"));

    // 200 succeeds and shows success alert (note: ?inquiry=INQ-1 deep-link may re-open detail on fast reload)
    let saved200 = false;
    mode = 200;
    page.on("response", (resp) => {
      if (resp.url().includes("/api/client/inquiry/update") && resp.status() === 200) saved200 = true;
    });
    await page.click('#inquiryForm button[type="submit"]');
    await page.waitForSelector("#customAlertModal.show");
    assert.ok(saved200, "Expected POST /api/client/inquiry/update 200");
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

async function runTraineeTier2(browser) {
  console.log(`\n=== Tier 2 Trainee Portal (${BASE_URL}/trainee/) ===`);
  let passed = 0;

  const mockMe = {
    authenticated: true,
    email: "trainee.qa@gmail.com",
    roles: ["trainee"],
    permissions: {}
  };
  const mockProfile = {
    fullName: "Tran Thi B",
    phone: "0901234567",
    gender: "Female",
    organization: "ACME Vietnam",
    organizationId: "ORG-1",
    position: "Analyst",
    traineeType: "Industry",
    department: "Ops",
    school: "",
    isNew: false
  };
  const mockSections = [
    {
      id: "SEC-1",
      name: "AI Fundamentals",
      date: "28/12/2026",
      venue: "EIU Room 101",
      status: "Open for registration",
      maxParticipants: 10,
      currentCount: 5,
      isRegistered: false
    }
  ];
  const mockSectionDetails = {
    sectionId: "SEC-1",
    nameEn: "AI Fundamentals",
    nameVn: "Nhap mon AI",
    sectionNumber: "01",
    courseName: "AI",
    date: "28/12/2026",
    venue: "EIU",
    roomTitle: "101",
    traineeType: "Industry",
    sectionType: "Offline",
    status: "Open for registration",
    bdIncharge: "PD Team"
  };

  const today = new Date();
  const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;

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

  // T-1: Profile Update + VI/EN preservation + PDADMIN_PREVIEW_READONLY
  await runCase("T-1: POST /api/trainee/profile/update (200/400/403/409)", async (page) => {
    let mode = 403;
    await page.route("**/api/**", async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(mockMe) });
      if (url.pathname === "/api/log/access") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
      if (url.pathname === "/api/trainee/profile") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: mockProfile }) });
      if (url.pathname === "/api/trainee/sections") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: mockSections }) });
      if (url.pathname === "/api/trainee/profile/update") {
        assert.equal(route.request().method(), "POST");
        const body = JSON.parse(route.request().postData() || "{}");
        assert.equal(body.email, mockMe.email);
        if (mode === 403) return route.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ success: false, code: "PDADMIN_PREVIEW_READONLY", error: "Readonly" }) });
        if (mode === 400) return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_TR_PROF_400" }) });
        if (mode === 409) return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_TR_PROF_409" }) });
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    await page.goto(`${BASE_URL}/trainee/?view=profile`, { waitUntil: "networkidle" });
    await page.click("#editBtn");
    await page.fill('#profileForm [name="fullName"]', "UNSAVED_TRAINEE_NAME");
    await page.click('#pdLangToggle [data-lang="en"]');
    await page.click('#pdLangToggle [data-lang="vi"]');
    assert.equal(await page.inputValue('#profileForm [name="fullName"]'), "UNSAVED_TRAINEE_NAME");

    mode = 403;
    await page.click("#saveBtn");
    await page.waitForSelector("#customAlertModal.show");
    await page.keyboard.press("Escape");

    mode = 400;
    await page.click("#saveBtn");
    await page.waitForFunction(() => document.querySelector("#customAlertMessage")?.textContent?.includes("MOCK_TR_PROF_400"));
    await page.keyboard.press("Escape");

    mode = 409;
    await page.click("#saveBtn");
    await page.waitForFunction(() => document.querySelector("#customAlertMessage")?.textContent?.includes("MOCK_TR_PROF_409"));
    await page.keyboard.press("Escape");

    mode = 200;
    await page.click("#saveBtn");
    await page.waitForSelector("#appToastRoot .pd-toast");
    await page.waitForFunction(() => {
      const el = document.querySelector("#appToastRoot .pd-toast");
      return el && getComputedStyle(el).opacity === "1";
    });
    const toastStyle = await page.evaluate(() => {
      const el = document.querySelector("#appToastRoot .pd-toast");
      const root = document.getElementById("appToastRoot");
      return { opacity: getComputedStyle(el).opacity, z: Number(getComputedStyle(root).zIndex || 0) };
    });
    assert.equal(toastStyle.opacity, "1");
    assert.ok(toastStyle.z >= 1100);
  });

  // T-2: Pending Org Register + #orgDisambiguationModal stacked open/close
  await runCase("T-2: POST /api/trainee/organizations/register-pending + disambiguation modal", async (page) => {
    let regStatus = 400;
    await page.route("**/api/**", async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(mockMe) });
      if (url.pathname === "/api/log/access") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
      if (url.pathname === "/api/trainee/profile") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: mockProfile }) });
      if (url.pathname === "/api/trainee/organizations/search") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [{ id: "ORG-9", name: "Beta Solutions", source: "official" }] }) });
      }
      if (url.pathname === "/api/trainee/organizations/register-pending") {
        assert.equal(route.request().method(), "POST");
        if (regStatus === 400) return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_ORG_400" }) });
        if (regStatus === 409) return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_ORG_409" }) });
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, pd_id: "pd_new_co", name: "Brand New Co" }) });
      }
      if (url.pathname === "/api/trainee/profile/update") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    await page.goto(`${BASE_URL}/trainee/?view=profile`, { waitUntil: "networkidle" });
    await page.click("#editBtn");
    await page.fill("#profOrg", "Brand New Co");
    await page.waitForSelector("#useThisNameBtn");

    regStatus = 400;
    await page.dispatchEvent("#useThisNameBtn", "mousedown");
    await page.waitForFunction(() => document.querySelector("#customAlertMessage")?.textContent?.includes("MOCK_ORG_400"));
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.getElementById("customAlertModal")?.classList.contains("show"));

    // Submit unconfirmed org -> opens #orgDisambiguationModal
    regStatus = 200;
    await page.click("#saveBtn");
    await page.waitForSelector("#orgDisambiguationModal.show");
    await page.click("#cand_opt_new");
    await page.click("#disambigConfirmBtn");
    await page.waitForFunction(() => document.getElementById("profOrgId")?.value === "pd_new_co");
  });

  // T-3: Course Registration optimistic + rollback on Section Full / Forbidden
  await runCase("T-3: POST /api/trainee/register (Section Full rollback, Forbidden, Success)", async (page) => {
    let regResp = { status: 200, body: { success: true, status: "Section Full", message: "MOCK_FULL" } };
    await page.route("**/api/**", async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(mockMe) });
      if (url.pathname === "/api/log/access") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
      if (url.pathname === "/api/trainee/profile") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: mockProfile }) });
      if (url.pathname === "/api/trainee/sections") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: mockSections }) });
      if (url.pathname === "/api/trainee/section/details") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: mockSectionDetails }) });
      if (url.pathname === "/api/trainee/register") {
        assert.equal(route.request().method(), "POST");
        return route.fulfill({ status: regResp.status, contentType: "application/json", body: JSON.stringify(regResp.body) });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    await page.goto(`${BASE_URL}/trainee/`, { waitUntil: "networkidle" });
    await page.click('[data-action="open-registration"]');
    await page.waitForSelector('[data-action="finalize-registration"]');
    await page.click('[data-action="finalize-registration"]');
    await page.waitForFunction(() => document.getElementById("catalog-capacity-text-SEC-1")?.textContent?.trim() === "5 / 10");

    // Forbidden -> switches to #viewProfile
    regResp = { status: 200, body: { success: true, status: "Forbidden", message: "MOCK_FORBIDDEN" } };
    await page.click('[data-action="open-registration"]');
    await page.waitForSelector('[data-action="finalize-registration"]');
    await page.click('[data-action="finalize-registration"]');
    await page.waitForSelector("#viewProfile.active");

    // Success
    regResp = { status: 200, body: { success: true, status: "Success", message: "Registered!" } };
    await page.click("#navCatalog");
    await page.waitForSelector('[data-action="open-registration"]');
    await page.click('[data-action="open-registration"]');
    await page.waitForSelector('[data-action="finalize-registration"]');
    await page.click('[data-action="finalize-registration"]');
    await page.waitForFunction(() => document.getElementById("catalog-badge-SEC-1")?.textContent?.includes("Registered"));
  });

  // T-4: Check-in Submit + Wi-Fi bypass fallback
  await runCase("T-4: POST /api/trainee/checkin/submit + Wi-Fi fallback", async (page) => {
    let ciMode = "fallback";
    await page.route("**/api/**", async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(mockMe) });
      if (url.pathname === "/api/log/access") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
      if (url.pathname === "/api/trainee/profile") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: mockProfile }) });
      if (url.pathname === "/api/trainee/active-sections") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [{ sectionId: "SEC-1", courseName: "AI", date: "28/12/2026", status: "Active" }] }) });
      if (url.pathname === "/api/trainee/checkin/data") {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            success: true,
            data: {
              canBypassCode: true,
              plans: [{ "checkin slot id": "SLOT-1", "checkin date": todayIso, "checkin type": "Flexible Check-In" }],
              logs: []
            }
          })
        });
      }
      if (url.pathname === "/api/trainee/checkin/submit") {
        assert.equal(route.request().method(), "POST");
        if (ciMode === "fallback") return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ success: false, status: "Incorrect Code", message: "Check-in code required" }) });
        if (ciMode === "409") return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ success: false, message: "MOCK_CI_409" }) });
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, message: "Checked in!" }) });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    await page.goto(`${BASE_URL}/trainee/?view=active`, { waitUntil: "networkidle" });
    await page.click('[data-action="open-active-section"]');
    await page.waitForSelector('[data-action="bypass-checkin"]');

    ciMode = "fallback";
    await page.click('[data-action="bypass-checkin"]');
    await page.waitForSelector("#checkinModal.show");

    ciMode = "409";
    await page.fill("#inputCheckinCode", "123456");
    await page.click("#btnSubmitCheckin");
    await page.waitForFunction(() => document.getElementById("checkinErrorMsg")?.textContent?.includes("MOCK_CI_409"));

    ciMode = "200";
    await page.click("#btnSubmitCheckin");
    await page.waitForFunction(() => document.querySelector('[data-slot-id="SLOT-1"] .badge')?.className?.includes("bg-success"));
  });

  // T-5: Feedback Submit
  await runCase("T-5: POST /api/trainee/forms/submit (403/400/409/200)", async (page) => {
    let fbMode = 403;
    await page.route("**/api/**", async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(mockMe) });
      if (url.pathname === "/api/log/access") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
      if (url.pathname === "/api/trainee/profile") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: mockProfile }) });
      if (url.pathname === "/api/trainee/active-sections") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [{ sectionId: "SEC-1", courseName: "AI", date: "28/12/2026", status: "Active" }] }) });
      if (url.pathname === "/api/trainee/checkin/data") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { plans: [], logs: [] } }) });
      if (url.pathname === "/api/trainee/forms") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [{ formId: "F-1", mappingId: "M-1", title: "Post-Course Survey", status: "Active", startTime: "2026-12-28T01:00:00Z", endTime: "2026-12-30T01:00:00Z" }] }) });
      }
      if (url.pathname === "/api/trainee/forms/questions") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [{ questionId: "Q1", type: "short_text", text: "Any comments?", isRequired: true }] }) });
      }
      if (url.pathname === "/api/trainee/forms/submit") {
        assert.equal(route.request().method(), "POST");
        if (fbMode === 403) return route.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ success: false, code: "PDADMIN_PREVIEW_READONLY", error: "Readonly" }) });
        if (fbMode === 409) return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_FB_409" }) });
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    await page.goto(`${BASE_URL}/trainee/?view=active`, { waitUntil: "networkidle" });
    await page.click('[data-action="open-active-section"]');
    await page.waitForSelector('[data-action="view-active-forms"]');
    await page.click('[data-action="view-active-forms"]');
    await page.waitForSelector('[data-action="open-form-renderer"]');
    await page.click('[data-action="open-form-renderer"]');
    await page.waitForSelector('#dynamicFormContainer [name="Q1"]');
    await page.fill('#dynamicFormContainer [name="Q1"]', "Great course!");

    fbMode = 403;
    await page.click("#btnSubmitForm");
    await page.waitForSelector("#customAlertModal.show");
    await page.keyboard.press("Escape");

    fbMode = 409;
    await page.click("#btnSubmitForm");
    await page.waitForFunction(() => document.querySelector("#customAlertMessage")?.textContent?.includes("MOCK_FB_409"));
    await page.keyboard.press("Escape");

    fbMode = 200;
    await page.click("#btnSubmitForm");
    await page.waitForSelector("#formsModal.show");
    assert.equal(await page.textContent("#form-badge-M-1"), "Completed");
  });

  // T-6: PIN Set
  await runCase("T-6: POST /api/trainee/pin/set (400/409/200)", async (page) => {
    let mode = 400;
    await page.route("**/api/**", async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(mockMe) });
      if (url.pathname === "/api/log/access") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
      if (url.pathname === "/api/trainee/profile") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: mockProfile }) });
      if (url.pathname === "/api/trainee/pin/set") {
        assert.equal(route.request().method(), "POST");
        if (mode === 400) return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_TR_PIN_400" }) });
        if (mode === 409) return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_TR_PIN_409" }) });
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    await page.goto(`${BASE_URL}/trainee/?view=profile`, { waitUntil: "networkidle" });
    await page.fill("#changePinInput", "4321");

    mode = 400;
    await page.click('[data-action="update-pin"]');
    await page.waitForFunction(() => document.querySelector("#customAlertMessage")?.textContent?.includes("MOCK_TR_PIN_400"));
    await page.keyboard.press("Escape");

    mode = 409;
    await page.click('[data-action="update-pin"]');
    await page.waitForFunction(() => document.querySelector("#customAlertMessage")?.textContent?.includes("MOCK_TR_PIN_409"));
    await page.keyboard.press("Escape");

    mode = 200;
    await page.click('[data-action="update-pin"]');
    await page.waitForSelector("#appToastRoot .pd-toast");
    assert.equal(await page.inputValue("#changePinInput"), "");
  });

  // T-7: PIN Verify (200 ok:false, 400, 409, 200 ok:true)
  await runCase("T-7: POST /api/trainee/pin/verify (200 ok:false, 400, 409, 200 ok:true)", async (page) => {
    let mode = "ok_false";
    let isAuthed = false;
    await page.route("**/api/**", async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/api/auth/me") {
        return route.fulfill({ status: isAuthed ? 200 : 401, contentType: "application/json", body: JSON.stringify(isAuthed ? mockMe : { authenticated: false }) });
      }
      if (url.pathname === "/api/trainee/access-type") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { exists: true, hasPin: true } }) });
      }
      if (url.pathname === "/api/trainee/pin/verify") {
        assert.equal(route.request().method(), "POST");
        if (mode === "ok_false") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { ok: false } }) });
        if (mode === "400") return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_VP_400" }) });
        if (mode === "409") return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_VP_409" }) });
        isAuthed = true;
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { ok: true, token: "mock-tok", email: mockMe.email, roles: ["trainee"] } }) });
      }
      if (url.pathname === "/api/trainee/profile") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: mockProfile }) });
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    // Note: unauthenticated /trainee/ redirects to /?next=...; intercept redirect by loading /trainee/ after stubbing location.replace via init script
    await page.route("**/js/trainee/main.js*", async (route) => {
      const resp = await route.fetch();
      let js = await resp.text();
      js = js.replace(
        "window.location.replace(",
        'document.documentElement.classList.remove("auth-checking"); void ('
      );
      return route.fulfill({ response: resp, body: js });
    });
    await page.goto(`${BASE_URL}/trainee/`, { waitUntil: "networkidle" });
    await page.fill("#emailInput", mockMe.email);
    await page.click('[data-action="login-step1"]');
    await page.waitForSelector('[data-action="show-pin-entry"]');
    await page.click('[data-action="show-pin-entry"]');
    await page.fill("#pinInput", "1234");

    mode = "ok_false";
    await page.click('[data-action="submit-pin"]');
    await page.waitForSelector("#customAlertModal.show");
    await page.keyboard.press("Escape");

    mode = "400";
    await page.click('[data-action="submit-pin"]');
    await page.waitForFunction(() => document.querySelector("#customAlertMessage")?.textContent?.includes("MOCK_VP_400"));
    await page.keyboard.press("Escape");

    mode = "409";
    await page.click('[data-action="submit-pin"]');
    await page.waitForFunction(() => document.querySelector("#customAlertMessage")?.textContent?.includes("MOCK_VP_409"));
    await page.keyboard.press("Escape");

    mode = "ok_true";
    await page.click('[data-action="submit-pin"]');
    await page.waitForSelector("#viewCatalog.active");
  });

  return passed;
}

async function runAdminTier2(browser) {
  console.log(`\n=== Tier 2 Admin Portal (${BASE_URL}/admin/) ===`);
  let passed = 0;

  const mockMe = {
    authenticated: true,
    email: "super.qa@eiu.edu.vn",
    roles: ["super_user", "admin", "report_viewer"],
    canAccessAdmin: true,
    permissions: {}
  };
  const mockStatus = {
    success: true,
    generatedAt: "2026-12-28T14:00:00Z",
    summary: { overall: "ok", otp: "email", activePsqlTables: 12, activeGsheetTables: 2 },
    components: { otp: { brevoApiKeyPresent: true } },
    tables: [],
    logs: { totalRows: 1, summary: { last24h: {} }, recent: [] },
    emailOtpLogs: []
  };
  const mockRoles = [
    {
      email: "user.a@eiu.edu.vn",
      roles: ["trainee", "client"],
      companyId: "EIU",
      companyName: "Eastern International University",
      clientScope: { traineeTypes: ["Staff"], departments: ["BBS"] },
      assignedBy: "super.qa@eiu.edu.vn",
      assignedAt: "2026-12-28T14:00:00Z"
    }
  ];
  const mockPendingOrgs = [
    {
      pd_id: "pd_test_1",
      name: "Cong ty Tam",
      name_en: "Temp Co",
      status: "pending",
      resolved_status: "Unverified",
      trainee_count: 1,
      trainees: [{ email: "tr1@acme.vn", fullName: "Le Van C", position: "Dev" }],
      submitted_by: "tr1@acme.vn",
      created_at: "2026-12-28T14:00:00Z"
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

  function routeAdminBase(page, overrides = {}) {
    return page.route("**/api/**", async (route) => {
      const url = new URL(route.request().url());
      if (overrides[url.pathname]) {
        const res = await overrides[url.pathname](route, url);
        if (res !== "FALLTHROUGH") return;
      }
      if (url.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(mockMe) });
      if (url.pathname === "/api/log/access") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
      if (url.pathname === "/api/admin/status") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(mockStatus) });
      if (url.pathname === "/api/admin/roles") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: mockRoles }) });
      if (url.pathname === "/api/admin/rbac") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { policy: { pdadmin: { classroom_view_export: true } } } }) });
      if (url.pathname === "/api/admin/oauth-settings") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { google: { clientId: "g-id", isConfigured: true }, microsoft: { clientId: "m-id", isConfigured: true } } }) });
      if (url.pathname === "/api/admin/pending-orgs") {
        if (url.searchParams.get("search_oce")) {
          return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [{ company_id: "OCE-1", company_name_vn: "ACME Vietnam", company_name_en: "ACME Corp", tax_code: "123" }] }) });
        }
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: mockPendingOrgs }) });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: {} }) });
    });
  }

  // A-1: Role Assign New + VI/EN preservation
  await runCase("A-1: POST /api/admin/roles assign (400/409/200) + VI/EN preservation", async (page) => {
    let mode = 400;
    await routeAdminBase(page, {
      "/api/admin/roles": (route) => {
        if (route.request().method() !== "POST") return "FALLTHROUGH";
        const body = JSON.parse(route.request().postData() || "{}");
        assert.equal(body.email, "new.user@eiu.edu.vn");
        if (mode === 400) return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_AR_400" }) });
        if (mode === 409) return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_AR_409" }) });
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
      }
    });

    await page.goto(`${BASE_URL}/admin/`, { waitUntil: "networkidle" });
    await page.click("#tabRoles");
    await page.fill("#roleEmail", "new.user@eiu.edu.vn");
    await page.click('#pdLangToggle [data-lang="en"]');
    await page.click('#pdLangToggle [data-lang="vi"]');
    assert.equal(await page.inputValue("#roleEmail"), "new.user@eiu.edu.vn");

    mode = 400;
    await page.click('[data-action="assign-roles"]');
    await page.waitForFunction(() => document.getElementById("roleAssignMsg")?.textContent?.includes("MOCK_AR_400"));

    mode = 409;
    await page.click('[data-action="assign-roles"]');
    await page.waitForFunction(() => document.getElementById("roleAssignMsg")?.textContent?.includes("MOCK_AR_409"));

    mode = 200;
    await page.click('[data-action="assign-roles"]');
    await page.waitForFunction(() => document.getElementById("roleAssignMsg")?.className?.includes("ok"));
  });

  // A-2: Role Edit Modal
  await runCase("A-2: POST /api/admin/roles edit modal (409 stays open, 200 closes)", async (page) => {
    let mode = 409;
    await routeAdminBase(page, {
      "/api/admin/roles": (route) => {
        if (route.request().method() !== "POST") return "FALLTHROUGH";
        if (mode === 409) return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_ER_409" }) });
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
      }
    });

    await page.goto(`${BASE_URL}/admin/`, { waitUntil: "networkidle" });
    await page.click("#tabRoles");
    await page.waitForSelector('[data-action="edit-user-role"]');
    await page.click('[data-action="edit-user-role"]');
    await page.waitForSelector("#editUserRoleModal.show");

    mode = 409;
    await page.click('[data-action="save-modal-roles"]');
    await page.waitForFunction(() => document.getElementById("modalRoleMsg")?.textContent?.includes("MOCK_ER_409"));
    assert.ok(await page.isVisible("#editUserRoleModal.show"));

    mode = 200;
    await page.click('[data-action="save-modal-roles"]');
    await page.waitForFunction(() => !document.getElementById("editUserRoleModal")?.classList.contains("show"));
  });

  // A-3: Role Revoke 2-click DELETE
  await runCase("A-3: DELETE /api/admin/roles 2-click confirm (400/200)", async (page) => {
    let mode = 400;
    let deleteCount = 0;
    await routeAdminBase(page, {
      "/api/admin/roles": (route) => {
        if (route.request().method() !== "DELETE") return "FALLTHROUGH";
        deleteCount++;
        const body = JSON.parse(route.request().postData() || "{}");
        assert.equal(body.email, "user.a@eiu.edu.vn");
        if (mode === 400) return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_DEL_400" }) });
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
      }
    });

    await page.goto(`${BASE_URL}/admin/`, { waitUntil: "networkidle" });
    await page.click("#tabRoles");
    await page.waitForSelector('[data-action="remove-user-role"]');
    await page.click('[data-action="remove-user-role"]');
    assert.equal(deleteCount, 0);
    await page.click('[data-action="remove-user-role"]');
    await page.waitForFunction(() => document.getElementById("roleAssignMsg")?.textContent?.includes("MOCK_DEL_400"));
    assert.equal(deleteCount, 1);

    mode = 200;
    await page.click('[data-action="remove-user-role"]');
    await page.click('[data-action="remove-user-role"]');
    await page.waitForFunction(() => document.querySelector("#appToastRoot .pd-toast")?.textContent?.includes("Revoked"));
    assert.equal(deleteCount, 2);
  });

  // A-4: RBAC Policy Save
  await runCase("A-4: POST /api/admin/rbac (403/409/200)", async (page) => {
    let mode = 403;
    await routeAdminBase(page, {
      "/api/admin/rbac": (route) => {
        if (route.request().method() !== "POST") return "FALLTHROUGH";
        if (mode === 403) return route.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_RBAC_403" }) });
        if (mode === 409) return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_RBAC_409" }) });
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
      }
    });

    await page.goto(`${BASE_URL}/admin/`, { waitUntil: "networkidle" });
    await page.click("#tabRbac");
    await page.waitForSelector(".rbac-toggle");

    mode = 403;
    await page.click("#rbacSaveBtn");
    await page.waitForFunction(() => document.getElementById("rbacStatusMsg")?.textContent?.includes("MOCK_RBAC_403"));
    mode = 409;
    await page.click("#rbacSaveBtn");
    await page.waitForFunction(() => document.getElementById("rbacStatusMsg")?.textContent?.includes("MOCK_RBAC_409"));
    mode = 200;
    await page.click("#rbacSaveBtn");
    await page.waitForFunction(() => document.getElementById("rbacStatusMsg")?.className?.includes("ok"));
  });

  // A-5: OAuth Settings Save
  await runCase("A-5: POST /api/admin/oauth-settings (400/409/200)", async (page) => {
    let mode = 400;
    await routeAdminBase(page, {
      "/api/admin/oauth-settings": (route) => {
        if (route.request().method() !== "POST") return "FALLTHROUGH";
        if (mode === 400) return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_OA_400" }) });
        if (mode === 409) return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_OA_409" }) });
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
      }
    });

    await page.goto(`${BASE_URL}/admin/`, { waitUntil: "networkidle" });
    await page.click("#tabOauth");
    await page.waitForSelector("#googleClientId");

    mode = 400;
    await page.click('[data-action="save-oauth"]');
    await page.waitForFunction(() => document.getElementById("oauthSaveMsg")?.textContent?.includes("MOCK_OA_400"));
    mode = 409;
    await page.click('[data-action="save-oauth"]');
    await page.waitForFunction(() => document.getElementById("oauthSaveMsg")?.textContent?.includes("MOCK_OA_409"));
    mode = 200;
    await page.click('[data-action="save-oauth"]');
    await page.waitForFunction(() => document.getElementById("oauthSaveMsg")?.className?.includes("ok"));
  });

  // A-6: Pending Org Edit Modal
  await runCase("A-6: POST /api/admin/pending-orgs edit (404/409/200)", async (page) => {
    let mode = 404;
    await routeAdminBase(page, {
      "/api/admin/pending-orgs": (route) => {
        if (route.request().method() !== "POST") return "FALLTHROUGH";
        if (mode === 404) return route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_PO_404" }) });
        if (mode === 409) return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_PO_409" }) });
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
      }
    });

    await page.goto(`${BASE_URL}/admin/`, { waitUntil: "networkidle" });
    await page.click("#tabPendingOrgs");
    await page.waitForSelector('[data-action="edit-pending-org"]');
    await page.click('[data-action="edit-pending-org"]');
    await page.waitForSelector("#editPendingOrgModal.show");

    mode = 404;
    await page.click("#savePendingOrgBtn");
    await page.waitForFunction(() => document.getElementById("editPendingOrgError")?.textContent?.includes("MOCK_PO_404"));
    mode = 409;
    await page.click("#savePendingOrgBtn");
    await page.waitForFunction(() => document.getElementById("editPendingOrgError")?.textContent?.includes("MOCK_PO_409"));
    mode = 200;
    await page.click("#savePendingOrgBtn");
    await page.waitForFunction(() => !document.getElementById("editPendingOrgModal")?.classList.contains("show"));
  });

  // A-7: Batch Reassign Modal + Combobox z-index > modalZ
  await runCase("A-7: POST /api/admin/pending-orgs batch reassign + modal combobox z-index", async (page) => {
    let mode = 409;
    await routeAdminBase(page, {
      "/api/admin/pending-orgs": (route) => {
        if (route.request().method() !== "POST") return "FALLTHROUGH";
        const body = JSON.parse(route.request().postData() || "{}");
        assert.equal(body.action, "batch_reassign");
        assert.equal(body.targetCompanyId, "OCE-1");
        if (mode === 409) return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_BR_409" }) });
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, message: "Merged!" }) });
      }
    });

    await page.goto(`${BASE_URL}/admin/`, { waitUntil: "networkidle" });
    await page.click("#tabPendingOrgs");
    await page.waitForSelector('[data-action="open-batch-reassign"]');
    await page.click('[data-action="open-batch-reassign"]');
    await page.waitForSelector("#batchReassignOrgModal.show");

    await page.fill("#targetCompanySearchInput", "ACME");
    await page.waitForSelector(".pd-combobox-menu:not([hidden]) .pd-combobox-option");
    const zCheck = await page.evaluate(() => {
      const menu = document.querySelector(".pd-combobox-menu:not([hidden])");
      const modal = document.getElementById("batchReassignOrgModal");
      return {
        menuZ: Number(getComputedStyle(menu).zIndex || 0),
        modalZ: Number(getComputedStyle(modal).zIndex || 0)
      };
    });
    assert.ok(zCheck.menuZ > zCheck.modalZ && zCheck.menuZ < 1090, `menuZ=${zCheck.menuZ} must be > modalZ=${zCheck.modalZ} and < 1090`);
    await page.dispatchEvent(".pd-combobox-menu:not([hidden]) .pd-combobox-option", "mousedown");
    await page.waitForFunction(() => document.getElementById("selectedTargetCompanyIdHidden")?.value === "OCE-1");

    mode = 409;
    await page.click("#btnExecuteBatchReassign");
    await page.waitForFunction(() => document.getElementById("batchReassignError")?.textContent?.includes("MOCK_BR_409"));
    mode = 200;
    await page.click("#btnExecuteBatchReassign");
    await page.waitForFunction(() => !document.getElementById("batchReassignOrgModal")?.classList.contains("show"));
  });

  // A-8: Change PIN
  await runCase("A-8: POST /api/auth/set-pin (400/409/200)", async (page) => {
    let mode = 400;
    await routeAdminBase(page, {
      "/api/auth/set-pin": (route) => {
        if (mode === 400) return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_AP_400" }) });
        if (mode === 409) return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_AP_409" }) });
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
      }
    });

    await page.goto(`${BASE_URL}/admin/`, { waitUntil: "networkidle" });
    await page.click("#profileBtn");
    await page.fill("#changePinInput", "5678");
    await page.fill("#confirmChangePinInput", "5678");

    mode = 400;
    await page.click('[data-action="update-admin-pin"]');
    await page.waitForFunction(() => document.getElementById("changePinMsg")?.textContent?.includes("MOCK_AP_400"));
    mode = 409;
    await page.click('[data-action="update-admin-pin"]');
    await page.waitForFunction(() => document.getElementById("changePinMsg")?.textContent?.includes("MOCK_AP_409"));
    mode = 200;
    await page.click('[data-action="update-admin-pin"]');
    await page.waitForFunction(() => document.getElementById("changePinMsg")?.className?.includes("ok"));
  });

  // A-9: Local Admin OTP (?local_login=1)
  await runCase("A-9: ?local_login=1 send-otp & verify-otp (400/409/200)", async (page) => {
    let sendMode = 400;
    let verifyMode = 409;
    await page.route("**/api/**", async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/api/auth/me") return route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ authenticated: false }) });
      if (url.pathname === "/api/auth/access-type") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { exists: true, hasPin: false } }) });
      if (url.pathname === "/api/admin/auth/send-otp") {
        if (sendMode === 400) return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_AO_400" }) });
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
      }
      if (url.pathname === "/api/admin/auth/verify-otp") {
        if (verifyMode === 409) return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_AV_409" }) });
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { token: "mock-adm", email: mockMe.email, role: "admin", hasPin: true, expiresAt: "2027-01-01T00:00:00Z" } }) });
      }
      if (url.pathname === "/api/admin/status") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(mockStatus) });
      if (url.pathname === "/api/admin/roles") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: mockRoles }) });
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: {} }) });
    });

    await page.goto(`${BASE_URL}/admin/?local_login=1`, { waitUntil: "networkidle" });
    await page.fill("#adminEmail", mockMe.email);

    sendMode = 400;
    await page.click('[data-action="send-admin-otp"]');
    await page.waitForFunction(() => document.getElementById("loginMessage")?.textContent?.includes("MOCK_AO_400"));

    sendMode = 200;
    await page.click('[data-action="send-admin-otp"]');
    await page.waitForSelector("#adminStepOtp:not(.hidden)");

    await page.fill("#adminOtp", "123456");
    verifyMode = 409;
    await page.click('[data-action="verify-admin-otp"]');
    await page.waitForFunction(() => document.getElementById("loginMessage")?.textContent?.includes("MOCK_AV_409"));

    verifyMode = 200;
    await page.click('[data-action="verify-admin-otp"]');
    await page.waitForSelector("#adminApp:not(.hidden)");
  });

  return passed;
}

async function main() {
  const browser = await launchBrowser();
  try {
    const homePassed = await runHomeTier2(browser);
    const clientPassed = await runClientTier2(browser);
    const traineePassed = await runTraineeTier2(browser);
    const adminPassed = await runAdminTier2(browser);
    console.log(`\nTier 2 Result: ${homePassed + clientPassed + traineePassed + adminPassed} passed, 0 failed (0 real DB writes).`);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error("❌ Tier 2 runner failed:", err);
  process.exit(1);
});
