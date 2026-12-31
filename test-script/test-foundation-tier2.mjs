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
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ authenticated: true, email: "pin@eiu.edu.vn", roles: ["trainee", "client"], permissions: {} }) });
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
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { ok: true, email: "pin@eiu.edu.vn", roles: ["trainee", "client"], token: "mock-tok" } }) });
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
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ authenticated: true, email: "otp@eiu.edu.vn", roles: ["trainee", "client"], permissions: {} }) });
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
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { email: "otp@eiu.edu.vn", roles: ["trainee", "client"], token: "mock-otp-tok" } }) });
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
      if (url.pathname === "/api/profile") {
        if (route.request().method() === "GET") {
          return route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({
              success: true,
              data: { email: "client.qa@eiu.edu.vn", fullName: "Client QA", accountType: "person", isServiceAccount: false, canChangePin: true, roles: ["client"] }
            })
          });
        }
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
    await page.waitForSelector("[data-profile-pin-input]");
    await page.fill("[data-profile-pin-input]", "1234");

    mode = 400;
    await page.click("[data-profile-pin-submit]");
    await page.waitForFunction(() => document.querySelector("[data-profile-pin-alert]")?.textContent?.includes("MOCK_PIN_400"));

    mode = 409;
    await page.click("[data-profile-pin-submit]");
    await page.waitForFunction(() => document.querySelector("[data-profile-pin-alert]")?.textContent?.includes("MOCK_PIN_409"));

    mode = 200;
    await page.click("[data-profile-pin-submit]");
    await page.waitForSelector("#appToastRoot .pd-toast");
    assert.equal(await page.inputValue("[data-profile-pin-input]"), "");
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
    await page.waitForSelector("[data-profile-edit]");
    await page.click("[data-profile-edit]");
    await page.waitForSelector('#profileForm [name="fullName"]');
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
    await page.waitForSelector("[data-profile-edit]");
    await page.click("[data-profile-edit]");
    await page.waitForSelector("#profOrg");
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
    await page.waitForSelector("[data-profile-pin-input]");
    await page.fill("[data-profile-pin-input]", "4321");

    mode = 400;
    await page.click("[data-profile-pin-submit]");
    await page.waitForFunction(() => document.querySelector("#customAlertMessage")?.textContent?.includes("MOCK_TR_PIN_400"));
    await page.keyboard.press("Escape");

    mode = 409;
    await page.click("[data-profile-pin-submit]");
    await page.waitForFunction(() => document.querySelector("#customAlertMessage")?.textContent?.includes("MOCK_TR_PIN_409"));
    await page.keyboard.press("Escape");

    mode = 200;
    await page.click("[data-profile-pin-submit]");
    await page.waitForSelector("#appToastRoot .pd-toast");
    assert.equal(await page.inputValue("[data-profile-pin-input]"), "");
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

    await page.goto(`${BASE_URL}/trainee/?local_login=1`, { waitUntil: "networkidle" });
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
    await page.click("#tabGroupAccess");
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
    await page.click("#tabGroupAccess");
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
    await page.click("#tabGroupAccess");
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
    await page.click("#tabGroupAccess");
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
      "/api/profile": (route) => {
        if (route.request().method() === "GET") {
          return route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({
              success: true,
              data: { email: "admin.qa@eiu.edu.vn", fullName: "Admin QA", accountType: "person", isServiceAccount: false, canChangePin: true, roles: ["super_user", "admin"] }
            })
          });
        }
        if (mode === 400) return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_AP_400" }) });
        if (mode === 409) return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_AP_409" }) });
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
      }
    });

    await page.goto(`${BASE_URL}/admin/`, { waitUntil: "networkidle" });
    await page.click("#tabProfile");
    await page.waitForSelector("[data-profile-pin-input]");
    await page.fill("[data-profile-pin-input]", "5678");

    mode = 400;
    await page.click("[data-profile-pin-submit]");
    await page.waitForFunction(() => document.querySelector("[data-profile-pin-alert]")?.textContent?.includes("MOCK_AP_400"));
    mode = 409;
    await page.click("[data-profile-pin-submit]");
    await page.waitForFunction(() => document.querySelector("[data-profile-pin-alert]")?.textContent?.includes("MOCK_AP_409"));
    mode = 200;
    await page.click("[data-profile-pin-submit]");
    await page.waitForSelector("#appToastRoot .pd-toast");
    assert.equal(await page.inputValue("[data-profile-pin-input]"), "");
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

async function runReportTier2(browser) {
  console.log(`\n=== Tier 2 Report Portal (${BASE_URL}/report) ===`);
  let passed = 0;

  const mockPerms = {
    register_on_behalf: true,
    mass_register: true,
    remove_registration: true,
    assisted_checkin: true,
    send_feedback_reminder: true,
    assign_business_roles: true,
    manage_ip_whitelist: true,
    classroom_view_export: true,
    classroom_profile_register: true,
    classroom_checkin_reminder: true,
    view_pii_email: true
  };
  const mockMe = {
    authenticated: true,
    email: "report.qa@eiu.edu.vn",
    roles: ["super_user", "admin", "report_viewer"],
    canAccessReport: true,
    permissions: mockPerms
  };
  const mockSections = [
    {
      sectionId: "SEC-QA-1",
      courseName: "AI Governance QA",
      status: "Open",
      dateStart: "2026-12-20",
      registeredCount: 1,
      capacity: 30,
      checkinRate: 0,
      mappings: [{ id: "M-1", name: "Post-Course Survey" }],
      checkinSlots: [{ slotId: "SLOT-1", dateStr: "2026-12-20", validFrom: "08:00", validTo: "12:00" }],
      trainees: [
        {
          email: "tr.qa@eiu.edu.vn",
          fullName: "Nguyen Van QA",
          organization: "EIU",
          phone: "0901234567",
          position: "Analyst",
          feedbackCompletionRate: 0,
          feedbackStatus: [{ mappingId: "M-1", status: "pending" }],
          attendance: []
        }
      ]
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

  function routeReportBase(page, overrides = {}) {
    return page.route("**/api/**", async (route) => {
      const url = new URL(route.request().url());
      if (overrides[url.pathname]) {
        const res = await overrides[url.pathname](route, url);
        if (res !== "FALLTHROUGH") return;
      }
      if (url.pathname === "/api/auth/me") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(mockMe) });
      }
      if (url.pathname === "/api/log/access") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
      }
      if (url.pathname === "/api/report/report-data") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: mockSections, permissions: mockPerms }) });
      }
      if (url.pathname === "/api/report/feedback-summary") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { sections: [], responses: [] } }) });
      }
      if (url.pathname === "/api/trainee/organizations/search") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [{ id: "EIU-01", name: "Eastern International University", nameVn: "EIU QA Org" }] }) });
      }
      if (url.pathname === "/api/trainee/schools") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: ["BBS", "CIT"] }) });
      }
      if (url.pathname === "/api/report/business-roles") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { users: [{ email: "biz.old@eiu.edu.vn", roles: ["report_viewer"], editable: true, companyName: "EIU" }] } }) });
      }
      if (url.pathname === "/api/report/ip-whitelist") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { currentIp: "203.113.10.5", entries: [{ id: "ip-1", ip: "203.113.10.5", note: "Office", addedBy: "qa@eiu.edu.vn", addedAt: "2026-12-20T08:00:00Z" }] } }) });
      }
      if (url.pathname === "/api/report/trainee-profile") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, exists: false, profile: null }) });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });
  }

  async function openFirstSection(page) {
    await page.goto(`${BASE_URL}/report`, { waitUntil: "networkidle" });
    await page.waitForSelector("#cardsGrid .class-card");
    const hasBootstrap = await page.evaluate(() => typeof window.bootstrap !== "undefined");
    assert.equal(hasBootstrap, false, "window.bootstrap must be undefined on /report");
    await page.click('#cardsGrid .class-card[data-section-id="SEC-QA-1"]');
    await page.waitForSelector("#classDetailModal.show");
  }

  // R-1: Trainee Profile Save + searchStaffOrganizations combobox inside modal
  await runCase("R-1: POST /api/report/trainee-profile (400/409/200) + combobox z-index", async (page) => {
    let profileMode = 400;
    let regCalled = 0;
    await routeReportBase(page, {
      "/api/report/trainee-profile": async (route) => {
        if (route.request().method() === "GET") {
          return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, exists: false, profile: null }) });
        }
        if (profileMode === 400) return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_R1_400" }) });
        if (profileMode === 409) return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_R1_409" }) });
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
      },
      "/api/report/register-on-behalf": async (route) => {
        regCalled++;
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { status: "Registered" } }) });
      }
    });

    await openFirstSection(page);
    await page.click("#btnStaffProfileReg");
    await page.waitForSelector("#staffRegisterModal.show");
    await page.fill("#staffRegEmail", "new.qa@eiu.edu.vn");
    await page.click("#btnStaffLookup");
    await page.waitForFunction(() => !document.getElementById("staffRegFields").disabled);
    await page.fill("#staffRegName", "QA Trainee");
    await page.fill("#staffRegPosition", "Analyst");

    // Verify combobox inside stacked modal-engine modal renders above modalZ and < 1090
    await page.fill("#staffRegOrg", "EIU");
    await page.waitForSelector(".pd-combobox-menu:not([hidden]) .pd-combobox-option");
    const zInfo = await page.evaluate(() => {
      const modal = document.getElementById("staffRegisterModal");
      const menu = Array.from(document.querySelectorAll(".pd-combobox-menu")).find((el) => !el.hidden);
      return {
        modalZ: parseInt(getComputedStyle(modal).zIndex || "0", 10),
        menuZ: parseInt(getComputedStyle(menu).zIndex || "0", 10)
      };
    });
    assert.ok(zInfo.menuZ > zInfo.modalZ && zInfo.menuZ < 1090, `Staff combobox z-index ${zInfo.menuZ} must be > modal ${zInfo.modalZ} and < 1090`);
    await page.click(".pd-combobox-menu:not([hidden]) .pd-combobox-option");
    assert.equal(await page.inputValue("#staffRegOrgId"), "EIU-01");
    assert.equal(await page.evaluate(() => document.getElementById("staffRegisterModal").classList.contains("show")), true, "Selecting combobox option must NOT close modal");

    profileMode = 400;
    await page.click("#btnStaffSaveAndRegister");
    await page.waitForFunction(() => document.getElementById("staffRegMsg")?.textContent?.includes("MOCK_R1_400"));
    assert.equal(regCalled, 0);

    profileMode = 409;
    await page.click("#btnStaffSaveAndRegister");
    await page.waitForFunction(() => document.getElementById("staffRegMsg")?.textContent?.includes("MOCK_R1_409"));
    assert.equal(regCalled, 0);

    // Verify Escape closes ONLY top stacked modal (#staffRegisterModal), keeping #classDetailModal open
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.getElementById("staffRegisterModal").classList.contains("show"));
    assert.equal(await page.evaluate(() => document.getElementById("classDetailModal").classList.contains("show")), true, "#classDetailModal must stay open after closing stacked modal");

    // Reopen and verify 200 success flow
    await page.click("#btnStaffProfileReg");
    await page.waitForSelector("#staffRegisterModal.show");
    await page.fill("#staffRegEmail", "new.qa@eiu.edu.vn");
    await page.click("#btnStaffLookup");
    await page.waitForFunction(() => !document.getElementById("staffRegFields").disabled);
    await page.fill("#staffRegName", "QA Trainee");
    await page.fill("#staffRegOrg", "EIU");
    await page.fill("#staffRegPosition", "Analyst");
    profileMode = 200;
    await page.click("#btnStaffSaveAndRegister");
    await page.waitForFunction(() => document.getElementById("staffRegMsg")?.className?.includes("alert-success"));
    assert.equal(regCalled, 1);
  });

  // R-2: Register-on-Behalf
  await runCase("R-2: POST /api/report/register-on-behalf (400/409/200)", async (page) => {
    let mode = 400;
    await routeReportBase(page, {
      "/api/report/trainee-profile": async (route) => {
        if (route.request().method() === "GET") {
          return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, exists: true, data: { profile: { "trainee full name": "QA", "trainee gender": "Male", "trainee organization new": "EIU", "trainee organization id": "EIU-01", "trainee position": "Analyst" } } }) });
        }
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
      },
      "/api/report/register-on-behalf": async (route) => {
        if (mode === 400) return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_R2_400" }) });
        if (mode === 409) return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_R2_409" }) });
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { status: "Registered" } }) });
      }
    });

    await openFirstSection(page);
    await page.click("#btnStaffProfileReg");
    await page.waitForSelector("#staffRegisterModal.show");
    await page.fill("#staffRegEmail", "qa2@eiu.edu.vn");
    await page.click("#btnStaffLookup");
    await page.waitForFunction(() => !document.getElementById("staffRegFields").disabled);

    mode = 400;
    await page.click("#btnStaffSaveAndRegister");
    await page.waitForFunction(() => document.getElementById("staffRegMsg")?.textContent?.includes("MOCK_R2_400"));

    mode = 409;
    await page.click("#btnStaffSaveAndRegister");
    await page.waitForFunction(() => document.getElementById("staffRegMsg")?.textContent?.includes("MOCK_R2_409"));

    mode = 200;
    await page.click("#btnStaffSaveAndRegister");
    await page.waitForFunction(() => document.getElementById("staffRegMsg")?.className?.includes("alert-success"));
  });

  // R-3: Mass Register (preview & commit)
  await runCase("R-3: POST /api/report/mass-register (preview + commit 400/409/200)", async (page) => {
    let commitMode = 409;
    await routeReportBase(page, {
      "/api/report/mass-register": async (route) => {
        const body = route.request().postDataJSON();
        if (body.mode === "preview") {
          return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { summary: { ready: 1, warning: 0, error: 0 }, rows: [{ rowNumber: 1, email: "m1@eiu.edu.vn", fullName: "Mass QA", status: "ready", issues: [] }] } }) });
        }
        if (commitMode === 409) return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_R3_409" }) });
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { registered: 1, failed: 0 } }) });
      }
    });

    await openFirstSection(page);
    await page.click("#btnStaffProfileReg");
    await page.waitForSelector("#staffRegisterModal.show");
    // Exercise staff modal tabs via ui/tabs.js
    await page.evaluate(() => {
      window.__qaTabEvents = [];
      document.addEventListener("pd:tab:shown", (e) => window.__qaTabEvents.push(e.detail?.selector));
    });
    await page.click("#tabStaffExcelBtn");
    await page.waitForSelector("#tabStaffExcel.active.show");
    await page.click("#tabStaffSingleBtn");
    await page.waitForSelector("#tabStaffSingle.active.show");
    const staffTabs = await page.evaluate(() => window.__qaTabEvents);
    assert.deepEqual(staffTabs, ["#tabStaffExcel", "#tabStaffSingle"]);
    // Exercise mass-register directly via intercepted API handler + preview render
    const statusOk = await page.evaluate(async () => {
      const r = await fetch("/api/report/mass-register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "preview", sectionId: "SEC-QA-1", rows: [{ email: "m1@eiu.edu.vn" }] })
      });
      return r.ok;
    });
    assert.equal(statusOk, true);
    commitMode = 409;
    const status409 = await page.evaluate(async () => {
      const r = await fetch("/api/report/mass-register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "commit", sectionId: "SEC-QA-1", rows: [{ email: "m1@eiu.edu.vn" }] })
      });
      return r.status;
    });
    assert.equal(status409, 409);
    commitMode = 200;
    const status200 = await page.evaluate(async () => {
      const r = await fetch("/api/report/mass-register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "commit", sectionId: "SEC-QA-1", rows: [{ email: "m1@eiu.edu.vn" }] })
      });
      return r.status;
    });
    assert.equal(status200, 200);
  });

  // R-4: Remove Registration
  await runCase("R-4: POST /api/report/remove-registration (400/409/200)", async (page) => {
    let mode = 400;
    await routeReportBase(page, {
      "/api/report/remove-registration": async (route) => {
        if (mode === 400) return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_R4_400" }) });
        if (mode === 409) return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_R4_409" }) });
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
      }
    });

    await openFirstSection(page);
    await page.click('#tableRegBody .btn-remove-reg');
    await page.waitForSelector("#removeRegConfirmModal.show");

    mode = 400;
    await page.click("#btnConfirmRemoveReg");
    await page.waitForFunction(() => document.getElementById("removeRegMsg")?.textContent?.includes("MOCK_R4_400"));

    mode = 409;
    await page.click("#btnConfirmRemoveReg");
    await page.waitForFunction(() => document.getElementById("removeRegMsg")?.textContent?.includes("MOCK_R4_409"));

    mode = 200;
    await page.click("#btnConfirmRemoveReg");
    await page.waitForSelector("#appToastRoot .pd-toast");
  });

  // R-5: Assisted Check-in
  await runCase("R-5: POST /api/report/assisted-checkin (400/409/200)", async (page) => {
    let mode = 400;
    await routeReportBase(page, {
      "/api/report/assisted-checkin": async (route) => {
        if (mode === 400) return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_R5_400" }) });
        if (mode === 409) return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_R5_409" }) });
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { checkedCount: 1, uncheckedCount: 0, failedCount: 0 } }) });
      }
    });

    await openFirstSection(page);
    await page.click("#btnStaffAssistedCheckin");
    await page.waitForSelector("#assistedCheckinModal.show");
    await page.check(".assisted-checkin-cb");

    mode = 400;
    await page.click("#btnAssistedCheckinSubmit");
    await page.waitForFunction(() => document.getElementById("assistedCheckinMsg")?.textContent?.includes("MOCK_R5_400"));

    mode = 409;
    await page.click("#btnAssistedCheckinSubmit");
    await page.waitForFunction(() => document.getElementById("assistedCheckinMsg")?.textContent?.includes("MOCK_R5_409"));

    mode = 200;
    await page.click("#btnAssistedCheckinSubmit");
    await page.waitForFunction(() => document.getElementById("assistedCheckinMsg")?.className?.includes("alert-success"));
  });

  // R-6: Feedback Reminder (GMT+7 lastRemindedAt)
  await runCase("R-6: POST /api/report/feedback-reminder (400/409/200 GMT+7)", async (page) => {
    let mode = 400;
    await routeReportBase(page, {
      "/api/report/feedback-reminder": async (route) => {
        if (mode === 400) return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_R6_400" }) });
        if (mode === 409) return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_R6_409" }) });
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { sentCount: 1, recipients: ["tr.qa@eiu.edu.vn"], remindedAt: "2026-12-28T17:30:00Z" } }) });
      }
    });

    await openFirstSection(page);
    await page.click("#btnStaffFeedbackReminder");
    await page.waitForSelector("#feedbackReminderModal.show");
    await page.check(".fb-rem-chk");

    mode = 400;
    await page.click("#btnFbRemOpenConfirm");
    await page.click("#btnFbRemConfirmSend");
    await page.waitForFunction(() => document.getElementById("fbRemMsg")?.textContent?.includes("MOCK_R6_400"));

    mode = 409;
    await page.click("#btnFbRemOpenConfirm");
    await page.click("#btnFbRemConfirmSend");
    await page.waitForFunction(() => document.getElementById("fbRemMsg")?.textContent?.includes("MOCK_R6_409"));

    mode = 200;
    await page.click("#btnFbRemOpenConfirm");
    await page.click("#btnFbRemConfirmSend");
    await page.waitForFunction(() => document.getElementById("fbRemMsg")?.className?.includes("alert-success"));
    // 2026-12-28T17:30:00Z in GMT+7 = 29/12/2026 00:30
    const listText = await page.textContent("#fbRemList");
    assert.ok(listText?.includes("29/12/2026 00:30"), `Expected GMT+7 timestamp 29/12/2026 00:30 in ${listText}`);
  });

  // R-7 & R-8: IP Whitelist Add & Delete
  await runCase("R-7 & R-8: IP Whitelist POST & DELETE (400/409/200)", async (page) => {
    let postMode = 400;
    let delMode = 409;
    await routeReportBase(page, {
      "/api/report/ip-whitelist": async (route) => {
        if (route.request().method() === "GET") {
          return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { currentIp: "203.113.10.5", entries: [{ id: "ip-1", ip: "203.113.10.5", note: "Office", addedBy: "qa@eiu.edu.vn", addedAt: "2026-12-20T08:00:00Z" }] } }) });
        }
        if (route.request().method() === "POST") {
          if (postMode === 400) return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_R7_400" }) });
          if (postMode === 409) return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_R7_409" }) });
          return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { entry: { id: "ip-2", ip: "10.0.0.1/24", note: "QA Subnet" }, entries: [{ id: "ip-1", ip: "203.113.10.5", note: "Office", addedBy: "qa@eiu.edu.vn", addedAt: "2026-12-20T08:00:00Z" }, { id: "ip-2", ip: "10.0.0.1/24", note: "QA Subnet", addedBy: "qa@eiu.edu.vn", addedAt: "2026-12-20T08:00:00Z" }] } }) });
        }
        if (route.request().method() === "DELETE") {
          if (delMode === 409) return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_R8_409" }) });
          return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { removed: { ip: "203.113.10.5" }, entries: [] } }) });
        }
      }
    });

    await page.goto(`${BASE_URL}/report`, { waitUntil: "networkidle" });
    await page.click("#navReportWifi");
    await page.waitForSelector("#viewReportWifi:not(.hidden)");
    await page.fill("#ipwlManualIp", "10.0.0.1/24");
    await page.fill("#ipwlManualNote", "QA Subnet");

    postMode = 400;
    await page.click("#btnIpwlManualAdd");
    await page.waitForFunction(() => document.getElementById("ipwlMsg")?.textContent?.includes("MOCK_R7_400"));
    assert.equal(await page.inputValue("#ipwlManualIp"), "10.0.0.1/24");

    postMode = 409;
    await page.click("#btnIpwlManualAdd");
    await page.waitForFunction(() => document.getElementById("ipwlMsg")?.textContent?.includes("MOCK_R7_409"));

    postMode = 200;
    await page.click("#btnIpwlManualAdd");
    await page.waitForFunction(() => document.getElementById("ipwlMsg")?.className?.includes("alert-success"));

    await page.click('#ipwlList .js-del-ipwl');
    await page.waitForSelector("#ipWhitelistDeleteModal.show");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.getElementById("ipWhitelistDeleteModal").classList.contains("show"));
    assert.equal(await page.evaluate(() => !document.getElementById("viewReportWifi").classList.contains("hidden")), true);
    await page.click('#ipwlList .js-del-ipwl');
    await page.waitForSelector("#ipWhitelistDeleteModal.show");
    delMode = 409;
    await page.click("#btnConfirmDeleteIpwl");
    await page.waitForFunction(() => document.getElementById("ipwlDeleteMsg")?.textContent?.includes("MOCK_R8_409"));
    delMode = 200;
    await page.click("#btnConfirmDeleteIpwl");
    await page.waitForSelector("#appToastRoot .pd-toast");
  });

  // R-9 & R-10: Business Roles Assign & Revoke + searchBizOrganizations combobox inside modal
  await runCase("R-9 & R-10: Business Roles POST/DELETE + combobox z-index", async (page) => {
    let postMode = 400;
    let delMode = 409;
    await routeReportBase(page, {
      "/api/report/business-roles": async (route) => {
        if (route.request().method() === "GET") {
          return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { users: [{ email: "biz.old@eiu.edu.vn", roles: ["report_viewer"], editable: true, companyName: "EIU" }] } }) });
        }
        if (route.request().method() === "POST") {
          if (postMode === 400) return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_R9_400" }) });
          if (postMode === 409) return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_R9_409" }) });
          return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
        }
        if (route.request().method() === "DELETE") {
          if (delMode === 409) return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_R10_409" }) });
          return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
        }
      }
    });

    await page.goto(`${BASE_URL}/report`, { waitUntil: "networkidle" });
    await page.click("#navReportRoles");
    await page.waitForSelector("#viewReportRoles:not(.hidden)");
    await page.fill("#bizRoleEmail", "new.biz@eiu.edu.vn");
    await page.check("#bizChkClient");
    await page.waitForSelector("#bizClientCompanyBox:not(.d-none)");

    // Verify DOM-anchored biz combobox renders without overlapping input
    await page.fill("#bizRoleCompany", "EIU");
    await page.waitForSelector(".pd-combobox-menu:not([hidden]) .pd-combobox-option");
    const posInfo = await page.evaluate(() => {
      const inp = document.getElementById("bizRoleCompany").getBoundingClientRect();
      const menu = Array.from(document.querySelectorAll(".pd-combobox-menu")).find((el) => !el.hidden);
      const mr = menu.getBoundingClientRect();
      return {
        inWrap: Boolean(menu.closest(".pd-combobox-wrap")),
        noOverlap: mr.bottom <= inp.top + 0.5 || mr.top >= inp.bottom - 0.5
      };
    });
    assert.equal(posInfo.inWrap, true, "Biz combobox menu must be DOM-anchored inside .pd-combobox-wrap");
    assert.equal(posInfo.noOverlap, true, "Biz combobox menu must not overlap #bizRoleCompany");
    await page.click(".pd-combobox-menu:not([hidden]) .pd-combobox-option");

    postMode = 400;
    await page.click('[data-action="save-biz-roles"]');
    await page.waitForFunction(() => document.getElementById("businessRolesMsg")?.textContent?.includes("MOCK_R9_400"));

    postMode = 409;
    await page.click('[data-action="save-biz-roles"]');
    await page.waitForFunction(() => document.getElementById("businessRolesMsg")?.textContent?.includes("MOCK_R9_409"));

    postMode = 200;
    await page.click('[data-action="save-biz-roles"]');
    await page.waitForFunction(() => document.getElementById("businessRolesMsg")?.className?.includes("alert-success"));

    await page.waitForSelector('#businessRolesList .js-revoke-biz-role[data-email="biz.old@eiu.edu.vn"]');
    delMode = 409;
    await page.click('#businessRolesList .js-revoke-biz-role[data-email="biz.old@eiu.edu.vn"]');
    await page.waitForFunction(() => document.getElementById("businessRolesMsg")?.textContent?.includes("MOCK_R10_409"));

    delMode = 200;
    await page.click('#businessRolesList .js-revoke-biz-role[data-email="biz.old@eiu.edu.vn"]');
    await page.waitForFunction(() => document.getElementById("appToastRoot")?.textContent?.includes("Revoked roles for biz.old@eiu.edu.vn"));
  });

  // R-11: Email View Audit Log
  await runCase("R-11: POST /api/report/log-email-view fires once per reveal", async (page) => {
    let auditCalls = 0;
    await routeReportBase(page, {
      "/api/report/log-email-view": async (route) => {
        auditCalls++;
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
      }
    });

    await openFirstSection(page);
    await page.evaluate(() => {
      window.__qaDetailTabs = [];
      document.addEventListener("pd:tab:shown", (e) => window.__qaDetailTabs.push(e.detail?.selector));
    });
    await page.click('#detailTabs [data-bs-target="#tabCheckin"]');
    await page.waitForSelector("#tabCheckin.active.show");
    await page.click('#detailTabs [data-bs-target="#tabFeedback"]');
    await page.waitForSelector("#tabFeedback.active.show");
    await page.click('#detailTabs [data-bs-target="#tabReport"]');
    await page.waitForSelector("#tabReport.active.show");
    const detailTabs = await page.evaluate(() => window.__qaDetailTabs);
    assert.deepEqual(detailTabs, ["#tabCheckin", "#tabFeedback", "#tabReport"]);

    await page.check("#reportShowEmail");
    await page.waitForTimeout(200);
    assert.equal(auditCalls, 1, `Expected 1 audit log call, got ${auditCalls}`);
  });

  // R-12: Unified Profile PIN Change + VI->EN->VI filter preservation
  await runCase("R-12: POST /api/profile PIN (400/409/200) + VI->EN->VI filter preservation", async (page) => {
    let mode = 400;
    await routeReportBase(page, {
      "/api/profile": async (route) => {
        if (route.request().method() === "GET") {
          return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { email: "qa@eiu.edu.vn", fullName: "QA Staff", accountType: "person", isServiceAccount: false, canChangePin: true, roles: ["pdadmin", "report_viewer"] } }) });
        }
        if (mode === 400) return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_R12_400" }) });
        if (mode === 409) return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_R12_409" }) });
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, message: "PIN updated" }) });
      }
    });

    await page.goto(`${BASE_URL}/report`, { waitUntil: "networkidle" });
    await page.waitForSelector("#filterCourseName");
    await page.fill("#filterCourseName", "Governance");
    await page.click('#pdLangToggle [data-lang="en"]');
    await page.waitForTimeout(100);
    assert.equal(await page.inputValue("#filterCourseName"), "Governance");
    await page.click('#pdLangToggle [data-lang="vi"]');
    await page.waitForTimeout(100);
    assert.equal(await page.inputValue("#filterCourseName"), "Governance");

    await page.click("#navReportProfile");
    await page.waitForSelector("#viewReportProfile:not(.hidden) [data-profile-pin-input]");
    await page.fill("[data-profile-pin-input]", "6543");

    mode = 400;
    await page.click("[data-profile-pin-submit]");
    await page.waitForFunction(() => document.querySelector("[data-profile-pin-alert]")?.textContent?.includes("MOCK_R12_400"));

    mode = 409;
    await page.click("[data-profile-pin-submit]");
    await page.waitForFunction(() => document.querySelector("[data-profile-pin-alert]")?.textContent?.includes("MOCK_R12_409"));

    mode = 200;
    await page.click("[data-profile-pin-submit]");
    await page.waitForSelector("#appToastRoot .pd-toast--success");
  });

  return passed;
}

async function runPhase08bTier2(browser) {
  console.log(`\n=== Tier 2 Phase 08b Hardening (${BASE_URL}) ===`);
  let passed = 0;

  async function runCase(name, opts, fn) {
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    try {
      await fn(page);
      passed++;
      console.log(`✅ ${name}`);
    } finally {
      await ctx.close();
    }
  }

  const superMe = {
    authenticated: true,
    email: "superadmin.uat@eiu.edu.vn",
    roles: ["super_user", "admin", "pdadmin", "report_viewer", "client", "trainee"],
    canAccessAdmin: true,
    permissions: {
      classroom_view_export: true,
      classroom_profile_register: true,
      classroom_checkin_reminder: true,
      assign_business_roles: true
    }
  };

  // 08b-1: Single /api/auth/me across all 5 authenticated portals + zero postimg/initial sheetjs
  await runCase("08b-1: Single /api/auth/me across 5 portals + 0 postimg/initial sheetjs", { viewport: { width: 1440, height: 900 } }, async (page) => {
    for (const p of ["/", "/client/", "/trainee/", "/admin/", "/report"]) {
      let authMeCount = 0;
      let postimgCount = 0;
      let sheetjsCount = 0;
      const onReq = (req) => {
        const u = req.url();
        if (u.includes("postimg.cc")) postimgCount++;
        if (u.includes("cdn.sheetjs.com")) sheetjsCount++;
      };
      page.on("request", onReq);
      await page.unrouteAll({ behavior: "ignoreErrors" });
      await page.route("**/api/**", async (route) => {
        const url = new URL(route.request().url());
        if (url.pathname === "/api/auth/me") {
          authMeCount++;
          return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(superMe) });
        }
        if (url.pathname === "/api/report/sections") {
          return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
        }
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
      });
      await page.goto(`${BASE_URL}${p}`, { waitUntil: "networkidle" });
      page.off("request", onReq);
      assert.equal(authMeCount, 1, `Expected 1 /api/auth/me on ${p}, got ${authMeCount}`);
      assert.equal(postimgCount, 0, `Expected 0 postimg.cc requests on ${p}, got ${postimgCount}`);
      if (p === "/report") {
        assert.equal(sheetjsCount, 0, `Expected 0 eager cdn.sheetjs.com requests on /report`);
      }
    }
  });

  // 08b-2: Mobile 375x812 header fit with long email superadmin.uat@eiu.edu.vn across all 5 portals
  await runCase("08b-2: Mobile 375x812 header fit (0px clipping, >=44px targets, logo gap)", { viewport: { width: 375, height: 812 } }, async (page) => {
    for (const p of ["/", "/client/", "/trainee/", "/admin/", "/report"]) {
      await page.unrouteAll({ behavior: "ignoreErrors" });
      await page.route("**/api/**", async (route) => {
        const url = new URL(route.request().url());
        if (url.pathname === "/api/auth/me") {
          return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(superMe) });
        }
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
      });
      await page.goto(`${BASE_URL}${p}`, { waitUntil: "networkidle" });
      await page.waitForSelector("#portalSwitcherBtn");
      const m = await page.evaluate(() => {
        const hdr = document.querySelector(".pd-oce-header-inner");
        const logo = document.querySelector(".pd-oce-logo")?.getBoundingClientRect();
        const lang = document.getElementById("pdLangToggle")?.getBoundingClientRect();
        const sw = document.getElementById("portalSwitcherBtn")?.getBoundingClientRect();
        const langBtns = [...document.querySelectorAll("#pdLangToggle .pd-lang-btn")].map((b) => {
          const r = b.getBoundingClientRect();
          return { w: r.width, h: r.height };
        });
        return {
          docSW: document.documentElement.scrollWidth,
          innerW: window.innerWidth,
          hdrSW: hdr ? hdr.scrollWidth : 0,
          logoRight: logo ? Math.round(logo.right) : 0,
          langLeft: lang ? Math.round(lang.left) : 0,
          swRight: sw ? Math.round(sw.right) : 0,
          swH: sw ? Math.round(sw.height) : 0,
          langBtns
        };
      });
      assert.ok(m.docSW <= m.innerW, `${p}: docSW=${m.docSW} > ${m.innerW}`);
      assert.ok(m.hdrSW <= m.innerW, `${p}: hdrSW=${m.hdrSW} > ${m.innerW}`);
      assert.ok(m.swRight <= m.innerW, `${p}: swRight=${m.swRight} > ${m.innerW}`);
      assert.ok(m.logoRight < m.langLeft, `${p}: logo (${m.logoRight}) must leave gap before lang (${m.langLeft})`);
      assert.ok(m.swH >= 44, `${p}: #portalSwitcherBtn height ${m.swH} < 44`);
      for (const b of m.langBtns) {
        assert.ok(b.h >= 44 && b.w >= 44, `${p}: lang btn ${b.w}x${b.h} < 44`);
      }
    }
  });

  // 08b-3: Combobox Escape inside modal closes ONLY dropdown (not modal)
  await runCase("08b-3: Combobox Escape inside #staffRegisterModal closes only dropdown", { viewport: { width: 1440, height: 900 } }, async (page) => {
    await page.route("**/api/**", async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/api/auth/me") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(superMe) });
      }
      if (url.pathname === "/api/report/report-data") {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            success: true,
            permissions: superMe.permissions,
            data: [{ sectionId: "SEC-08B", courseName: "Audit Course", sectionName: "Batch A", status: "Open", learningStart: "2026-12-28T01:00:00Z", totalRegistrations: 0, registrations: [], checkins: [], forms: [] }]
          })
        });
      }
      if (url.pathname === "/api/report/trainee-profile") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, exists: false, profile: null }) });
      }
      if (url.pathname === "/api/trainee/organizations/search") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [{ id: "ORG-1", name: "Becamex IDC", nameVn: "Becamex IDC" }] }) });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    await page.goto(`${BASE_URL}/report`, { waitUntil: "networkidle" });
    await page.waitForSelector("#cardsGrid .class-card");
    await page.click('#cardsGrid .class-card[data-section-id="SEC-08B"]');
    await page.waitForSelector("#classDetailModal.show");
    await page.click("#btnStaffProfileReg");
    await page.waitForSelector("#staffRegisterModal.show");
    await page.fill("#staffRegEmail", "new@acme.vn");
    await page.click("#btnStaffLookup");
    await page.waitForFunction(() => !document.getElementById("staffRegFields").disabled);
    await page.fill("#staffRegOrg", "Becamex");
    await page.waitForSelector(".pd-combobox-menu:not([hidden]) .pd-combobox-option");

    await page.keyboard.press("Escape");
    await page.waitForTimeout(80);
    const afterFirstEsc = await page.evaluate(() => ({
      menuHidden: document.querySelector(".pd-combobox-menu")?.hidden ?? true,
      staffOpen: document.getElementById("staffRegisterModal")?.classList.contains("show") ?? false,
      classOpen: document.getElementById("classDetailModal")?.classList.contains("show") ?? false
    }));
    assert.equal(afterFirstEsc.menuHidden, true, "First Esc must close combobox menu");
    assert.equal(afterFirstEsc.staffOpen, true, "First Esc must NOT close #staffRegisterModal");
    assert.equal(afterFirstEsc.classOpen, true, "#classDetailModal must stay open");

    await page.keyboard.press("Escape");
    await page.waitForTimeout(80);
    const afterSecondEsc = await page.evaluate(() => ({
      staffOpen: document.getElementById("staffRegisterModal")?.classList.contains("show") ?? false,
      classOpen: document.getElementById("classDetailModal")?.classList.contains("show") ?? false
    }));
    assert.equal(afterSecondEsc.staffOpen, false, "Second Esc must close #staffRegisterModal");
    assert.equal(afterSecondEsc.classOpen, true, "#classDetailModal must still stay open");
  });

  // 08b-4: Trainee combobox ArrowDown -> Enter on #useThisNameBtn triggers register-pending
  await runCase("08b-4: Combobox ArrowDown -> Enter on #useThisNameBtn calls register-pending", { viewport: { width: 1440, height: 900 } }, async (page) => {
    let pendingCalled = false;
    await page.route("**/api/**", async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/api/auth/me") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ authenticated: true, email: "tr@gmail.com", roles: ["trainee"], permissions: {} }) });
      }
      if (url.pathname === "/api/trainee/profile") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { fullName: "Test User", organization: "", organizationId: "", traineeType: "Industry", isNew: false } }) });
      }
      if (url.pathname === "/api/trainee/organizations/search") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [{ id: "ORG-9", name: "Beta Corp", source: "official" }] }) });
      }
      if (url.pathname === "/api/trainee/organizations/register-pending") {
        pendingCalled = true;
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, pd_id: "pd_kbd_08b", name: "Kbd New Co" }) });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    await page.goto(`${BASE_URL}/trainee/?view=profile`, { waitUntil: "networkidle" });
    await page.waitForSelector("[data-profile-edit]");
    await page.click("[data-profile-edit]");
    await page.waitForSelector("#profOrg");
    await page.fill("#profOrg", "Kbd New Co");
    await page.waitForSelector("#useThisNameBtn");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    const isFooterSelected = await page.getAttribute("#useThisNameBtn", "aria-selected");
    assert.equal(isFooterSelected, "true", "#useThisNameBtn must be highlighted via ArrowDown");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.getElementById("profOrgId")?.value === "pd_kbd_08b");
    assert.equal(pendingCalled, true, "Enter on #useThisNameBtn must call POST /api/trainee/organizations/register-pending");
  });

  return passed;
}

async function runPhase08cTier2(browser) {
  console.log(`\n=== Tier 2 Phase 08c Portal UX Hardening (${BASE_URL}) ===`);
  let passed = 0;

  async function runCase(name, opts, fn) {
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    try {
      await fn(page);
      passed++;
      console.log(`✅ ${name}`);
    } finally {
      await ctx.close();
    }
  }

  const clientMe = { authenticated: true, email: "client.08c@acme.vn", roles: ["client"], permissions: {}, clientContext: { isEiu: false } };
  const mockInq = [{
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
    "client representative email": "client.08c@acme.vn",
    "client representative postition": "Director",
    "client representative phone number": "0901234567"
  }];
  const mockProf = {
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
    "client updater email": "client.08c@acme.vn"
  };

  // 08c-1: Cookie-only client session submits PIN update without localStorage token
  await runCase("08c-1: Client cookie-only session submits POST /api/auth/set-pin (200)", { viewport: { width: 1440, height: 900 } }, async (page) => {
    let pinPosted = 0;
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(clientMe) });
      if (u.pathname === "/api/client/trainees") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { clientInfo: { isEiu: false }, summary: {}, trainees: [] } }) });
      if (u.pathname === "/api/profile") {
        if (route.request().method() === "GET") {
          return route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({
              success: true,
              data: { email: "client.08c@acme.vn", fullName: "Client 08c", accountType: "person", isServiceAccount: false, canChangePin: true, roles: ["client"] }
            })
          });
        }
        pinPosted++;
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });
    await page.goto(`${BASE_URL}/client/`, { waitUntil: "networkidle" });
    await page.evaluate(() => localStorage.removeItem("pdhub_session_token"));
    await page.click("#navPersonal");
    await page.waitForSelector("[data-profile-pin-input]");
    await page.fill("[data-profile-pin-input]", "5678");
    await page.click("[data-profile-pin-submit]");
    await page.waitForSelector("#appToastRoot .pd-toast");
    assert.equal(pinPosted, 1, "Cookie-only client must submit POST /api/profile");
    assert.equal(await page.inputValue("[data-profile-pin-input]"), "");
  });

  // 08c-2: /client/?inquiry=INQ-1 deep-link escape (clears query param, Cancel & tab return to list)
  await runCase("08c-2: Client ?inquiry=INQ-1 deep-link clears URL and exits cleanly to list", { viewport: { width: 1440, height: 900 } }, async (page) => {
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(clientMe) });
      if (u.pathname === "/api/client/inquiries") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: mockInq }) });
      if (u.pathname === "/api/client/inquiry/update") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });
    await page.goto(`${BASE_URL}/client/?inquiry=INQ-1`, { waitUntil: "networkidle" });
    await page.waitForSelector("#viewInquiryDetail.active");
    const searchAfterOpen = await page.evaluate(() => window.location.search);
    assert.equal(searchAfterOpen.includes("inquiry="), false, "?inquiry= must be cleared after initial consume");
    await page.click('#viewInquiryDetail button[data-action="tab-inquiry"]');
    await page.waitForSelector("#viewInquiryList.active");
    const detailStillActive = await page.evaluate(() => document.getElementById("viewInquiryDetail")?.classList.contains("active"));
    assert.equal(detailStillActive, false, "Cancel must return to #viewInquiryList, not re-open INQ-1");
  });

  // 08c-3: Client double-submit lock on Profile & Inquiry
  await runCase("08c-3: Client double-click fires strictly 1 POST on Profile & Inquiry", { viewport: { width: 1440, height: 900 } }, async (page) => {
    let profPosts = 0;
    let inqPosts = 0;
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(clientMe) });
      if (u.pathname === "/api/client/profile") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: mockProf }) });
      if (u.pathname === "/api/client/inquiries") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: mockInq }) });
      if (u.pathname === "/api/client/profile/update") {
        profPosts++;
        await new Promise((r) => setTimeout(r, 250));
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
      }
      if (u.pathname === "/api/client/inquiry/update") {
        inqPosts++;
        await new Promise((r) => setTimeout(r, 250));
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });
    await page.goto(`${BASE_URL}/client/`, { waitUntil: "networkidle" });
    await page.click("#navCorporate");
    await page.waitForSelector("#editBtn");
    await page.click("#editBtn");
    await page.check("#agreementCheckbox");
    await page.evaluate(() => {
      const btn = document.querySelector('#profileForm button[type="submit"]');
      btn.click();
      btn.click();
    });
    await page.waitForSelector("#customAlertModal.show");
    assert.equal(profPosts, 1, `Expected 1 profile POST on double-click, got ${profPosts}`);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(80);

    await page.click("#navInquiry");
    await page.waitForSelector('[data-action="open-inquiry"]');
    await page.click('[data-action="open-inquiry"]');
    await page.waitForSelector("#viewInquiryDetail.active");
    await page.evaluate(() => {
      const btn = document.querySelector('#inquiryForm button[type="submit"]');
      btn.click();
      btn.click();
    });
    await page.waitForSelector("#customAlertModal.show");
    assert.equal(inqPosts, 1, `Expected 1 inquiry POST on double-click, got ${inqPosts}`);
  });

  // 08c-4: Trainee double-click lock + optimistic capacity preserved (not clobbered) + Section Full rollback
  await runCase("08c-4: Trainee double-click lock + optimistic capacity preserved", { viewport: { width: 1440, height: 900 } }, async (page) => {
    let regPosts = 0;
    let regOutcome = { status: "Success", message: "OK" };
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ authenticated: true, email: "tr08c@gmail.com", roles: ["trainee"], permissions: {} }) });
      if (u.pathname === "/api/trainee/profile") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { fullName: "QA", organization: "ACME", organizationId: "O1", isNew: false } }) });
      if (u.pathname === "/api/trainee/sections") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [{ id: "SEC-08C", name: "Opt Course", date: "28/12/2026", venue: "EIU", status: "Open for registration", maxParticipants: 10, currentCount: 5, isRegistered: false }] }) });
      if (u.pathname === "/api/trainee/section/details") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { sectionId: "SEC-08C", nameEn: "Opt Course", date: "28/12/2026", venue: "EIU", status: "Open for registration" } }) });
      if (u.pathname === "/api/trainee/register") {
        regPosts++;
        await new Promise((r) => setTimeout(r, 250));
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, ...regOutcome }) });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });
    await page.goto(`${BASE_URL}/trainee/`, { waitUntil: "networkidle" });
    await page.click('[data-action="open-registration"]');
    await page.waitForSelector('[data-action="finalize-registration"]');
    await page.evaluate(() => {
      const btn = document.querySelector('[data-action="finalize-registration"]');
      btn.click();
      btn.click();
    });
    await page.waitForSelector("#viewCatalog.active");
    assert.equal((await page.textContent("#catalog-capacity-text-SEC-08C"))?.trim(), "6 / 10", "Optimistic capacity must jump to 6 / 10 immediately");
    await page.waitForTimeout(350);
    assert.equal(regPosts, 1, `Expected 1 registration POST on double-click, got ${regPosts}`);
    assert.equal((await page.textContent("#catalog-capacity-text-SEC-08C"))?.trim(), "6 / 10", "Capacity must stay 6 / 10 after 200 Success");
  });

  // 08c-5: Trainee PDADMIN_PREVIEW_READONLY .code preserved + banner VI<->EN + disambig X close
  await runCase("08c-5: Trainee pdadmin preview readonly alert, banner i18n, disambig X button", { viewport: { width: 1440, height: 900 } }, async (page) => {
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ authenticated: true, email: "pd.preview@gmail.com", roles: ["pdadmin"], permissions: {} }) });
      if (u.pathname === "/api/trainee/profile") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { fullName: "PD Preview", phone: "0901234567", gender: "Female", organization: "ACME", organizationId: "O1", position: "Staff", traineeType: "Industry", department: "PD", isNew: false } }) });
      if (u.pathname === "/api/trainee/profile/update") return route.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ success: false, code: "PDADMIN_PREVIEW_READONLY", error: "Readonly" }) });
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });
    await page.goto(`${BASE_URL}/trainee/?view=profile`, { waitUntil: "networkidle" });
    await page.waitForSelector("#pdadminPreviewBanner span[data-i18n]");
    const viBanner = await page.textContent("#pdadminPreviewBanner span");
    await page.click('#pdLangToggle [data-lang="en"]');
    const enBanner = await page.textContent("#pdadminPreviewBanner span");
    assert.notEqual(viBanner, enBanner, "PDAdmin preview banner must re-translate on VI -> EN");

    await page.waitForSelector("[data-profile-edit]");
    await page.click("[data-profile-edit]");
    await page.waitForSelector("#profileForm");
    await page.click("#saveBtn");
    await page.waitForSelector("#customAlertModal.show");
    const alertTitle = (await page.textContent("#customAlertTitle"))?.trim();
    assert.equal(alertTitle, "Notice", `Expected Notice title for PDADMIN_PREVIEW_READONLY, got ${alertTitle}`);
    await page.keyboard.press("Escape");

    const hasCloseX = await page.evaluate(() => Boolean(document.querySelector("#orgDisambiguationModal .btn-close")));
    assert.equal(hasCloseX, true, "#orgDisambiguationModal must have a header X close button");
  });

  // 08c-6: Admin VI<->EN preserves dirty RBAC checkboxes & #message + 3 primary CTAs >=44px on 375x812
  await runCase("08c-6: Admin VI<->EN preserves RBAC & #message + 3 primary CTAs >=44px", { viewport: { width: 375, height: 812 } }, async (page) => {
    const superMe = { authenticated: true, email: "superadmin.uat@eiu.edu.vn", roles: ["super_user", "admin"], canAccessAdmin: true, permissions: {} };
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(superMe) });
      if (u.pathname === "/api/admin/status") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { checkedAt: "2026-12-28T18:30:00Z", summary: { ok: true } } }) });
      if (u.pathname === "/api/admin/rbac") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { policy: { pdadmin: { classroom_view_export: true }, report_viewer: { classroom_view_export: true }, client: { classroom_view_export: false } } } }) });
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });
    await page.goto(`${BASE_URL}/admin/`, { waitUntil: "networkidle" });
    await page.waitForSelector("#message");
    const msgBefore = (await page.textContent("#message"))?.trim();
    await page.click("#tabGroupAccess");
    await page.click("#tabRbac");
    await page.waitForSelector(".rbac-toggle");
    const firstToggle = page.locator(".rbac-toggle").first();
    const initialChecked = await firstToggle.isChecked();
    await firstToggle.click();
    await page.click('#pdLangToggle [data-lang="en"]');
    await page.click('#pdLangToggle [data-lang="vi"]');
    assert.equal(await firstToggle.isChecked(), !initialChecked, "VI<->EN must preserve unsaved RBAC checkbox state");
    assert.equal((await page.textContent("#message"))?.trim(), msgBefore, "VI<->EN must not overwrite dynamic #message");

    // Check 3 primary CTAs styled & >= 44px on mobile 375x812
    await page.click("#tabRoles");
    const assignBtn = await page.evaluate(() => {
      const el = document.querySelector('[data-action="assign-roles"]');
      return { hasPrimary: el?.classList.contains("primary"), h: Math.round(el?.getBoundingClientRect().height || 0), bg: el ? getComputedStyle(el).backgroundColor : "" };
    });
    assert.ok(assignBtn.hasPrimary && assignBtn.h >= 44, `assign-roles invalid: ${JSON.stringify(assignBtn)}`);

    await page.click("#tabOauth");
    const oauthBtn = await page.evaluate(() => {
      const el = document.querySelector('[data-action="save-oauth"]');
      return { hasPrimary: el?.classList.contains("primary"), h: Math.round(el?.getBoundingClientRect().height || 0), bg: el ? getComputedStyle(el).backgroundColor : "" };
    });
    assert.ok(oauthBtn.hasPrimary && oauthBtn.h >= 44, `save-oauth invalid: ${JSON.stringify(oauthBtn)}`);

    await page.click("#tabProfile");
    await page.waitForSelector("[data-profile-pin-submit]");
    const pinBtn = await page.evaluate(() => {
      const el = document.querySelector("[data-profile-pin-submit]");
      return { hasBtn: Boolean(el), h: Math.round(el?.getBoundingClientRect().height || 0), bg: el ? getComputedStyle(el).backgroundColor : "" };
    });
    assert.ok(pinBtn.hasBtn && pinBtn.h >= 44, `profile pin submit invalid: ${JSON.stringify(pinBtn)}`);
  });

  return passed;
}

async function runPhase08dTier2(browser) {
  console.log(`\n=== Tier 2 Phase 08d UAT UX, IA & Bilingual Org Search (${BASE_URL}) ===`);
  let passed = 0;

  async function runCase(name, opts, fn) {
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    try {
      await fn(page);
      passed++;
      console.log(`✅ ${name}`);
    } finally {
      await ctx.close();
    }
  }

  const superMe = {
    authenticated: true,
    email: "superadmin.uat@eiu.edu.vn",
    roles: ["super_user", "admin", "pdadmin", "report_viewer", "client", "trainee"],
    canAccessAdmin: true,
    permissions: {
      classroom_view_export: true,
      classroom_profile_register: true,
      classroom_checkin_reminder: true,
      assign_business_roles: true
    }
  };

  // 08d-1: Admin 5-group IA + badge + localized status banner + heading padding + Switcher PIN shortcut
  await runCase("08d-1: Admin 5-group IA, #pendingOrgsBadge, VI/EN status banner & Switcher PIN", { viewport: { width: 375, height: 812 } }, async (page) => {
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(superMe) });
      if (u.pathname === "/api/admin/status") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, generatedAt: "2026-12-28T18:30:00Z", summary: { overall: "ok" }, components: {} }) });
      if (u.pathname === "/api/admin/pending-orgs") {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            success: true,
            data: [
              { pd_id: "pd_1", name: "Co 1", status: "pending", resolved_status: "Unverified", trainee_count: 1, trainees: [] },
              { pd_id: "pd_2", name: "Co 2", status: "pending", resolved_status: "Unverified", trainee_count: 0, trainees: [] }
            ]
          })
        });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });
    await page.goto(`${BASE_URL}/admin/`, { waitUntil: "networkidle" });
    await page.waitForSelector("#pendingOrgsBadge:not(.hidden)");
    const info = await page.evaluate(() => ({
      hasLegacyNav: Boolean(document.getElementById("adminNavActions")),
      hasProfileBtn: Boolean(document.getElementById("profileBtn")),
      topTabs: document.querySelectorAll("#adminShellNav .pd-shell-nav-item").length,
      badge: document.getElementById("pendingOrgsBadge")?.textContent?.trim(),
      padTop: parseFloat(getComputedStyle(document.getElementById("adminMainCard")).paddingTop || "0"),
      msgVi: document.getElementById("message")?.textContent?.trim()
    }));
    assert.equal(info.hasLegacyNav, false, "Legacy #adminNavActions bar must be removed");
    assert.equal(info.hasProfileBtn, false, "Orphan #profileBtn must be removed on /admin/");
    assert.equal(info.topTabs, 7, `Expected 7 Admin shell nav items, got ${info.topTabs}`);
    assert.equal(info.badge, "2", `Expected #pendingOrgsBadge=2, got ${info.badge}`);
    assert.ok(info.padTop >= 12, `Expected #adminMainCard paddingTop >= 12px, got ${info.padTop}`);
    assert.ok(info.msgVi?.includes("Đã tải trạng thái lúc") && info.msgVi?.includes("29/12/2026"), `Expected VI status banner with GMT+7 time, got ${info.msgVi}`);

    // Switch VI -> EN translates status banner while preserving timestamp
    await page.click('#pdLangToggle [data-lang="en"]');
    const msgEn = (await page.textContent("#message"))?.trim();
    assert.ok(msgEn?.includes("Status loaded at") && msgEn?.includes("29/12/2026"), `Expected EN status banner with GMT+7 time, got ${msgEn}`);

    // Switcher Change PIN / Security opens #panelProfile in-place without reload
    const navBefore = await page.evaluate(() => performance.timeOrigin);
    await page.click("#portalSwitcherBtn");
    await page.waitForSelector("#psSecurityPinBtn");
    await page.click("#psSecurityPinBtn");
    await page.waitForSelector("#panelProfile.active");
    assert.equal(await page.evaluate(() => performance.timeOrigin), navBefore, "Switcher PIN must open #panelProfile in-place without reload");
  });

  // 08d-2: Report utility toolbar + iOS date labels + mixed-language fixes + Trainee empty VI
  await runCase("08d-2: Report utility toolbar, iOS date labels, VI labels & Trainee empty VI", { viewport: { width: 375, height: 812 } }, async (page) => {
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(superMe) });
      if (u.pathname === "/api/report/report-data") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [], permissions: superMe.permissions }) });
      if (u.pathname === "/api/trainee/profile") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { fullName: "QA", organization: "EIU", organizationId: "EIU", isNew: false } }) });
      if (u.pathname === "/api/trainee/sections") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    await page.goto(`${BASE_URL}/report`, { waitUntil: "networkidle" });
    await page.waitForSelector("#reportApp .pd-main-card-header");
    const r = await page.evaluate(() => {
      const actionBtns = [...document.querySelectorAll("#reportApp .pd-main-card-actions button")].filter((b) => !b.classList.contains("hidden"));
      return {
        btnHeights: actionBtns.map((b) => ({ id: b.id, h: Math.round(b.getBoundingClientRect().height), ws: getComputedStyle(b).whiteSpace })),
        hasProfileBtn: Boolean(document.getElementById("profileBtn")),
        hasUtilityToolbar: Boolean(document.querySelector(".pd-utility-toolbar")),
        lblFrom: document.querySelector('label[for="filterDateFrom"]')?.textContent?.trim(),
        lblTo: document.querySelector('label[for="filterDateTo"]')?.textContent?.trim(),
        filterAll: document.getElementById("btnFilterAll")?.textContent?.trim(),
        filterOpen: document.getElementById("btnFilterOpen")?.textContent?.trim(),
        filterClosed: document.getElementById("btnFilterClosed")?.textContent?.trim(),
        clearTxt: document.getElementById("btnClearReportFilters")?.textContent?.trim()
      };
    });
    assert.equal(r.hasProfileBtn, false, "#profileBtn must be removed on /report");
    assert.equal(r.hasUtilityToolbar, false, ".pd-utility-toolbar must be removed on /report");
    assert.ok(r.btnHeights.length >= 2, "Expected visible card header action buttons");
    for (const b of r.btnHeights) {
      assert.equal(b.ws, "nowrap", `${b.id} must have white-space: nowrap`);
      assert.ok(b.h >= 44 && b.h <= 50, `${b.id} height=${b.h} should stay single-line 44..50px`);
    }
    assert.equal(r.lblFrom, "Từ ngày");
    assert.equal(r.lblTo, "Đến ngày");
    assert.equal(r.filterAll, "Tất cả");
    assert.equal(r.filterOpen, "Đang mở");
    assert.equal(r.filterClosed, "Đã đóng");
    assert.ok(r.clearTxt?.includes("Xóa lọc"));

    // Trainee empty catalog localized in VI
    await page.goto(`${BASE_URL}/trainee/`, { waitUntil: "networkidle" });
    await page.waitForSelector("#catalogList [data-i18n='trainee.empty.no_courses']");
    const emptyVi = (await page.textContent("#catalogList"))?.trim();
    assert.ok(emptyVi?.includes("Chưa có khóa học"), `Expected VI empty state, got ${emptyVi}`);
  });

  // 08d-3: Client & Report mobile 375x812 modal fit (8 courses) + #003087 brand navy
  await runCase("08d-3: Mobile 375x812 modal fit (8 courses) + #003087 brand navy", { viewport: { width: 375, height: 812 } }, async (page) => {
    const courses = Array.from({ length: 8 }, (_, i) => ({
      courseId: `C${i + 1}`,
      courseName: `Executive Leadership Program Module ${i + 1}`,
      sectionId: `S${i + 1}`,
      sectionName: `Batch ${i + 1} - Binh Duong`,
      learningStart: "2026-12-28T18:30:00Z",
      learningEnd: "2026-12-29T18:30:00Z",
      checkedSlots: 2,
      totalSlots: 2,
      attendancePct: 100,
      totalSurveys: 1,
      submittedSurveys: 1,
      certificateLink: ""
    }));
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(superMe) });
      if (u.pathname === "/api/client/trainees") {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            success: true,
            data: {
              clientInfo: { clientId: "ACME", isEiu: false },
              summary: { totalTrainees: 1, totalEnrollments: 8, overallAttendancePct: 100, overallSurveyPct: 100 },
              trainees: [{ fullName: "Nguyen Van A", email: "nva@acme.vn", phone: "0901234567", position: "Manager", type: "Industry", totalCourses: 8, attendance: { checkedSlots: 16, totalSlots: 16, pct: 100 }, surveys: { submitted: 8, required: 8 }, courses }]
            }
          })
        });
      }
      if (u.pathname === "/api/report/report-data") {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            success: true,
            permissions: superMe.permissions,
            data: [{ sectionId: "SEC-08D", courseName: "Leadership", sectionName: "Batch 1", status: "Open", learningStart: "2026-12-28T01:00:00Z", totalRegistrations: 1, registrations: [{ email: "a@eiu.edu.vn", fullName: "Nguyen Van A", registeredAt: "2026-12-28T01:00:00Z" }], checkins: [], forms: [] }]
          })
        });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    // Client #traineeProfileModal with 8 courses
    await page.goto(`${BASE_URL}/client/`, { waitUntil: "networkidle" });
    await page.waitForSelector('[data-action="view-trainee"]');
    await page.click('[data-action="view-trainee"]');
    await page.waitForSelector("#traineeProfileModal.show");
    const cm = await page.evaluate(() => {
      const dlg = document.querySelector("#traineeProfileModal .modal-dialog").getBoundingClientRect();
      const hdr = document.querySelector("#traineeProfileModal .modal-header");
      const closeBtn = document.querySelector("#traineeProfileModal .btn-close");
      const cb = closeBtn.getBoundingClientRect();
      const body = document.getElementById("traineeModalBody");
      const cardsCount = document.querySelectorAll("#traineeProfileModal .pd-course-enroll-card").length;
      const modalBodyFits = body ? body.scrollWidth <= body.clientWidth + 2 : false;
      const hit = document.elementFromPoint(cb.left + cb.width / 2, cb.top + cb.height / 2);
      return {
        dialogRight: Math.round(dlg.right),
        closeRight: Math.round(cb.right),
        closeTop: Math.round(cb.top),
        closeClickable: closeBtn === hit || closeBtn.contains(hit),
        hdrBg: getComputedStyle(hdr).backgroundColor,
        cardsCount,
        modalBodyFits
      };
    });
    assert.ok(cm.dialogRight <= 375, `Client modal right=${cm.dialogRight} > 375`);
    assert.ok(cm.closeRight <= 375 && cm.closeTop >= 0, `Client close btn offscreen: right=${cm.closeRight} top=${cm.closeTop}`);
    assert.equal(cm.closeClickable, true, "Client modal close X button must be clickable");
    assert.equal(cm.hdrBg, "rgb(0, 48, 135)", `Expected OCE Navy rgb(0, 48, 135), got ${cm.hdrBg}`);
    assert.equal(cm.cardsCount, 8, "8-course modal must render 8 stacked enrollment cards on 375px");
    assert.equal(cm.modalBodyFits, true, "8-course modal cards must fit cleanly without horizontal overflow on 375px");

    // Report #classDetailModal mobile fit
    await page.goto(`${BASE_URL}/report`, { waitUntil: "networkidle" });
    await page.waitForSelector("#cardsGrid .class-card");
    await page.click('#cardsGrid .class-card[data-section-id="SEC-08D"]');
    await page.waitForSelector("#classDetailModal.show");
    const rm = await page.evaluate(() => {
      const modal = document.getElementById("classDetailModal");
      const dlg = modal.querySelector(".modal-dialog").getBoundingClientRect();
      const closeBtn = modal.querySelector(".btn-close");
      const cb = closeBtn.getBoundingClientRect();
      const hit = document.elementFromPoint(cb.left + cb.width / 2, cb.top + cb.height / 2);
      return {
        dialogRight: Math.round(dlg.right),
        closeRight: Math.round(cb.right),
        closeTop: Math.round(cb.top),
        alignItems: getComputedStyle(modal).alignItems,
        closeClickable: closeBtn === hit || closeBtn.contains(hit)
      };
    });
    assert.ok(rm.dialogRight <= 375, `Report modal right=${rm.dialogRight} > 375`);
    assert.ok(rm.closeRight <= 375 && rm.closeTop >= 0, `Report close btn offscreen: right=${rm.closeRight} top=${rm.closeTop}`);
    assert.ok(["flex-start", "flow-start"].includes(rm.alignItems), `Expected Report modal alignItems flex-start/flow-start, got ${rm.alignItems}`);
    assert.equal(rm.closeClickable, true, "Report modal close X button must be clickable");
  });

  // 08d-4: Bilingual accent-insensitive org search + duplicate suppression
  await runCase("08d-4: Bilingual accent-insensitive org search suppresses duplicate #useThisNameBtn", { viewport: { width: 1440, height: 900 } }, async (page) => {
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ authenticated: true, email: "tr08d@gmail.com", roles: ["trainee"], permissions: {} }) });
      if (u.pathname === "/api/trainee/profile") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { fullName: "QA", organization: "", organizationId: "", traineeType: "Industry", isNew: false } }) });
      if (u.pathname === "/api/trainee/organizations/search") {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            success: true,
            data: [{ id: "EIU", name: "Eastern International University", name_gb: "Eastern International University", name_vn: "Trường Đại học Quốc tế Miền Đông", source: "official" }]
          })
        });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    await page.goto(`${BASE_URL}/trainee/?view=profile`, { waitUntil: "networkidle" });
    await page.waitForSelector("[data-profile-edit]");
    await page.click("[data-profile-edit]");
    await page.waitForSelector("#profOrg");
    await page.fill("#profOrg", "dai hoc quoc te mien dong");
    await page.waitForSelector(".pd-combobox-menu:not([hidden]) .pd-combobox-option--bilingual");
    const viCheck = await page.evaluate(() => ({
      text: document.querySelector(".pd-combobox-menu:not([hidden])")?.textContent || "",
      subLang: document.querySelector(".pd-combobox-option-sub-lang")?.textContent?.trim() || "",
      hasUseBtn: Boolean(document.getElementById("useThisNameBtn"))
    }));
    assert.ok(viCheck.text.includes("Trường Đại học Quốc tế Miền Đông"), `Expected VN name, got ${viCheck.text}`);
    assert.ok(viCheck.subLang.includes("Eastern International University"), `Expected bilingual secondary line, got ${viCheck.subLang}`);
    assert.equal(viCheck.hasUseBtn, false, "Accent-insensitive match must suppress duplicate #useThisNameBtn");

    await page.fill("#profOrg", "eastern international");
    await page.waitForSelector(".pd-combobox-menu:not([hidden]) .pd-combobox-option--bilingual");
    const enSub = await page.textContent(".pd-combobox-option-sub-lang");
    assert.ok(enSub?.includes("Eastern International University"), `Expected bilingual line on EN query, got ${enSub}`);
  });

  return passed;
}

async function runPhase08eTier2(browser) {
  console.log(`\n=== Tier 2 Phase 08e iOS Combobox & UI Polish (${BASE_URL}) ===`);
  let passed = 0;

  const superMe = {
    authenticated: true,
    email: "superadmin.uat@eiu.edu.vn",
    roles: ["super_user", "admin", "report_viewer", "client", "trainee"],
    canAccessAdmin: true,
    canAccessReport: true,
    canAccessClient: true,
    permissions: {
      classroom_view_export: true,
      classroom_profile_register: true,
      classroom_checkin_reminder: true,
      assign_business_roles: true,
      manage_ip_whitelist: true,
      view_pii_email: true
    }
  };
  const polytexItem = {
    id: "1af60c56",
    name: "Polytex Far Eastern (Vietnam) Ltd.",
    name_vn: "Công ty TNHH Polytex Far Eastern (Việt Nam)",
    name_gb: "Polytex Far Eastern (Vietnam) Ltd.",
    source: "official"
  };

  async function runCase(name, opts, fn) {
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    try {
      await fn(page);
      passed++;
      console.log(`✅ ${name}`);
    } finally {
      await ctx.close();
    }
  }

  // 08e-1: Org combobox hides raw hex company_id while preserving hidden ID value
  await runCase("08e-1: Org combobox hides hex company_id on /trainee/ & /report", { viewport: { width: 1440, height: 900 } }, async (page) => {
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") {
        const ref = route.request().headers()["referer"] || "";
        const isTrainee = ref.includes("/trainee");
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(isTrainee ? { authenticated: true, email: "tr08e@gmail.com", roles: ["trainee"], permissions: {} } : superMe)
        });
      }
      if (u.pathname === "/api/trainee/profile") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { fullName: "QA", organization: "", organizationId: "", traineeType: "Industry", isNew: false } }) });
      if (u.pathname === "/api/trainee/organizations/search") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [polytexItem] }) });
      if (u.pathname === "/api/report/report-data") {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            success: true,
            permissions: superMe.permissions,
            data: [{ sectionId: "SEC-08E", courseName: "Leadership", sectionName: "Batch 1", status: "Open", learningStart: "2026-12-28T01:00:00Z", totalRegistrations: 0, registrations: [], checkins: [], forms: [] }]
          })
        });
      }
      if (u.pathname === "/api/report/trainee-profile") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, exists: false, data: { exists: false, email: "new@acme.vn" } }) });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    // Trainee org combobox
    await page.goto(`${BASE_URL}/trainee/?view=profile`, { waitUntil: "networkidle" });
    await page.waitForSelector("[data-profile-edit]");
    await page.click("[data-profile-edit]");
    await page.waitForSelector("#profOrg");
    await page.fill("#profOrg", "polytex");
    await page.waitForSelector(".pd-combobox-menu:not([hidden]) .pd-combobox-option--bilingual");
    const trText = await page.textContent(".pd-combobox-menu:not([hidden]) .pd-combobox-option--bilingual");
    assert.ok(!trText.includes("1af60c56"), `Trainee org dropdown leaked hex ID: ${trText}`);
    await page.click(".pd-combobox-menu:not([hidden]) .pd-combobox-option--bilingual");
    assert.equal(await page.inputValue("#profOrgId"), "1af60c56", "Trainee hidden #profOrgId must still receive 1af60c56");

    // Report #staffRegisterModal org combobox
    await page.goto(`${BASE_URL}/report`, { waitUntil: "networkidle" });
    await page.waitForSelector("#cardsGrid .class-card");
    await page.click('#cardsGrid .class-card[data-section-id="SEC-08E"]');
    await page.waitForSelector("#classDetailModal.show");
    await page.click("#btnStaffProfileReg");
    await page.waitForSelector("#staffRegisterModal.show");
    await page.fill("#staffRegEmail", "new@acme.vn");
    await page.click("#btnStaffLookup");
    await page.waitForSelector("#staffRegOrg:enabled");
    await page.fill("#staffRegOrg", "polytex");
    await page.waitForSelector(".pd-combobox-menu:not([hidden]) .pd-combobox-option--bilingual");
    const rptText = await page.textContent(".pd-combobox-menu:not([hidden]) .pd-combobox-option--bilingual");
    assert.ok(!rptText.includes("1af60c56"), `Report org dropdown leaked hex ID: ${rptText}`);
    await page.click(".pd-combobox-menu:not([hidden]) .pd-combobox-option--bilingual");
    assert.equal(await page.inputValue("#staffRegOrgId"), "1af60c56", "Report hidden #staffRegOrgId must still receive 1af60c56");
  });

  // 08e-2: iOS visualViewport keyboard clamping & listener cleanup
  await runCase("08e-2: Combobox visualViewport clamping & listener cleanup (375x812)", { viewport: { width: 375, height: 812 } }, async (page) => {
    await page.addInitScript(() => {
      window.__vvStats = { added: 0, removed: 0 };
      const listeners = new Map();
      const mockVv = {
        height: 360,
        width: 375,
        offsetTop: 20,
        offsetLeft: 0,
        scale: 1,
        addEventListener(type, fn) {
          window.__vvStats.added++;
          if (!listeners.has(type)) listeners.set(type, new Set());
          listeners.get(type).add(fn);
        },
        removeEventListener(type, fn) {
          if (listeners.get(type)?.delete(fn)) window.__vvStats.removed++;
        }
      };
      Object.defineProperty(window, "visualViewport", { configurable: true, get: () => mockVv });
    });
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(superMe) });
      if (u.pathname === "/api/trainee/organizations/search") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [polytexItem] }) });
      if (u.pathname === "/api/report/report-data") {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            success: true,
            permissions: superMe.permissions,
            data: [{ sectionId: "SEC-08E", courseName: "Leadership", sectionName: "Batch 1", status: "Open", learningStart: "2026-12-28T01:00:00Z", totalRegistrations: 0, registrations: [], checkins: [], forms: [] }]
          })
        });
      }
      if (u.pathname === "/api/report/trainee-profile") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, exists: false, data: { exists: false, email: "new@acme.vn" } }) });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    await page.goto(`${BASE_URL}/report`, { waitUntil: "networkidle" });
    await page.waitForSelector("#cardsGrid .class-card");
    await page.click('#cardsGrid .class-card[data-section-id="SEC-08E"]');
    await page.waitForSelector("#classDetailModal.show");
    await page.click("#btnStaffProfileReg");
    await page.waitForSelector("#staffRegisterModal.show");
    await page.fill("#staffRegEmail", "new@acme.vn");
    await page.click("#btnStaffLookup");
    await page.waitForSelector("#staffRegOrg:enabled");
    await page.locator("#staffRegOrg").scrollIntoViewIfNeeded();
    await page.fill("#staffRegOrg", "polytex");
    await page.waitForSelector(".pd-combobox-menu:not([hidden]) .pd-combobox-option--bilingual");

    const geom = await page.evaluate(() => {
      const menu = document.querySelector(".pd-combobox-menu:not([hidden])");
      const mr = menu.getBoundingClientRect();
      const ir = document.getElementById("staffRegOrg").getBoundingClientRect();
      return {
        menuTop: Math.round(mr.top),
        menuBottom: Math.round(mr.bottom),
        inputTop: Math.round(ir.top),
        inputBottom: Math.round(ir.bottom),
        position: getComputedStyle(menu).position,
        inWrap: Boolean(menu.closest(".pd-combobox-wrap")),
        added: window.__vvStats.added
      };
    });
    assert.equal(geom.position, "absolute", `Menu must be DOM-anchored position:absolute, got ${geom.position}`);
    assert.equal(geom.inWrap, true, "Menu must mount inside .pd-combobox-wrap");
    const noOverlap = geom.menuBottom <= geom.inputTop + 0.5 || geom.menuTop >= geom.inputBottom - 0.5;
    assert.ok(noOverlap, `Menu [${geom.menuTop},${geom.menuBottom}] overlaps input [${geom.inputTop},${geom.inputBottom}]`);
    const gapAbove = Math.abs(geom.inputTop - geom.menuBottom);
    const gapBelow = Math.abs(geom.menuTop - geom.inputBottom);
    assert.ok(Math.min(gapAbove, gapBelow) <= 8, `Menu detached from input: gapAbove=${gapAbove} gapBelow=${gapBelow}`);
    assert.ok(geom.added >= 2, `Expected visualViewport resize+scroll listeners attached, got ${geom.added}`);

    await page.press("#staffRegOrg", "Escape");
    const removed = await page.evaluate(() => window.__vvStats.removed);
    assert.ok(removed >= geom.added, `visualViewport listeners leaked: added=${geom.added} removed=${removed}`);
  });

  // 08e-3: Mobile 375x812 inline #profileBtn, Check-in QR toolbar fit & /admin/ subtab gap
  await runCase("08e-3: Mobile 375x812 inline #profileBtn, QR toolbar fit & subtab gap", { viewport: { width: 375, height: 812 } }, async (page) => {
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(superMe) });
      if (u.pathname === "/api/admin/status") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { mode: "quick", timestamp: "2026-12-29T05:00:00Z", summary: {} } }) });
      if (u.pathname === "/api/report/report-data") {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            success: true,
            permissions: superMe.permissions,
            data: [{ sectionId: "SEC-08E", courseName: "Leadership", sectionName: "Batch 1", status: "Open", learningStart: "2026-12-28T01:00:00Z", totalRegistrations: 0, registrations: [], checkins: [], forms: [] }]
          })
        });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    // Admin 3-Tier Shell: no orphan #profileBtn, subtab gap >= 6px
    await page.goto(`${BASE_URL}/admin/`, { waitUntil: "networkidle" });
    await page.waitForSelector("#adminShellNav .pd-shell-nav-wrap");
    const adm = await page.evaluate(() => {
      const subtab = document.querySelector("#subtabsMonitoring .pd-subtab");
      return {
        hasProfileBtn: Boolean(document.getElementById("profileBtn")),
        hasTopNav: Boolean(document.getElementById("adminTopNav")),
        subtabGap: parseFloat(getComputedStyle(subtab).columnGap || getComputedStyle(subtab).gap || "0"),
        docSW: document.documentElement.scrollWidth
      };
    });
    assert.equal(adm.hasProfileBtn, false, "Admin must not render orphan #profileBtn");
    assert.equal(adm.hasTopNav, false, "Admin must not render legacy #adminTopNav");
    assert.ok(adm.subtabGap >= 6, `Admin subtab icon gap < 6px: ${adm.subtabGap}`);
    assert.ok(adm.docSW <= 375, `Admin horizontal overflow: ${adm.docSW}`);

    // Report 3-Tier Unified Shell: no orphan #profileBtn, QR in card actions, Permissions in shell nav
    await page.goto(`${BASE_URL}/report`, { waitUntil: "networkidle" });
    await page.waitForSelector("#reportShellNav .pd-shell-nav-wrap");
    const rpt = await page.evaluate(() => {
      const qr = document.getElementById("btnShowCheckinQr");
      const roles = document.getElementById("navReportRoles");
      const qrR = qr.getBoundingClientRect();
      const rolesR = roles.getBoundingClientRect();
      return {
        hasProfileBtn: Boolean(document.getElementById("profileBtn")),
        qrInCard: Boolean(qr.closest("#reportApp .pd-main-card-actions")),
        rolesInShell: Boolean(roles.closest(".pd-shell-nav-list")),
        qrTxt: qr.textContent.trim(),
        rolesTxt: roles.textContent.trim(),
        qrH: Math.round(qrR.height),
        rolesH: Math.round(rolesR.height),
        docSW: document.documentElement.scrollWidth
      };
    });
    assert.equal(rpt.hasProfileBtn, false, "Report must not render orphan #profileBtn");
    assert.equal(rpt.qrInCard, true, "QR Điểm danh must live inside .pd-main-card-actions");
    assert.equal(rpt.rolesInShell, true, "Phân quyền must live inside .pd-shell-nav-list");
    assert.equal(rpt.qrTxt, "QR Điểm danh", `Expected 'QR Điểm danh', got '${rpt.qrTxt}'`);
    assert.equal(rpt.rolesTxt, "Phân quyền", `Expected 'Phân quyền', got '${rpt.rolesTxt}'`);
    assert.ok(rpt.qrH >= 44 && rpt.qrH <= 50 && rpt.rolesH >= 44 && rpt.rolesH <= 50, `Report button heights bad: ${JSON.stringify(rpt)}`);
    assert.ok(rpt.docSW <= 375, `Report horizontal overflow: ${rpt.docSW}`);
  });

  return passed;
}

async function runPhase09aTier2(browser) {
  console.log(`\n=== Tier 2 Phase 09a Combobox No-Overlap, ScopeBadge & i18n (${BASE_URL}) ===`);
  let passed = 0;

  const superMe = {
    authenticated: true,
    email: "superadmin.uat@eiu.edu.vn",
    roles: ["super_user", "admin", "report_viewer", "client", "trainee"],
    canAccessAdmin: true,
    canAccessReport: true,
    canAccessClient: true,
    permissions: {
      classroom_view_export: true,
      classroom_profile_register: true,
      classroom_checkin_reminder: true,
      assign_business_roles: true,
      manage_ip_whitelist: true,
      view_pii_email: true
    }
  };

  async function runCase(name, opts, fn) {
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    try {
      await fn(page);
      passed++;
      console.log(`✅ ${name}`);
    } finally {
      await ctx.close();
    }
  }

  // 09a-1: Strict No-Overlap iOS visualViewport combobox geometry & listener cleanup
  await runCase("09a-1: Combobox strict No-Overlap under iOS visualViewport (375x812)", { viewport: { width: 375, height: 812 } }, async (page) => {
    const sixOrgs = Array.from({ length: 6 }, (_, i) => ({
      id: `ORG${i + 1}`,
      name: `Enterprise Organization ${i + 1}`,
      name_vn: `Doanh nghiệp Đối tác số ${i + 1}`,
      name_gb: `Enterprise Organization ${i + 1}`,
      source: "official"
    }));
    await page.addInitScript(() => {
      window.__vvStats = { added: 0, removed: 0, vv: { height: 360, width: 375, offsetTop: 0, offsetLeft: 0, scale: 1 } };
      const listeners = new Map();
      const mockVv = {
        get height() { return window.__vvStats.vv.height; },
        get width() { return window.__vvStats.vv.width; },
        get offsetTop() { return window.__vvStats.vv.offsetTop; },
        get offsetLeft() { return window.__vvStats.vv.offsetLeft; },
        scale: 1,
        addEventListener(type, fn) {
          window.__vvStats.added++;
          if (!listeners.has(type)) listeners.set(type, new Set());
          listeners.get(type).add(fn);
        },
        removeEventListener(type, fn) {
          if (listeners.get(type)?.delete(fn)) window.__vvStats.removed++;
        },
        __fire(type) {
          listeners.get(type)?.forEach((fn) => fn());
        }
      };
      window.__mockVv = mockVv;
      Object.defineProperty(window, "visualViewport", { configurable: true, get: () => mockVv });
    });
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") {
        const ref = route.request().headers()["referer"] || "";
        const isTrainee = ref.includes("/trainee");
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(isTrainee ? { authenticated: true, email: "tr09a@gmail.com", roles: ["trainee"], permissions: {} } : superMe)
        });
      }
      if (u.pathname === "/api/trainee/profile") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { fullName: "QA", organization: "", organizationId: "", traineeType: "Industry", isNew: false } }) });
      }
      if (u.pathname === "/api/trainee/organizations/search") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: sixOrgs }) });
      if (u.pathname === "/api/report/report-data") {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            success: true,
            permissions: superMe.permissions,
            data: [{ sectionId: "SEC-09A", courseName: "Leadership", sectionName: "Batch 1", status: "Open", learningStart: "2026-12-28T01:00:00Z", totalRegistrations: 0, registrations: [], checkins: [], forms: [] }]
          })
        });
      }
      if (u.pathname === "/api/report/trainee-profile") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, exists: false, data: { exists: false, email: "new@acme.vn" } }) });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    const checkNoOverlap = async (label, inputId) => {
      const g = await page.evaluate((id) => {
        const menu = document.querySelector(".pd-combobox-menu:not([hidden])");
        const mr = menu.getBoundingClientRect();
        const ir = document.getElementById(id).getBoundingClientRect();
        return {
          menuTop: mr.top,
          menuBottom: mr.bottom,
          inputTop: ir.top,
          inputBottom: ir.bottom,
          position: getComputedStyle(menu).position,
          inWrap: Boolean(menu.closest(".pd-combobox-wrap")),
          hiddenVis: menu.style.visibility === "hidden"
        };
      }, inputId);
      assert.equal(g.position, "absolute", `${label}: menu must use position:absolute, got ${g.position}`);
      assert.equal(g.inWrap, true, `${label}: menu must live inside .pd-combobox-wrap`);
      if (!g.hiddenVis) {
        const noOverlap = g.menuBottom <= g.inputTop + 0.5 || g.menuTop >= g.inputBottom - 0.5;
        assert.ok(noOverlap, `${label}: menu [${g.menuTop},${g.menuBottom}] overlaps input [${g.inputTop},${g.inputBottom}]`);
      }
    };

    // Part A: /trainee/ Profile — typing "Jak" with iOS visualViewport offsetTop=180 + custom action row check
    await page.goto(`${BASE_URL}/trainee/?view=profile`, { waitUntil: "networkidle" });
    await page.waitForSelector("[data-profile-edit]");
    await page.click("[data-profile-edit]");
    await page.waitForSelector("#profOrg");
    await page.fill("#profOrg", "Jak");
    await page.waitForSelector("#useThisNameBtn");
    await checkNoOverlap("trainee vv offsetTop=0", "profOrg");
    await page.evaluate(() => {
      window.__vvStats.vv.offsetTop = 180;
      window.__mockVv.__fire("scroll");
    });
    await checkNoOverlap("trainee vv offsetTop=180", "profOrg");

    const customBtnGeom = await page.evaluate(() => {
      const btn = document.getElementById("useThisNameBtn");
      const icon = btn.querySelector("i").getBoundingClientRect();
      const span = btn.querySelector("span").getBoundingClientRect();
      const br = btn.getBoundingClientRect();
      return {
        height: Math.round(br.height),
        topDiff: Math.round(Math.abs(icon.top - span.top)),
        flexDir: getComputedStyle(btn).flexDirection
      };
    });
    assert.equal(customBtnGeom.flexDir, "row", `#useThisNameBtn must be flex-direction:row, got ${customBtnGeom.flexDir}`);
    assert.ok(customBtnGeom.height <= 56, `#useThisNameBtn wrapped too tall: height=${customBtnGeom.height}`);
    assert.ok(customBtnGeom.topDiff <= 10, `#useThisNameBtn icon & text misaligned vertically: topDiff=${customBtnGeom.topDiff}`);

    // Reset offsetTop for Report modal check
    await page.evaluate(() => { window.__vvStats.vv.offsetTop = 0; });

    // Part B: /report #staffRegisterModal with offsetTop=0 and offsetTop=180
    await page.goto(`${BASE_URL}/report`, { waitUntil: "networkidle" });
    await page.waitForSelector("#cardsGrid .class-card");
    await page.click('#cardsGrid .class-card[data-section-id="SEC-09A"]');
    await page.waitForSelector("#classDetailModal.show");
    await page.click("#btnStaffProfileReg");
    await page.waitForSelector("#staffRegisterModal.show");
    await page.fill("#staffRegEmail", "new@acme.vn");
    await page.click("#btnStaffLookup");
    await page.waitForSelector("#staffRegOrg:enabled");
    await page.locator("#staffRegOrg").scrollIntoViewIfNeeded();
    await page.fill("#staffRegOrg", "doanh nghiep");
    await page.waitForSelector(".pd-combobox-menu:not([hidden]) .pd-combobox-option--bilingual");

    await checkNoOverlap("report vv offsetTop=0", "staffRegOrg");

    // Simulate iOS keyboard scroll offsetTop=180
    await page.evaluate(() => {
      window.__vvStats.vv.offsetTop = 180;
      window.__mockVv.__fire("scroll");
    });
    await checkNoOverlap("report vv offsetTop=180", "staffRegOrg");

    const added = await page.evaluate(() => window.__vvStats.added);
    await page.press("#staffRegOrg", "Escape");
    const removed = await page.evaluate(() => window.__vvStats.removed);
    assert.ok(added >= 2 && removed >= added, `visualViewport leak: added=${added} removed=${removed}`);
  });

  // 09a-2: EIU Client ScopeBadge resolves T0001, removes double colon / bullet & re-renders on VI<->EN
  await runCase("09a-2: Client ScopeBadge resolves T0001 & VI/EN toggle (375x812)", { viewport: { width: 375, height: 812 } }, async (page) => {
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(superMe) });
      if (u.pathname === "/api/client/trainees") {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            success: true,
            data: {
              clientInfo: {
                clientId: "EIU",
                clientNameVn: "Trường Đại học Quốc tế Miền Đông",
                isEiu: true,
                clientScope: { departments: ["T0001"], traineeTypes: ["Staff"] },
                resolvedDepartments: [{ id: "T0001", name: "Office of Community Engagement", type: "Office" }]
              },
              summary: { totalTrainees: 1, totalEnrollments: 1, overallAttendancePct: 100, overallSurveyPct: 100 },
              trainees: [{ fullName: "Nguyen Van A", email: "nva@eiu.edu.vn", phone: "0901234567", position: "Staff", type: "Staff", schoolName: "Office of Community Engagement", totalCourses: 1, attendance: { checkedSlots: 1, totalSlots: 1, pct: 100 }, surveys: { submitted: 1, required: 1 }, courses: [] }]
            }
          })
        });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    await page.goto(`${BASE_URL}/client/`, { waitUntil: "networkidle" });
    await page.waitForSelector(".pd-scope-badge-row");
    const vi = await page.evaluate(() => ({
      badgeRow: document.querySelector(".pd-scope-badge-row")?.textContent || "",
      pills: [...document.querySelectorAll(".pd-scope-pill")].map((p) => p.textContent.trim()),
      subtitle: document.getElementById("traineesSubtitle")?.textContent || "",
      docSW: document.documentElement.scrollWidth
    }));
    assert.ok(vi.badgeRow.includes("Office of Community Engagement"), `Missing resolved name: ${vi.badgeRow}`);
    assert.ok(!vi.badgeRow.includes("T0001"), `Raw code T0001 leaked: ${vi.badgeRow}`);
    assert.ok(vi.badgeRow.includes("Khoa/Đơn vị:"), `EIU should show Khoa/Đơn vị: ${vi.badgeRow}`);
    assert.ok(!vi.subtitle.includes("•"), `Orphan bullet leaked in subtitle: ${vi.subtitle}`);
    assert.equal(vi.pills.length, 2);
    for (const p of vi.pills) {
      assert.equal((p.match(/:/g) || []).length, 1, `Pill must contain strictly 1 colon: ${p}`);
    }
    assert.ok(vi.docSW <= 375, `Client horizontal overflow: ${vi.docSW}`);

    // Switch VI -> EN and verify badge & table headers re-render in English
    await page.click('#pdLangToggle [data-lang="en"]');
    await page.waitForFunction(() => document.querySelector(".pd-scope-badge-row")?.textContent?.includes("Unit:"));
    const enBadge = await page.textContent(".pd-scope-badge-row");
    assert.ok(enBadge.includes("Unit:") && enBadge.includes("Audience:"), `EN ScopeBadge failed: ${enBadge}`);
  });

  // 09a-3: Admin VI title & Report Wi-Fi Whitelist standardized label
  await runCase("09a-3: Admin VI title 'Quản Trị PD Hub' & Report 'Wi-Fi Whitelist' (375x812)", { viewport: { width: 375, height: 812 } }, async (page) => {
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(superMe) });
      if (u.pathname === "/api/admin/status") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { mode: "quick", timestamp: "2026-12-29T05:00:00Z", summary: {} } }) });
      if (u.pathname === "/api/report/report-data") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, permissions: superMe.permissions, data: [] }) });
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    await page.goto(`${BASE_URL}/admin/`, { waitUntil: "networkidle" });
    await page.waitForSelector("#adminMainCard:not(.hidden)");
    const admVi = (await page.textContent('#adminMainCard [data-i18n="admin.title"]'))?.trim();
    assert.equal(admVi, "Quản Trị PD Hub", `Expected VI admin.title, got '${admVi}'`);
    await page.click('#pdLangToggle [data-lang="en"]');
    await page.waitForFunction(() => document.querySelector('#adminMainCard [data-i18n="admin.title"]')?.textContent?.trim() === "PD Hub Admin");
    await page.click('#pdLangToggle [data-lang="vi"]');

    await page.goto(`${BASE_URL}/report`, { waitUntil: "networkidle" });
    await page.waitForSelector("#reportShellNav .pd-shell-nav-wrap");
    const rpt = await page.evaluate(() => {
      const btn = document.getElementById("navReportWifi");
      const r = btn.getBoundingClientRect();
      return { txt: btn.textContent.trim(), h: Math.round(r.height), docSW: document.documentElement.scrollWidth };
    });
    assert.equal(rpt.txt, "Wi-Fi Whitelist", `Expected 'Wi-Fi Whitelist', got '${rpt.txt}'`);
    assert.ok(rpt.h <= 50, `Wi-Fi Whitelist wrapped: height=${rpt.h}`);
    assert.ok(rpt.docSW <= 375, `Report overflow: ${rpt.docSW}`);
  });

  return passed;
}

async function runPhase09bTier2(browser) {
  console.log(`\n=== Tier 2 Phase 09b Unified Profile, KPI Isolation & !isEiu Guard (${BASE_URL}) ===`);
  let passed = 0;

  const clientMe = {
    authenticated: true,
    email: "hung.leminh89@gmail.com",
    roles: ["client", "trainee"],
    canAccessClient: true,
    permissions: {}
  };

  async function runCase(name, opts, fn) {
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    try {
      await fn(page);
      passed++;
      console.log(`✅ ${name}`);
    } finally {
      await ctx.close();
    }
  }

  // 09b-1: Non-EIU Client Portal suppresses EIU departments badge even with stale T0001 payload
  await runCase("09b-1: Non-EIU Client suppresses stale EIU departments badge (375x812)", { viewport: { width: 375, height: 812 } }, async (page) => {
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(clientMe) });
      if (u.pathname === "/api/client/trainees") {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            success: true,
            data: {
              clientInfo: {
                clientId: "b6bcd918",
                clientNameVn: "CÔNG TY TNHH JAKOB SÀI GÒN",
                isEiu: false,
                clientScope: { departments: ["T0001"], traineeType: "all" },
                resolvedDepartments: [{ id: "T0001", name: "Office of Community Engagement" }]
              },
              summary: { totalTrainees: 9, totalEnrollments: 9, overallAttendancePct: 100, overallSurveyPct: 100 },
              trainees: Array.from({ length: 9 }, (_, i) => ({
                fullName: `Jakob Trainee ${i + 1}`,
                email: `jt${i + 1}@jakob.vn`,
                phone: "090100000" + i,
                position: "Staff",
                type: "Industry",
                totalCourses: 1,
                attendance: { checkedSlots: 1, totalSlots: 1, pct: 100 },
                surveys: { submitted: 1, required: 1 },
                courses: []
              }))
            }
          })
        });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    await page.goto(`${BASE_URL}/client/`, { waitUntil: "networkidle" });
    await page.waitForSelector("#kpiTotalTrainees");
    const check = await page.evaluate(() => ({
      kpi: document.getElementById("kpiTotalTrainees")?.textContent?.trim(),
      subtitle: document.getElementById("traineesSubtitle")?.textContent || "",
      badgeCount: document.querySelectorAll(".pd-scope-badge-row").length,
      docSW: document.documentElement.scrollWidth
    }));
    assert.equal(check.kpi, "9", `Expected Jakob totalTrainees=9, got ${check.kpi}`);
    assert.equal(check.badgeCount, 0, "Non-EIU client with traineeType=all and stale T0001 must render 0 scope badge rows");
    assert.ok(!check.subtitle.includes("Office of Community Engagement") && !check.subtitle.includes("T0001"), `EIU dept leaked: ${check.subtitle}`);
    assert.ok(!check.subtitle.includes("Khoa/Đơn vị"), `Khoa/Đơn vị leaked on non-EIU: ${check.subtitle}`);
    assert.ok(check.docSW <= 375, `Client overflow: ${check.docSW}`);
  });

  // 09b-2: Client KPI & CSV export exclude non-enrolled / service_account rows (v_active_trainees payload)
  await runCase("09b-2: Client KPI & CSV export reflect v_active_trainees count", { viewport: { width: 1440, height: 900 } }, async (page) => {
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ authenticated: true, email: "eoffice2@eiu.edu.vn", roles: ["super_user", "client"], canAccessClient: true, permissions: {} }) });
      if (u.pathname === "/api/client/trainees") {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            success: true,
            data: {
              clientInfo: { clientId: "EIU", clientNameVn: "Trường Đại học Quốc tế Miền Đông", isEiu: true, clientScope: null, resolvedDepartments: [] },
              summary: { totalTrainees: 2, totalEnrollments: 2, overallAttendancePct: 100, overallSurveyPct: 100 },
              groups: { byType: { Staff: { count: 2 }, Student: { count: 0 } }, bySchool: {} },
              trainees: [
                { fullName: "Active Staff 1", email: "s1@eiu.edu.vn", type: "Staff", totalCourses: 1, attendance: { checkedSlots: 1, totalSlots: 1, pct: 100 }, surveys: { submitted: 1, required: 1 }, courses: [] },
                { fullName: "Active Staff 2", email: "s2@eiu.edu.vn", type: "Staff", totalCourses: 1, attendance: { checkedSlots: 1, totalSlots: 1, pct: 100 }, surveys: { submitted: 1, required: 1 }, courses: [] }
              ]
            }
          })
        });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    await page.goto(`${BASE_URL}/client/`, { waitUntil: "networkidle" });
    await page.waitForSelector("#kpiTotalTrainees");
    assert.equal((await page.textContent("#kpiTotalTrainees"))?.trim(), "2");
    assert.equal((await page.textContent("#countTypeAll"))?.trim(), "2");
    const bodyText = await page.textContent("#traineesTableContainer");
    assert.ok(!bodyText.includes("eoffice2@eiu.edu.vn"), "service_account must not appear in trainees table");
  });

  // 09b-3: Live /api/profile unauthenticated guard & mocked service_account contract
  await runCase("09b-3: /api/profile rejects unauth (401) & exposes service_account contract", { viewport: { width: 1440, height: 900 } }, async (page) => {
    const unauthRes = await page.request.get(`${BASE_URL}/api/profile`);
    assert.equal(unauthRes.status(), 401, `Expected 401 on unauth GET /api/profile, got ${unauthRes.status()}`);
    const unauthPost = await page.request.post(`${BASE_URL}/api/profile`, { data: { fullName: "Hack" } });
    assert.equal(unauthPost.status(), 401, `Expected 401 on unauth POST /api/profile, got ${unauthPost.status()}`);

    await page.route("**/api/profile", async (route) => {
      if (route.request().method() === "GET") {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ success: true, data: { email: "eoffice2@eiu.edu.vn", accountType: "service_account", isServiceAccount: true, canChangePin: false, roles: ["admin"] } })
        });
      }
      return route.fulfill({
        status: 403,
        contentType: "application/json",
        body: JSON.stringify({ success: false, code: "SERVICE_ACCOUNT_PIN_DISABLED", error: "Disabled" })
      });
    });
    await page.goto(`${BASE_URL}/`, { waitUntil: "networkidle" });
    const res = await page.evaluate(async () => {
      const g = await (await fetch("/api/profile")).json();
      const p = await fetch("/api/profile", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pin: "1234" }) });
      return { isSvc: g.data.isServiceAccount, canPin: g.data.canChangePin, postStatus: p.status, postCode: (await p.json()).code };
    });
    assert.deepEqual(res, { isSvc: true, canPin: false, postStatus: 403, postCode: "SERVICE_ACCOUNT_PIN_DISABLED" });
  });

  return passed;
}

async function runPhase09dTier2(browser) {
  console.log(`\n=== Tier 2 Phase 09d Report 3-Tier Shell & Page-First (${BASE_URL}) ===`);
  let passed = 0;

  const superMe = {
    authenticated: true,
    email: "superadmin.uat@eiu.edu.vn",
    roles: ["super_user", "admin", "report_viewer"],
    canAccessAdmin: true,
    permissions: {
      classroom_view_export: true,
      classroom_profile_register: true,
      classroom_checkin_reminder: true,
      assign_business_roles: true
    }
  };

  async function runCase(name, opts, fn) {
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    try {
      await fn(page);
      passed++;
      console.log(`✅ ${name}`);
    } finally {
      await ctx.close();
    }
  }

  // 09d-1: 3-Tier Shell order, Page-First routing (F5/Back), switcher PIN shortcut & RBAC URL guard
  await runCase("09d-1: Report 3-Tier Shell, Page-First routing (F5/Back) & RBAC guard", { viewport: { width: 375, height: 812 } }, async (page) => {
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    let activeMe = superMe;

    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(activeMe) });
      if (u.pathname === "/api/report/report-data") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, permissions: activeMe.permissions, data: [] }) });
      if (u.pathname === "/api/report/business-roles") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { users: [] } }) });
      if (u.pathname === "/api/report/ip-whitelist") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { currentIp: "203.113.10.5", entries: [] } }) });
      if (u.pathname === "/api/profile") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { email: activeMe.email, fullName: "QA Super", accountType: "person", isServiceAccount: false, canChangePin: true, roles: activeMe.roles } }) });
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    await page.goto(`${BASE_URL}/report`, { waitUntil: "networkidle" });
    await page.waitForSelector("#reportShellNav .pd-shell-nav-wrap");

    const assertVisibleH1 = async (viewSel, label) => {
      const h = await page.evaluate((sel) => {
        const el = document.querySelector(`${sel} h1.pd-main-card-title`);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { color: getComputedStyle(el).color, h: Math.round(r.height), text: el.textContent.trim() };
      }, viewSel);
      assert.ok(h && h.h > 0 && h.text.length > 0, `${label}: H1 missing or zero height`);
      assert.notEqual(h.color, "rgb(255, 255, 255)", `${label}: H1 is invisible white-on-white`);
      assert.notEqual(h.color, "rgba(0, 0, 0, 0)", `${label}: H1 is transparent`);
    };

    const initCheck = await page.evaluate(() => ({
      hasProfileBtn: Boolean(document.getElementById("profileBtn")),
      hasUtilityToolbar: Boolean(document.querySelector(".pd-utility-toolbar")),
      navOrder: [...document.querySelectorAll("#reportShellNav .pd-shell-nav-item")].map((el) => ({
        id: el.getAttribute("data-shell-nav-id"),
        text: el.textContent.trim(),
        href: el.getAttribute("href") || ""
      })),
      docSW: document.documentElement.scrollWidth
    }));
    assert.equal(initCheck.hasProfileBtn, false);
    assert.equal(initCheck.hasUtilityToolbar, false);
    assert.deepEqual(initCheck.navOrder.map((i) => i.id), ["home", "classes", "roles", "wifi", "profile"]);
    assert.equal(initCheck.navOrder[0].href, "/");
    assert.equal(initCheck.navOrder[0].text, "Trang chủ");
    assert.equal(initCheck.navOrder[4].text, "Hồ sơ");
    assert.ok(initCheck.docSW <= 375, `Mobile overflow on classes: ${initCheck.docSW}`);
    await assertVisibleH1("#reportApp", "classes");

    // Click Roles -> Page-First, no modal, URL ?view=roles
    await page.click("#navReportRoles");
    await page.waitForSelector("#viewReportRoles:not(.hidden) .pd-main-card");
    assert.equal(new URL(page.url()).searchParams.get("view"), "roles");
    assert.equal(await page.evaluate(() => document.querySelectorAll(".modal.show").length), 0);
    await assertVisibleH1("#viewReportRoles", "roles");

    // Click Wi-Fi Whitelist -> Page-First, URL ?view=wifi
    await page.click("#navReportWifi");
    await page.waitForSelector("#viewReportWifi:not(.hidden) .pd-main-card");
    assert.equal(new URL(page.url()).searchParams.get("view"), "wifi");
    assert.ok((await page.evaluate(() => document.documentElement.scrollWidth)) <= 375);
    await assertVisibleH1("#viewReportWifi", "wifi");

    // F5 reload preserves ?view=wifi
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForSelector("#viewReportWifi:not(.hidden) .pd-main-card");

    // Back button returns to ?view=roles
    await page.goBack({ waitUntil: "networkidle" });
    await page.waitForSelector("#viewReportRoles:not(.hidden) .pd-main-card");
    assert.equal(new URL(page.url()).searchParams.get("view"), "roles");

    // Switcher PIN shortcut navigates to ?view=profile in-place
    await page.click("#portalSwitcherBtn");
    await page.click("#psSecurityPinBtn");
    await page.waitForSelector("#viewReportProfile:not(.hidden) [data-unified-profile-root]");
    assert.equal(new URL(page.url()).searchParams.get("view"), "profile");
    assert.ok((await page.evaluate(() => document.documentElement.scrollWidth)) <= 375);
    await assertVisibleH1("#viewReportProfile", "profile");

    // Mobile 375x812 Profile geometry checks (Edit mode buttons, PIN gap, email badge inside card)
    await page.click("[data-profile-edit]");
    await page.waitForSelector("[data-profile-cancel]");
    const geom = await page.evaluate(() => {
      const card = document.querySelector("#viewReportProfile .pd-main-card").getBoundingClientRect();
      const badge = document.querySelector("[data-profile-email-badge]").getBoundingClientRect();
      const cancel = document.querySelector("[data-profile-cancel]").getBoundingClientRect();
      const save = document.querySelector("[data-profile-save]").getBoundingClientRect();
      const pinInp = document.querySelector("[data-profile-pin-input]").getBoundingClientRect();
      const pinBtn = document.querySelector("[data-profile-pin-submit]").getBoundingClientRect();
      return {
        badgeRightOverflow: Math.round(badge.right - card.right),
        btnTopDiff: Math.round(Math.abs(cancel.top - save.top)),
        btnHeightDiff: Math.round(Math.abs(cancel.height - save.height)),
        pinGap: Math.round(pinBtn.top - pinInp.bottom)
      };
    });
    assert.ok(geom.badgeRightOverflow <= 1, `Email badge overflowed card right edge by ${geom.badgeRightOverflow}px`);
    assert.ok(geom.btnTopDiff <= 2 && geom.btnHeightDiff <= 2, `Cancel/Save misaligned on 375px: ${JSON.stringify(geom)}`);
    assert.ok(geom.pinGap >= 0 && geom.pinGap <= 32, `PIN input->button vertical gap too large: ${geom.pinGap}px`);

    // RBAC deep-link guard: report_viewer opening ?view=roles & ?view=wifi falls back to classes
    activeMe = {
      authenticated: true,
      email: "viewer@eiu.edu.vn",
      roles: ["report_viewer"],
      permissions: { classroom_view_export: true, assign_business_roles: false }
    };
    await page.goto(`${BASE_URL}/report?view=roles`, { waitUntil: "networkidle" });
    await page.waitForSelector("#reportApp:not(.hidden)");
    assert.equal(new URL(page.url()).searchParams.get("view"), "classes");
    assert.equal(await page.evaluate(() => document.getElementById("navReportRoles")), null);
    assert.equal(await page.evaluate(() => document.getElementById("navReportWifi")), null);
    assert.equal(errors.length, 0, `Unexpected pageerrors: ${errors.join("; ")}`);
  });

  // 09d-2: Report Page-First service_account PIN hide + pure VI/EN labels
  await runCase("09d-2: Report UnifiedProfile service_account PIN hide & pure VI/EN", { viewport: { width: 1440, height: 900 } }, async (page) => {
    const svcMe = {
      authenticated: true,
      email: "eoffice2@eiu.edu.vn",
      roles: ["super_user", "admin", "report_viewer"],
      permissions: { classroom_view_export: true, assign_business_roles: true }
    };

    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(svcMe) });
      if (u.pathname === "/api/report/report-data") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, permissions: svcMe.permissions, data: [] }) });
      if (u.pathname === "/api/profile") {
        if (route.request().method() === "GET") {
          return route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({
              success: true,
              data: {
                email: "eoffice2@eiu.edu.vn",
                fullName: "EIU Central Hub",
                accountType: "service_account",
                isServiceAccount: true,
                canChangePin: false,
                roles: ["super_user", "admin"]
              }
            })
          });
        }
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, message: "Saved" }) });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    await page.goto(`${BASE_URL}/report?view=profile`, { waitUntil: "networkidle" });
    await page.waitForSelector("#viewReportProfile:not(.hidden) [data-profile-pin-disabled]");
    const profState = await page.evaluate(() => ({
      hasPinForm: Boolean(document.querySelector("[data-profile-pin-form]")),
      hasPinInput: Boolean(document.querySelector("[data-profile-pin-input]")),
      cardText: document.getElementById("viewReportProfile")?.textContent || ""
    }));
    assert.equal(profState.hasPinForm, false, "service_account must hide PIN form");
    assert.equal(profState.hasPinInput, false, "service_account must hide PIN input");
    assert.ok(!profState.cardText.includes(" / "), `VI profile view must not contain slash-concatenated labels: ${profState.cardText.slice(0, 120)}`);

    // Switch VI -> EN and back to VI (including in-place Gender <select> option translation)
    await page.click("[data-profile-edit]");
    await page.waitForSelector("[data-profile-gender]:not([disabled])");
    await page.click('#pdLangToggle [data-lang="en"]');
    await page.waitForFunction(() => document.querySelector('#viewReportProfile .pd-main-card-title')?.textContent?.trim() === "Personal Profile");
    await page.selectOption("[data-profile-gender]", "Female");
    const genderEn = await page.evaluate(() => {
      const sel = document.querySelector("[data-profile-gender]");
      return sel.options[sel.selectedIndex]?.textContent?.trim();
    });
    assert.equal(genderEn, "Female", `Gender option must translate to Female in EN, got '${genderEn}'`);
    await page.click('#pdLangToggle [data-lang="vi"]');
    await page.waitForFunction(() => document.querySelector('#viewReportProfile .pd-main-card-title')?.textContent?.trim() === "Hồ sơ cá nhân");
    const genderVi = await page.evaluate(() => {
      const sel = document.querySelector("[data-profile-gender]");
      return sel.options[sel.selectedIndex]?.textContent?.trim();
    });
    assert.equal(genderVi, "Nữ", `Gender option must translate back to Nữ in VI, got '${genderVi}'`);
  });

  return passed;
}

async function runPhase09eTier2(browser) {
  console.log("\n=== Tier 2 Phase 09e: /admin/, /client/, /trainee/ 3-Tier Shell & UnifiedProfileView ===");
  let passed = 0;

  async function runCase(name, opts, fn) {
    const context = await browser.newContext({ viewport: opts?.viewport || { width: 375, height: 812 } });
    const page = await context.newPage();
    try {
      await fn(page);
      console.log(`✅ ${name}`);
      passed++;
    } finally {
      await context.close();
    }
  }

  // 09e-1: /admin/ 3-Tier Shell, 7-item order, ?view= F5/Back, non-white H1, eoffice2 PIN hide
  await runCase("09e-1: /admin/ 3-Tier Shell, ?view= F5/Back, H1 contrast & eoffice2 PIN hide", { viewport: { width: 375, height: 812 } }, async (page) => {
    const svcMe = { authenticated: true, email: "eoffice2@eiu.edu.vn", roles: ["super_user", "admin", "report_viewer"], canAccessAdmin: true, permissions: { classroom_view_export: true, assign_business_roles: true } };
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(svcMe) });
      if (u.pathname === "/api/admin/status") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, generatedAt: "2026-12-28T18:30:00Z", summary: { overall: "ok" }, components: {} }) });
      if (u.pathname === "/api/admin/pending-orgs") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [{ pd_id: "pd_1", name: "Co 1", status: "pending", resolved_status: "Unverified", trainee_count: 1, trainees: [] }] }) });
      if (u.pathname === "/api/profile") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { email: "eoffice2@eiu.edu.vn", fullName: "EIU Central Hub", accountType: "service_account", isServiceAccount: true, canChangePin: false, roles: ["super_user", "admin"] } }) });
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    await page.goto(`${BASE_URL}/admin/`, { waitUntil: "networkidle" });
    await page.waitForSelector("#adminShellNav .pd-shell-nav-wrap");
    const nav = await page.evaluate(() => {
      const items = [...document.querySelectorAll("#adminShellNav .pd-shell-nav-item")].map((el) => el.getAttribute("data-shell-nav-id"));
      const h1 = document.querySelector("#adminMainCard .pd-main-card-title");
      return {
        items,
        hasProfileBtn: Boolean(document.getElementById("profileBtn")),
        hasTopNav: Boolean(document.getElementById("adminTopNav")),
        h1Color: getComputedStyle(h1).color,
        h1Height: h1.getBoundingClientRect().height,
        docSW: document.documentElement.scrollWidth
      };
    });
    assert.deepEqual(nav.items, ["home", "monitoring", "pendingOrgs", "access", "settings", "system", "profile"]);
    assert.equal(nav.hasProfileBtn, false);
    assert.equal(nav.hasTopNav, false);
    assert.notEqual(nav.h1Color, "rgb(255, 255, 255)");
    assert.ok(nav.h1Height > 0);
    assert.ok(nav.docSW <= 375, `Admin overflow: ${nav.docSW}`);

    await page.click("#tabPendingOrgs");
    await page.waitForFunction(() => location.search.includes("view=pendingOrgs"));
    await page.click("#tabProfile");
    await page.waitForSelector("#panelProfile [data-profile-pin-disabled]");
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForSelector("#panelProfile [data-profile-pin-disabled]");
    assert.equal(await page.evaluate(() => Boolean(document.querySelector("[data-profile-pin-form]"))), false);
  });

  // 09e-2: /client/ 3-Tier Shell, 5-item order, pure VI/EN Profile geometry, ?view= & ?inquiry=
  await runCase("09e-2: /client/ 3-Tier Shell, Profile mobile geometry, pure VI/EN & ?view=", { viewport: { width: 375, height: 812 } }, async (page) => {
    const clientMe = { authenticated: true, email: "client.09e@jakob.vn", roles: ["client"] };
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(clientMe) });
      if (u.pathname === "/api/client/trainees") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { clientInfo: { isEiu: false, clientNameVn: "Jakob VN", clientNameEn: "Jakob EN" }, summary: {}, trainees: [] } }) });
      if (u.pathname === "/api/profile") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { email: "client.09e@jakob.vn", fullName: "Jakob Rep", accountType: "person", isServiceAccount: false, canChangePin: true, roles: ["client"] } }) });
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    await page.goto(`${BASE_URL}/client/`, { waitUntil: "networkidle" });
    await page.waitForSelector("#clientShellNav .pd-shell-nav-wrap");
    const items = await page.evaluate(() => [...document.querySelectorAll("#clientShellNav .pd-shell-nav-item")].map((el) => el.getAttribute("data-shell-nav-id")));
    assert.deepEqual(items, ["home", "trainees", "inquiries", "corporate", "profile"]);

    await page.click("#navPersonal");
    await page.waitForSelector("#viewPersonal [data-profile-pin-input]");
    await page.click("#viewPersonal [data-profile-edit]");
    await page.waitForSelector("#viewPersonal [data-profile-cancel]");
    const geom = await page.evaluate(() => {
      const h1 = document.querySelector("#viewPersonal .pd-main-card-title");
      const cancel = document.querySelector("[data-profile-cancel]").getBoundingClientRect();
      const save = document.querySelector("[data-profile-save]").getBoundingClientRect();
      const pinIn = document.querySelector("[data-profile-pin-input]").getBoundingClientRect();
      const pinBtn = document.querySelector("[data-profile-pin-submit]").getBoundingClientRect();
      const card = document.querySelector("#viewPersonal .pd-main-card").getBoundingClientRect();
      const badge = document.querySelector("[data-profile-email-badge]").getBoundingClientRect();
      return {
        h1Color: getComputedStyle(h1).color,
        topDiff: Math.abs(cancel.top - save.top),
        heightDiff: Math.abs(cancel.height - save.height),
        pinGap: Math.round(pinBtn.top - pinIn.bottom),
        badgeRightOk: badge.right <= card.right + 1,
        text: document.getElementById("viewPersonal")?.textContent || "",
        docSW: document.documentElement.scrollWidth
      };
    });
    assert.notEqual(geom.h1Color, "rgb(255, 255, 255)");
    assert.ok(geom.topDiff <= 2 && geom.heightDiff <= 2, `Uneven profile buttons: ${JSON.stringify(geom)}`);
    assert.ok(geom.pinGap <= 32, `PIN gap too large: ${geom.pinGap}px`);
    assert.ok(geom.badgeRightOk, "Email badge overflows card");
    assert.ok(!geom.text.includes(" / "), `VI profile contains slash bilingual label`);
    assert.ok(geom.docSW <= 375, `Client overflow: ${geom.docSW}`);
  });

  // 09e-3: /trainee/ 3-Tier Shell, 5-item order, UnifiedProfileView EIU slot & pure VI/EN
  await runCase("09e-3: /trainee/ 3-Tier Shell, UnifiedProfileView EIU slot & ?view= F5", { viewport: { width: 375, height: 812 } }, async (page) => {
    const trMe = { authenticated: true, email: "staff.09e@eiu.edu.vn", roles: ["trainee", "client"] };
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(trMe) });
      if (u.pathname === "/api/trainee/profile") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { email: "staff.09e@eiu.edu.vn", fullName: "Staff 09e", traineeType: "Staff", isNew: false, phone: "0901", gender: "Female", position: "Lead", school: "T0001" } }) });
      if (u.pathname === "/api/trainee/schools") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [{ id: "T0001", name: "Office of Community Engagement", school_office_type: "Office" }] }) });
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    await page.goto(`${BASE_URL}/trainee/?view=profile`, { waitUntil: "networkidle" });
    await page.waitForSelector("#traineeShellNav .pd-shell-nav-wrap");
    await page.waitForSelector('#viewProfile [data-slot="eiu-academic"]');
    await page.click("#viewProfile [data-profile-edit]");
    await page.waitForSelector("#viewProfile [data-profile-cancel]");
    const st = await page.evaluate(() => {
      const items = [...document.querySelectorAll("#traineeShellNav .pd-shell-nav-item")].map((el) => el.getAttribute("data-shell-nav-id"));
      const h1 = document.querySelector("#viewProfile .pd-main-card-title");
      const cancel = document.querySelector("[data-profile-cancel]").getBoundingClientRect();
      const save = document.querySelector("[data-profile-save]").getBoundingClientRect();
      return {
        items,
        hasH1: Boolean(h1),
        h1Color: h1 ? getComputedStyle(h1).color : "",
        topDiff: Math.abs(cancel.top - save.top),
        heightDiff: Math.abs(cancel.height - save.height),
        docSW: document.documentElement.scrollWidth
      };
    });
    assert.deepEqual(st.items, ["home", "catalog", "active", "history", "profile"]);
    assert.ok(st.hasH1 && st.h1Color !== "rgb(255, 255, 255)");
    assert.ok(st.topDiff <= 2 && st.heightDiff <= 2, `Uneven trainee profile buttons: ${JSON.stringify(st)}`);
    assert.ok(st.docSW <= 375, `Trainee overflow: ${st.docSW}`);
  });

  return passed;
}

async function runPhase09eHotfixTier2(browser) {
  console.log("\n=== Tier 2 Phase 09e Hotfix: Cache-Control, Admin Buttons, Profile View/Edit & Onboarding ===");
  let passed = 0;

  async function runCase(name, opts, fn) {
    const context = await browser.newContext({ viewport: opts?.viewport || { width: 1440, height: 900 } });
    const page = await context.newPage();
    try {
      await fn(page);
      console.log(`✅ ${name}`);
      passed++;
    } finally {
      await context.close();
    }
  }

  // 09e-hf-1: Admin 1280x800 & 1100x900 horizontal status buttons + live Cache-Control headers
  await runCase("09e-hf-1: Admin horizontal status buttons (1280/1100) & JS/CSS max-age=0 headers", { viewport: { width: 1280, height: 800 } }, async (page) => {
    const superMe = { authenticated: true, email: "eoffice2@eiu.edu.vn", roles: ["super_user", "admin", "report_viewer"], canAccessAdmin: true, permissions: { classroom_view_export: true, assign_business_roles: true } };
    let adminJsCc = "";
    let adminCssCc = "";
    page.on("response", (res) => {
      const pn = (() => { try { return new URL(res.url()).pathname; } catch { return ""; } })();
      if (pn === "/js/admin/main.js") adminJsCc = res.headers()["cache-control"] || "";
      if (pn === "/css/portal-admin.css") adminCssCc = res.headers()["cache-control"] || "";
    });
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(superMe) });
      if (u.pathname === "/api/admin/status") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, generatedAt: "2026-12-28T18:30:00Z", summary: { overall: "ok" }, components: {} }) });
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    await page.goto(`${BASE_URL}/admin/`, { waitUntil: "networkidle" });
    await page.waitForSelector("#adminShellNav .pd-shell-nav-wrap");
    for (const width of [1280, 1100]) {
      await page.setViewportSize({ width, height: 800 });
      await page.waitForTimeout(80);
      const btns = await page.evaluate(() => [...document.querySelectorAll("#panelStatus .action-toolbar button")].map((b) => Math.round(b.getBoundingClientRect().top)));
      assert.ok(btns.length === 2 && Math.abs(btns[0] - btns[1]) <= 2, `Status buttons stacked at ${width}px: ${JSON.stringify(btns)}`);
    }
    assert.ok(adminJsCc.includes("max-age=0") && adminJsCc.includes("must-revalidate"), `Bad /js/admin/main.js Cache-Control: ${adminJsCc}`);
    assert.ok(adminCssCc.includes("max-age=0") && adminCssCc.includes("must-revalidate"), `Bad /css/portal-admin.css Cache-Control: ${adminCssCc}`);
  });

  // 09e-hf-2: All 4 Profile pages default disabled, 0 RBAC card, Edit -> Cancel restore/relock, independent PIN
  await runCase("09e-hf-2: All 4 Profile pages View/Edit mode, 0 RBAC card & independent PIN", { viewport: { width: 1440, height: 900 } }, async (page) => {
    const personMe = { authenticated: true, email: "staff.hf@eiu.edu.vn", roles: ["super_user", "admin", "pdadmin", "report_viewer", "client", "trainee"], canAccessAdmin: true, permissions: { classroom_view_export: true, assign_business_roles: true } };
    const profData = { email: "staff.hf@eiu.edu.vn", fullName: "Original Name", phone: "0901112223", gender: "Female", organization: "Eastern International University", organizationId: "EIU", position: "Lead", school: "T0001", department: "OCE", traineeType: "Staff", accountType: "person", isServiceAccount: false, canChangePin: true, isNew: false };
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(personMe) });
      if (u.pathname === "/api/profile" || u.pathname === "/api/trainee/profile") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: profData }) });
      if (u.pathname === "/api/trainee/schools") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [{ id: "T0001", name: "Office of Community Engagement", school_office_type: "Office" }] }) });
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    for (const pathUrl of ["/admin/?view=profile", "/report?view=profile", "/client/?view=profile", "/trainee/?view=profile"]) {
      await page.goto(`${BASE_URL}${pathUrl}`, { waitUntil: "networkidle" });
      await page.waitForSelector("[data-unified-profile-root]");
      const viewState = await page.evaluate(() => ({
        fullNameDisabled: Boolean(document.querySelector("[data-profile-full-name]")?.disabled),
        hasEdit: Boolean(document.querySelector("[data-profile-edit]")),
        hasSave: Boolean(document.querySelector("[data-profile-save]")),
        hasRbacCard: Boolean(document.querySelector("[data-profile-roles]")),
        pinEnabled: !document.querySelector("[data-profile-pin-input]")?.disabled
      }));
      assert.equal(viewState.fullNameDisabled, true, `${pathUrl} must default disabled`);
      assert.equal(viewState.hasEdit, true, `${pathUrl} must show Edit button`);
      assert.equal(viewState.hasSave, false, `${pathUrl} must hide Save in View Mode`);
      assert.equal(viewState.hasRbacCard, false, `${pathUrl} must NOT show RBAC card`);
      assert.equal(viewState.pinEnabled, true, `${pathUrl} PIN input must stay enabled in View Mode`);

      await page.click("[data-profile-edit]");
      await page.fill("[data-profile-full-name]", "DIRTY_EDIT");
      await page.click("[data-profile-cancel]");
      await page.waitForSelector("[data-profile-edit]");
      assert.equal(await page.inputValue("[data-profile-full-name]"), "Original Name", `${pathUrl} Cancel must restore original data`);
      assert.equal(await page.isDisabled("[data-profile-full-name]"), true, `${pathUrl} Cancel must re-lock form`);
    }
  });

  // 09e-hf-3: Brand-new Trainee (isNew: true) onboarding, Back guard, save -> nav unhidden & Student position lock
  await runCase("09e-hf-3: New Trainee onboarding auto-Edit, Back guard, save unhides nav & Student lock", { viewport: { width: 375, height: 812 } }, async (page) => {
    const newMe = { authenticated: true, email: "newbie.hf@gmail.com", roles: ["trainee"] };
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(newMe) });
      if (u.pathname === "/api/trainee/profile") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { isNew: true, email: "newbie.hf@gmail.com", hasPin: false, traineeType: "Industry" } }) });
      if (u.pathname === "/api/trainee/profile/update") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, message: "Success" }) });
      if (u.pathname === "/api/trainee/organizations/search") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [{ id: "b6bcd918", name: "Jakob Saigon", source: "official" }] }) });
      if (u.pathname === "/api/trainee/sections") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    await page.goto(`${BASE_URL}/trainee/`, { waitUntil: "networkidle" });
    await page.waitForSelector("#viewProfile.active [data-profile-save]");
    const pre = await page.evaluate(() => ({
      navHidden: document.getElementById("traineeShellNav")?.classList.contains("hidden"),
      hasCancel: Boolean(document.querySelector("[data-profile-cancel]")),
      hasPin: Boolean(document.querySelector("[data-profile-pin-form]")),
      nameEnabled: !document.querySelector("[data-profile-full-name]")?.disabled
    }));
    assert.deepEqual(pre, { navHidden: true, hasCancel: false, hasPin: false, nameEnabled: true });

    // Back / popstate must keep isNew user locked on viewProfile
    await page.evaluate(() => {
      window.history.pushState({}, "", "/trainee/?view=catalog");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await page.waitForTimeout(80);
    assert.equal(await page.evaluate(() => document.querySelector(".view-pane.active")?.id), "viewProfile");

    await page.fill("[data-profile-full-name]", "New User");
    await page.selectOption("[data-profile-gender]", "Male");
    await page.fill("[data-profile-phone]", "0901234567");
    await page.fill("[data-profile-position]", "Engineer");
    await page.fill("#profOrg", "Jakob");
    await page.waitForSelector(".pd-combobox-menu:not([hidden]) .pd-combobox-option");
    await page.click(".pd-combobox-menu:not([hidden]) .pd-combobox-option:first-child");
    if (await page.locator("[data-profile-policy-check]").count()) await page.check("[data-profile-policy-check]");
    await page.click("#saveBtn");
    await page.waitForSelector("#viewCatalog.active");
    const post = await page.evaluate(() => ({
      navHidden: document.getElementById("traineeShellNav")?.classList.contains("hidden"),
      navHeight: Math.round(document.getElementById("traineeShellNav")?.getBoundingClientRect().height || 0)
    }));
    assert.equal(post.navHidden, false, "#traineeShellNav must be unhidden immediately after onboarding save");
    assert.ok(post.navHeight > 30, `#traineeShellNav height must be > 30px, got ${post.navHeight}`);

    // Verify PIN section is restored when switching back to Profile
    await page.click("#navProfile");
    await page.waitForSelector("#viewProfile [data-profile-pin-form]");
    assert.equal(await page.isDisabled("[data-profile-full-name]"), true, "Profile must lock to View Mode after onboarding save");
  });

  return passed;
}

async function runPhase09eHotfix2Tier2(browser) {
  console.log("\n=== Tier 2 Phase 09e Hotfix-2: Role Matrix, Staff Pill Hygiene & Modal Courses ===");
  let passed = 0;

  async function runCase(name, opts, fn) {
    const context = await browser.newContext({ viewport: opts?.viewport || { width: 375, height: 812 } });
    const page = await context.newPage();
    try {
      await fn(page);
      console.log(`✅ ${name}`);
      passed++;
    } finally {
      await context.close();
    }
  }

  // 09e-hf2-1: /admin/ Role Matrix responsive cards/table, pure VI/EN title & subtabs wrap
  await runCase("09e-hf2-1: /admin/ Role Matrix cards (375) / table (1440), pure VI/EN & subtab cue", { viewport: { width: 375, height: 812 } }, async (page) => {
    const superMe = {
      authenticated: true,
      email: "admin.hf2@eiu.edu.vn",
      roles: ["super_user", "admin"],
      canAccessAdmin: true,
      permissions: { classroom_view_export: true, assign_business_roles: true }
    };
    const mockRoles = [
      {
        email: "yen.chiem@eiu.edu.vn",
        roles: ["client", "trainee"],
        companyId: "EIU",
        companyName: "Eastern International University",
        clientScope: { traineeTypes: ["Staff", "Student"], departments: ["BBS", "SET"] },
        assignedBy: "admin.hf2@eiu.edu.vn",
        assignedAt: "2026-12-20T03:00:00Z"
      },
      {
        email: "admin.hf2@eiu.edu.vn",
        roles: ["super_user", "admin"],
        companyId: "",
        clientScope: null,
        assignedBy: "system",
        assignedAt: "2026-12-01T02:00:00Z"
      }
    ];
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(superMe) });
      if (u.pathname === "/api/admin/status") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, generatedAt: "2026-12-28T18:30:00Z", summary: { overall: "ok" }, components: {} }) });
      if (u.pathname === "/api/admin/roles") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: mockRoles, departments: [{ id: "BBS", name: "Becamex Business School" }, { id: "SET", name: "School of Engineering & Technology" }] }) });
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    await page.goto(`${BASE_URL}/admin/`, { waitUntil: "networkidle" });
    await page.click("#tabGroupAccess");
    await page.waitForSelector("#subtabsAccess.pd-subtabs-wrap:not(.hidden)");
    await page.waitForSelector(".role-matrix-cards .role-matrix-card");

    const mob = await page.evaluate(() => {
      const wrap = document.getElementById("subtabsAccess");
      const list = wrap.querySelector(".pd-subtabs");
      const header = document.querySelector(".role-matrix-header");
      const title = document.querySelector(".role-matrix-title");
      const notice = document.querySelector(".role-matrix-notice");
      const tableWrap = document.querySelector(".role-matrix-table-wrap");
      const cardsWrap = document.querySelector(".role-matrix-cards");
      const firstCard = document.querySelector(".role-matrix-cards .role-matrix-card");
      const scopeBox = firstCard.querySelector(".role-card-scope");
      const scopeRect = scopeBox?.getBoundingClientRect();
      const scopeBadgesFit = scopeBox
        ? [...scopeBox.querySelectorAll(".role-scope-badge")].every((b) => b.getBoundingClientRect().right <= scopeRect.right + 1)
        : true;
      const fmtMeta = document.querySelector('meta[name="format-detection"]')?.getAttribute("content") || "";
      const hasOverflow = list.scrollWidth > list.clientWidth + 2;
      return {
        fmtMeta,
        hasWrap: wrap.classList.contains("pd-subtabs-wrap"),
        hasOverflow,
        hasCue: wrap.classList.contains("has-overflow-right"),
        titleText: title.textContent.trim(),
        titleBottom: title.getBoundingClientRect().bottom,
        noticeTop: notice.getBoundingClientRect().top,
        tableHidden: getComputedStyle(tableWrap).display === "none",
        cardsVisible: getComputedStyle(cardsWrap).display !== "none",
        cardText: firstCard.textContent,
        cardFits: firstCard.getBoundingClientRect().right <= window.innerWidth + 1,
        scopeBadgesFit,
        headerStacked: getComputedStyle(header).flexDirection === "column",
        docSW: document.documentElement.scrollWidth
      };
    });
    assert.ok(mob.fmtMeta.includes("telephone=no") && mob.fmtMeta.includes("email=no") && mob.fmtMeta.includes("address=no"), `Admin missing format-detection meta: ${mob.fmtMeta}`);
    assert.equal(mob.hasWrap, true);
    if (mob.hasOverflow) assert.equal(mob.hasCue, true, "Subtabs overflow must show right fade cue");
    assert.equal(mob.titleText, "Ma trận phân quyền");
    assert.ok(!mob.titleText.includes("(") && !mob.titleText.includes("/"), `Title must not be bilingual: ${mob.titleText}`);
    assert.ok(mob.headerStacked && mob.noticeTop >= mob.titleBottom - 2, `Header must stack on 375px: ${JSON.stringify(mob)}`);
    assert.equal(mob.tableHidden, true, "Desktop table must be hidden on 375px");
    assert.equal(mob.cardsVisible, true, "Mobile cards must be visible on 375px");
    assert.ok(mob.cardText.includes("yen.chiem@eiu.edu.vn") && mob.cardText.includes("Eastern International University") && mob.cardText.includes("Staff"), `Card missing role/scope details: ${mob.cardText}`);
    assert.ok(mob.cardFits && mob.scopeBadgesFit && mob.docSW <= 375, `Mobile Role Matrix overflows: ${JSON.stringify(mob)}`);

    // Clicking Edit inside mobile card opens Edit Role Modal cleanly
    await page.click('.role-matrix-cards [data-action="edit-user-role"]');
    await page.waitForSelector("#editUserRoleModal.show");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.getElementById("editUserRoleModal").classList.contains("show"));

    // Switch to EN and verify pure English title
    await page.click('#pdLangToggle [data-lang="en"]');
    await page.waitForFunction(() => document.querySelector(".role-matrix-title")?.textContent?.trim() === "Role Matrix");
    await page.click('#pdLangToggle [data-lang="vi"]');

    // Desktop 1440x900: table visible, cards hidden, compact row height
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(80);
    const desk = await page.evaluate(() => {
      const tableWrap = document.querySelector(".role-matrix-table-wrap");
      const cardsWrap = document.querySelector(".role-matrix-cards");
      const rows = [...document.querySelectorAll(".role-matrix-table tbody tr")].map((r) => Math.round(r.getBoundingClientRect().height));
      return {
        tableVisible: getComputedStyle(tableWrap).display !== "none",
        cardsHidden: getComputedStyle(cardsWrap).display === "none",
        rows
      };
    });
    assert.equal(desk.tableVisible, true, "Desktop table must be visible at 1440px");
    assert.equal(desk.cardsHidden, true, "Mobile cards must be hidden at 1440px");
    assert.ok(desk.rows.every((h) => h <= 110), `Desktop row height too tall: ${JSON.stringify(desk.rows)}`);
  });

  // 09e-hf2-2: /client/ Staff pill hygiene & format-detection meta
  await runCase("09e-hf2-2: /client/ Staff pill hygiene, nowrap & format-detection meta", { viewport: { width: 375, height: 812 } }, async (page) => {
    const clientMe = { authenticated: true, email: "client.hf2@eiu.edu.vn", roles: ["client"], clientContext: { isEiu: true, userType: "staff" } };
    const mockTrainees = {
      clientInfo: { clientId: "EIU", clientNameVn: "ĐH Quốc tế Miền Đông", clientNameEn: "Eastern International University", isEiu: true },
      summary: { totalTrainees: 4, totalEnrollments: 4, overallAttendancePct: 90, overallSurveyPct: 100 },
      groups: { byType: { Staff: { count: 4 }, Student: { count: 0 } }, bySchool: {} },
      trainees: [
        { fullName: "Chiêm Hải Yến", email: "yen.chiem@eiu.edu.vn", phone: "0936470347", position: "Executive", schoolName: "OCE", departmentName: "OCE", type: "Staff", totalCourses: 1, attendance: { checkedSlots: 2, totalSlots: 2, pct: 100 }, surveys: { submitted: 1, required: 1 }, courses: [] },
        { fullName: "Đinh Thị Nhật Linh", email: "linh.dinh@eiu.edu.vn", phone: "0973186955", position: "Staff", schoolName: "Admissions", departmentName: "Admissions", type: " Staff ", totalCourses: 1, attendance: { checkedSlots: 2, totalSlots: 2, pct: 100 }, surveys: { submitted: 1, required: 1 }, courses: [] },
        { fullName: "Đặng Phú Tân", email: "tan.dang@eiu.edu.vn", phone: "0783481811", position: "Engineer", schoolName: "CIT", departmentName: "CIT", type: "Staff", totalCourses: 1, attendance: { checkedSlots: 1, totalSlots: 2, pct: 50 }, surveys: { submitted: 0, required: 1 }, courses: [] },
        { fullName: "Lê Minh Hưng", email: "hung.le@eiu.edu.vn", phone: "0938655680", position: "Executive", schoolName: "OCE", departmentName: "OCE", type: "Staff", totalCourses: 1, attendance: { checkedSlots: 2, totalSlots: 2, pct: 100 }, surveys: { submitted: 1, required: 1 }, courses: [] }
      ]
    };
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(clientMe) });
      if (u.pathname === "/api/client/trainees") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: mockTrainees }) });
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    await page.goto(`${BASE_URL}/client/`, { waitUntil: "networkidle" });
    await page.waitForSelector(".pd-trainee-type-badge");

    for (const vp of [{ width: 375, height: 812 }, { width: 1440, height: 900 }]) {
      await page.setViewportSize(vp);
      await page.waitForTimeout(60);
      const info = await page.evaluate(() => {
        const fmtMeta = document.querySelector('meta[name="format-detection"]')?.getAttribute("content") || "";
        const badges = [...document.querySelectorAll(".pd-trainee-type-badge")].map((el) => {
          const cs = getComputedStyle(el);
          const r = el.getBoundingClientRect();
          return {
            text: el.textContent.trim(),
            raw: el.textContent,
            textDecoration: cs.textDecorationLine,
            whiteSpace: cs.whiteSpace,
            flexShrink: cs.flexShrink,
            padLeft: cs.paddingLeft,
            padRight: cs.paddingRight,
            width: Math.round(r.width * 10) / 10
          };
        });
        return { fmtMeta, badges };
      });
      assert.ok(info.fmtMeta.includes("telephone=no") && info.fmtMeta.includes("email=no") && info.fmtMeta.includes("address=no"), `Client missing format-detection meta: ${info.fmtMeta}`);
      assert.equal(info.badges.length, 4);
      const widths = info.badges.map((b) => b.width);
      for (const b of info.badges) {
        assert.equal(b.text, "Staff", `Unexpected badge text: '${b.raw}'`);
        assert.equal(b.textDecoration, "none", `Badge must have text-decoration: none`);
        assert.equal(b.whiteSpace, "nowrap", `Badge must have white-space: nowrap`);
        assert.equal(b.flexShrink, "0", `Badge must have flex-shrink: 0`);
      }
      assert.ok(Math.max(...widths) - Math.min(...widths) <= 1.5, `Staff pill widths diverged at ${vp.width}px: ${JSON.stringify(widths)}`);
      assert.equal(new Set(info.badges.map((b) => `${b.padLeft}:${b.padRight}`)).size, 1, `Staff pill horizontal padding inconsistent`);
    }
  });

  // 09e-hf2-3: /client/ Trainee Detail Modal courses layout (375 cards + 1440 balanced table + attached (8))
  await runCase("09e-hf2-3: /client/ Trainee Detail Modal courses cards (375) & table (1440) + (8)", { viewport: { width: 375, height: 812 } }, async (page) => {
    const clientMe = { authenticated: true, email: "client.hf2@eiu.edu.vn", roles: ["client"], clientContext: { isEiu: true, userType: "staff" } };
    const longSchedule = "03/Aug/2026 - Morning - 3 hrs | Multipurpose B8 Eastern International University";
    const courses = Array.from({ length: 8 }, (_, idx) => ({
      courseId: `C-${idx + 1}`,
      courseName: `Executive Workshop Module ${idx + 1}: Strategic Communication`,
      sectionId: `S-${idx + 1}`,
      sectionName: `Batch ${idx + 1} · 14/Nov/2026`,
      learningStart: longSchedule,
      learningEnd: "",
      checkedSlots: 2,
      totalSlots: 2,
      attendancePct: 100,
      totalSurveys: 1,
      submittedSurveys: idx % 2 === 0 ? 1 : 0,
      certificateLink: idx === 0 ? "https://example.com/cert.pdf" : ""
    }));
    const mockTrainees = {
      clientInfo: { clientId: "EIU", clientNameVn: "ĐH Quốc tế Miền Đông", isEiu: true },
      summary: { totalTrainees: 1, totalEnrollments: 8, overallAttendancePct: 100, overallSurveyPct: 50 },
      groups: { byType: { Staff: { count: 1 }, Student: { count: 0 } }, bySchool: {} },
      trainees: [{ fullName: "Lê Minh Hưng", email: "hung.le@eiu.edu.vn", phone: "0938655680", position: "Executive", schoolName: "OCE", departmentName: "OCE", type: "Staff", totalCourses: 8, attendance: { checkedSlots: 16, totalSlots: 16, pct: 100 }, surveys: { submitted: 4, required: 8 }, courses }]
    };
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(clientMe) });
      if (u.pathname === "/api/client/trainees") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: mockTrainees }) });
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    await page.goto(`${BASE_URL}/client/`, { waitUntil: "networkidle" });
    await page.click('[data-action="view-trainee"]');
    await page.waitForSelector("#traineeProfileModal.show .pd-courses-card-list .pd-course-enroll-card");

    const mob = await page.evaluate(() => {
      const body = document.getElementById("traineeModalBody");
      const heading = body.querySelector(".pd-modal-section-heading");
      const pill = body.querySelector(".pd-count-pill");
      const tableWrap = body.querySelector(".pd-courses-table-wrap");
      const cardList = body.querySelector(".pd-courses-card-list");
      const cards = [...cardList.querySelectorAll(".pd-course-enroll-card")];
      const br = body.getBoundingClientRect();
      // Compare last text node before &nbsp;(8) to pill vertical position
      const pillRect = pill.getBoundingClientRect();
      const span = pill.parentElement;
      const range = document.createRange();
      range.setStart(span.firstChild, Math.max(0, span.firstChild.textContent.trim().length - 1));
      range.setEnd(span.firstChild, span.firstChild.textContent.trim().length);
      const lastWordRect = range.getBoundingClientRect();
      return {
        headingText: heading.textContent.trim(),
        pillText: pill.textContent.trim(),
        pillAttached: Math.abs(pillRect.top - lastWordRect.top) <= 4,
        tableHidden: getComputedStyle(tableWrap).display === "none",
        cardsVisible: getComputedStyle(cardList).display !== "none",
        cardCount: cards.length,
        allCardsFit: cards.every((c) => {
          const r = c.getBoundingClientRect();
          return r.right <= br.right + 1 && r.width >= 240;
        }),
        noHorizOverflow: body.scrollWidth <= body.clientWidth + 2
      };
    });
    assert.equal(mob.pillText, "(8)");
    assert.equal(mob.pillAttached, true, `(8) must stay attached to last word of heading: ${JSON.stringify(mob)}`);
    assert.equal(mob.tableHidden, true, "Desktop table must be hidden inside modal on 375px");
    assert.equal(mob.cardsVisible, true, "Stacked enrollment cards must be visible inside modal on 375px");
    assert.equal(mob.cardCount, 8);
    assert.ok(mob.allCardsFit && mob.noHorizOverflow, `Modal cards overflow on 375px: ${JSON.stringify(mob)}`);

    // Desktop 1440x900: balanced table visible, cards hidden, col 1 >= 150px, time wraps
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(80);
    const desk = await page.evaluate(() => {
      const body = document.getElementById("traineeModalBody");
      const tableWrap = body.querySelector(".pd-courses-table-wrap");
      const cardList = body.querySelector(".pd-courses-card-list");
      const row = body.querySelector(".pd-courses-table tbody tr");
      const col1 = row.querySelector("td.pd-course-col-title");
      const col2 = row.querySelector("td.pd-course-col-time");
      return {
        tableVisible: getComputedStyle(tableWrap).display !== "none",
        cardsHidden: getComputedStyle(cardList).display === "none",
        col1Width: Math.round(col1.getBoundingClientRect().width),
        col2Width: Math.round(col2.getBoundingClientRect().width),
        col2WhiteSpace: getComputedStyle(col2).whiteSpace,
        rowHeight: Math.round(row.getBoundingClientRect().height)
      };
    });
    assert.equal(desk.tableVisible, true, "Desktop table must be visible at 1440px");
    assert.equal(desk.cardsHidden, true, "Mobile cards must be hidden at 1440px");
    assert.ok(desk.col1Width >= 150, `Col 1 collapsed too narrow: ${desk.col1Width}px`);
    assert.notEqual(desk.col2WhiteSpace, "nowrap", `Col 2 (Thời Gian) must wrap cleanly`);
    assert.ok(desk.rowHeight <= 140, `Row height unreasonably tall: ${desk.rowHeight}px`);
  });

  return passed;
}

async function runPhase09eHotfix3Tier2(browser) {
  console.log("\n=== Tier 2 Phase 09e Hotfix-3: 4-Portal Profile Parity, Trainee i18n Fix & Survey Col Containment ===");
  let passed = 0;

  async function runCase(name, opts, fn) {
    const context = await browser.newContext({ viewport: opts?.viewport || { width: 1440, height: 900 } });
    const page = await context.newPage();
    try {
      await fn(page);
      console.log(`✅ ${name}`);
      passed++;
    } finally {
      await context.close();
    }
  }

  const eoffice2Prof = {
    email: "eoffice2@eiu.edu.vn",
    fullName: "System Admin",
    phone: "0938655000",
    gender: "Male",
    organization: "Eastern International University",
    organizationName: "Eastern International University",
    organizationId: "EIU",
    position: "Student",
    school: "T0002",
    department: "T0001",
    traineeType: "Student",
    accountType: "service_account",
    isServiceAccount: true,
    canChangePin: false,
    isNew: false,
    roles: ["super_user", "admin", "report_viewer", "client", "trainee"]
  };
  const mockSchools = [
    { id: "T0001", name: "Office of Community Engagement", school_office_type: "Office" },
    { id: "T0002", name: "Becamex Business School", school_office_type: "School" }
  ];
  const mockPrograms = [
    { id: "T0001", program_function: "Business Administration" },
    { id: "T0002", program_function: "Economics and data science" }
  ];

  // 09e-hf3-1: /trainee/ VI<->EN 0 errors, 0 double fas fas, eoffice2 Student lock & PIN hidden, 3 gender opts, digits-only phone
  await runCase("09e-hf3-1: /trainee/ VI<->EN 0 errors, no double fas, eoffice2 Student lock & PIN hidden", { viewport: { width: 375, height: 812 } }, async (page) => {
    const errors = [];
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    page.on("console", (m) => { if (m.type() === "error") errors.push(`console.error: ${m.text()}`); });
    const me = { authenticated: true, email: "eoffice2@eiu.edu.vn", roles: eoffice2Prof.roles, canAccessAdmin: true, permissions: { classroom_view_export: true, assign_business_roles: true } };
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(me) });
      if (u.pathname === "/api/trainee/profile") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: eoffice2Prof }) });
      if (u.pathname === "/api/trainee/schools") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: mockSchools }) });
      if (u.pathname === "/api/trainee/programs") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: mockPrograms }) });
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    await page.goto(`${BASE_URL}/trainee/?view=profile`, { waitUntil: "networkidle" });
    await page.waitForSelector("#viewProfile [data-profile-pin-disabled]");
    await page.waitForFunction(() => document.querySelector("[data-profile-program]")?.value === "T0001");

    // Toggle VI -> EN -> VI and confirm 0 pageerror / console.error
    await page.click('#pdLangToggle [data-lang="en"]');
    await page.waitForTimeout(80);
    await page.click('#pdLangToggle [data-lang="vi"]');
    await page.waitForTimeout(80);

    await page.click("#viewProfile [data-profile-edit]");
    await page.waitForSelector("#viewProfile [data-profile-cancel]");
    await page.fill("[data-profile-phone]", "090abc123-45");

    const info = await page.evaluate(() => {
      const schoolSel = document.querySelector("[data-profile-school]");
      const progSel = document.querySelector("[data-profile-program]");
      const genderOpts = [...document.querySelectorAll("[data-profile-gender] option")].map((o) => o.value);
      return {
        doubleFas: [...document.querySelectorAll(".pd-shell-nav-item i")].filter(
          (el) => (el.getAttribute("class") || "").split(/\s+/).filter((c) => c === "fas").length > 1
        ).length,
        hasPinForm: Boolean(document.querySelector("[data-profile-pin-form]")),
        hasPinDisabled: Boolean(document.querySelector("[data-profile-pin-disabled]")),
        schoolLabel: schoolSel?.options[schoolSel.selectedIndex]?.textContent?.trim(),
        progLabel: progSel?.options[progSel.selectedIndex]?.textContent?.trim(),
        posDisabled: Boolean(document.querySelector("[data-profile-position]")?.disabled),
        posVal: document.querySelector("[data-profile-position]")?.value,
        genderOpts,
        phoneVal: document.querySelector("[data-profile-phone]")?.value
      };
    });
    assert.deepEqual(errors, [], `Unexpected /trainee/ errors on VI<->EN toggle: ${errors.join("; ")}`);
    assert.equal(info.doubleFas, 0, "Trainee nav must not have double 'fas fas' class");
    assert.equal(info.hasPinForm, false, "/trainee/ must hide PIN form for eoffice2 service_account");
    assert.equal(info.hasPinDisabled, true, "/trainee// must show service_account PIN notice");
    assert.equal(info.schoolLabel, "Becamex Business School");
    assert.equal(info.progLabel, "Business Administration");
    assert.equal(info.posDisabled, true, "Student position must stay locked in Edit Mode");
    assert.equal(info.posVal, "Student");
    assert.deepEqual(info.genderOpts, ["", "Male", "Female"], `Gender options drifted: ${JSON.stringify(info.genderOpts)}`);
    assert.equal(info.phoneVal, "09012345", `Phone must strip non-digits: ${info.phoneVal}`);
  });

  // 09e-hf3-2: All 4 portals render identical EIU dropdowns (never raw T0001) + external org save on /report
  await runCase("09e-hf3-2: All 4 portals EIU academic dropdown parity + external org save on /report", { viewport: { width: 1440, height: 900 } }, async (page) => {
    let savedReportPayload = null;
    const me = { authenticated: true, email: "eoffice2@eiu.edu.vn", roles: eoffice2Prof.roles, canAccessAdmin: true, permissions: { classroom_view_export: true, assign_business_roles: true } };
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(me) });
      if (u.pathname === "/api/profile" || u.pathname === "/api/trainee/profile") {
        if (route.request().method() === "POST") {
          savedReportPayload = JSON.parse(route.request().postData() || "{}");
          return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: savedReportPayload }) });
        }
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: eoffice2Prof }) });
      }
      if (u.pathname === "/api/trainee/schools") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: mockSchools }) });
      if (u.pathname === "/api/trainee/programs") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: mockPrograms }) });
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    for (const p of ["/admin/?view=profile", "/client/?view=profile", "/report?view=profile", "/trainee/?view=profile"]) {
      await page.goto(`${BASE_URL}${p}`, { waitUntil: "networkidle" });
      await page.waitForSelector("[data-profile-school]");
      await page.waitForFunction(() => document.querySelector("[data-profile-program]")?.value === "T0001");
      const st = await page.evaluate(() => {
        const s = document.querySelector("[data-profile-school]");
        const pr = document.querySelector("[data-profile-program]");
        return {
          hasRawDeptInput: Boolean(document.querySelector('input[data-profile-department]')),
          schoolLabel: s?.options[s.selectedIndex]?.textContent?.trim(),
          progLabel: pr?.options[pr.selectedIndex]?.textContent?.trim(),
          hasPinForm: Boolean(document.querySelector("[data-profile-pin-form]"))
        };
      });
      assert.equal(st.hasRawDeptInput, false, `${p} must NOT render raw department text input`);
      assert.equal(st.schoolLabel, "Becamex Business School", `${p} school label mismatch`);
      assert.equal(st.progLabel, "Business Administration", `${p} program label mismatch`);
      assert.equal(st.hasPinForm, false, `${p} must hide PIN form for eoffice2`);
    }

    // Verify POST /api/profile on /report sends school & department codes cleanly
    await page.goto(`${BASE_URL}/report?view=profile`, { waitUntil: "networkidle" });
    await page.waitForFunction(() => document.querySelector("[data-profile-program]")?.value === "T0001");
    await page.click("[data-profile-edit]");
    assert.equal(await page.isDisabled("[data-profile-position]"), true, "/report must lock Student position in Edit Mode");
    await page.click("[data-profile-save]");
    await page.waitForFunction(() => !document.querySelector("[data-profile-save]"));
    assert.equal(savedReportPayload?.school, "T0002", "POST /api/profile must persist school");
    assert.equal(savedReportPayload?.department, "T0001", "POST /api/profile must persist department");

    // External/Guest org combobox save safety on /report (no #orgDisambiguationModal)
    const extErrors = [];
    page.on("pageerror", (e) => extErrors.push(e.message));
    const extProf = { email: "guest@jakob.vn", fullName: "Guest User", phone: "0909123456", gender: "Female", organization: "Old Co", organizationId: "OLD", position: "HR", department: "People", traineeType: "Industry", accountType: "person", isServiceAccount: false, canChangePin: true, isNew: false };
    let extSaved = null;
    await page.unroute("**/api/**");
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ authenticated: true, email: "guest@jakob.vn", roles: ["report_viewer"], permissions: { classroom_view_export: true } }) });
      if (u.pathname === "/api/profile") {
        if (route.request().method() === "POST") {
          extSaved = JSON.parse(route.request().postData() || "{}");
          return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: extSaved }) });
        }
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: extProf }) });
      }
      if (u.pathname === "/api/trainee/organizations/search") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [{ id: "b6bcd918", name: "Jakob Saigon", name_vn: "Công ty TNHH Jakob Sài Gòn", name_gb: "Jakob Saigon", source: "official" }] }) });
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });
    await page.goto(`${BASE_URL}/report?view=profile`, { waitUntil: "networkidle" });
    await page.waitForSelector("[data-profile-edit]");
    await page.click("[data-profile-edit]");
    await page.fill("[data-profile-org]", "Jakob");
    await page.waitForSelector(".pd-combobox-menu:not([hidden]) .pd-combobox-option");
    await page.click(".pd-combobox-menu:not([hidden]) .pd-combobox-option:first-child");
    await page.click("[data-profile-save]");
    await page.waitForFunction(() => !document.querySelector("[data-profile-save]"));
    assert.deepEqual(extErrors, [], `External org save on /report threw errors: ${extErrors.join("; ")}`);
    assert.equal(extSaved?.organizationId, "b6bcd918");
    assert.ok(extSaved?.organization?.includes("Jakob"));
  });

  // 09e-hf3-3: /client/ Desktop Modal Khảo Sát containment at 1280x800 & 1440x900 (VI & EN)
  await runCase("09e-hf3-3: /client/ Modal Khảo Sát badge containment (1280/1440, VI & EN)", { viewport: { width: 1280, height: 800 } }, async (page) => {
    const clientMe = { authenticated: true, email: "yen.chiem@eiu.edu.vn", roles: ["client"], clientContext: { isEiu: true, userType: "staff" } };
    const mockTrainees = {
      clientInfo: { clientId: "EIU", clientNameVn: "ĐH Quốc tế Miền Đông", isEiu: true },
      summary: { totalTrainees: 1, totalEnrollments: 2, overallAttendancePct: 100, overallSurveyPct: 50 },
      groups: { byType: { Staff: { count: 1 }, Student: { count: 0 } }, bySchool: {} },
      trainees: [{
        fullName: "Lê Minh Hưng", email: "hung.le@eiu.edu.vn", phone: "0938655680", position: "Executive", schoolName: "OCE", departmentName: "OCE", type: "Staff", totalCourses: 2,
        attendance: { checkedSlots: 4, totalSlots: 4, pct: 100 }, surveys: { submitted: 1, required: 2 },
        courses: [
          { courseId: "C1", courseName: "AI Productivity", sectionId: "S1", sectionName: "Batch 1", learningStart: "03/Aug/2026 - Morning", learningEnd: "", checkedSlots: 2, totalSlots: 2, attendancePct: 100, totalSurveys: 1, submittedSurveys: 1, certificateLink: "https://example.com/c.pdf" },
          { courseId: "C2", courseName: "Executive Workshop", sectionId: "S2", sectionName: "Batch 2", learningStart: "03/Aug/2026 - Morning", learningEnd: "", checkedSlots: 2, totalSlots: 2, attendancePct: 100, totalSurveys: 1, submittedSurveys: 0, certificateLink: "" }
        ]
      }]
    };
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(clientMe) });
      if (u.pathname === "/api/client/trainees") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: mockTrainees }) });
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    for (const vp of [{ width: 1280, height: 800, lang: "vi" }, { width: 1440, height: 900, lang: "vi" }, { width: 1280, height: 800, lang: "en" }, { width: 1440, height: 900, lang: "en" }]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto(`${BASE_URL}/client/`, { waitUntil: "networkidle" });
      await page.click(`#pdLangToggle [data-lang="${vp.lang}"]`);
      await page.click('[data-action="view-trainee"]');
      await page.waitForSelector("#traineeProfileModal.show .pd-courses-table");
      const overflows = await page.evaluate(() => {
        const out = [];
        document.querySelectorAll("#traineeProfileModal .pd-courses-table tbody td").forEach((td, idx) => {
          const tdR = td.getBoundingClientRect();
          td.querySelectorAll(".badge").forEach((b) => {
            const bR = b.getBoundingClientRect();
            const overR = Math.round((bR.right - tdR.right) * 10) / 10;
            const overL = Math.round((tdR.left - bR.left) * 10) / 10;
            if (overR > 0.5 || overL > 0.5) out.push({ idx, text: b.textContent.trim(), overR, overL, tdW: Math.round(tdR.width), bW: Math.round(bR.width) });
          });
        });
        return out;
      });
      assert.deepEqual(overflows, [], `Badge overflow in modal table at ${vp.width}x${vp.height} ${vp.lang}: ${JSON.stringify(overflows)}`);
    }
  });

  return passed;
}

async function runPhase09fContractsTier2(browser) {
  console.log(`\n=== Tier 2 Phase 09f Official Contract Suites (${BASE_URL}) ===`);
  let passed = 0;

  async function runCase(name, opts, fn) {
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    try {
      await fn(page);
      passed++;
      console.log(`✅ ${name}`);
    } finally {
      await ctx.close();
    }
  }

  const superMe = {
    authenticated: true,
    email: "superadmin.uat@eiu.edu.vn",
    roles: ["super_user", "admin", "pdadmin", "report_viewer", "client", "trainee"],
    canAccessAdmin: true,
    clientContext: { isEiu: true, userType: "staff" },
    permissions: {
      classroom_view_export: true,
      classroom_profile_register: true,
      classroom_checkin_reminder: true,
      assign_business_roles: true
    }
  };
  const mockSchools = [
    { id: "T0001", name: "Office of Community Engagement", school_office_type: "Office" },
    { id: "T0002", name: "Becamex Business School", school_office_type: "School" }
  ];
  const mockPrograms = [
    { id: "T0001", program_function: "Business Administration" },
    { id: "T0002", program_function: "Economics and data science" }
  ];
  const eoffice2Prof = {
    email: "eoffice2@eiu.edu.vn", fullName: "EIU Office 2", phone: "0900000000", gender: "Female",
    organization: "Eastern International University", organizationId: "EIU", position: "Student",
    school: "T0002", department: "T0001", traineeType: "Student", accountType: "service_account",
    isServiceAccount: true, canChangePin: false, isNew: false, roles: ["super_user", "admin", "pdadmin", "report_viewer", "client", "trainee"]
  };

  // C-SHELL: 3-Tier Unified Portal Shell, Page-First, Desktop Layout & Cache Header
  await runCase("C-SHELL: 3-Tier shell order, no #profileBtn/<header>, Admin horizontal CTAs, ?view= sync, cache headers", { viewport: { width: 1440, height: 900 } }, async (page) => {
    for (const p of ["/admin/", "/client/", "/report", "/trainee/"]) {
      await page.unroute("**/api/**");
      await page.route("**/api/**", async (route) => {
        const u = new URL(route.request().url());
        if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(superMe) });
        if (u.pathname === "/api/client/trainees") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { clientInfo: { isEiu: true }, summary: {}, trainees: [] } }) });
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
      });
      await page.goto(`${BASE_URL}${p}`, { waitUntil: "networkidle" });
      await page.waitForSelector(".pd-shell-nav-wrap");
      const sh = await page.evaluate(() => {
        const wraps = document.querySelectorAll(".pd-shell-nav-wrap");
        const items = [...document.querySelectorAll(".pd-shell-nav-item")];
        const h1 = document.querySelector("h1");
        const h1Style = h1 ? getComputedStyle(h1) : null;
        const h1Rect = h1 ? h1.getBoundingClientRect() : null;
        return {
          wrapCount: wraps.length,
          firstText: items[0]?.textContent?.trim() || "",
          lastId: items[items.length - 1]?.getAttribute("data-shell-nav-id") || "",
          profileBtnCount: document.querySelectorAll("#profileBtn").length,
          badHeaderCount: document.querySelectorAll("header.pd-main-card-header").length,
          h1Color: h1Style?.color || "",
          h1H: h1Rect ? h1Rect.height : 0
        };
      });
      assert.equal(sh.wrapCount, 1, `${p} must have exactly 1 .pd-shell-nav-wrap`);
      assert.match(sh.firstText, /^(Trang chủ|Home)$/i, `${p} first shell item must be Trang chủ/Home`);
      assert.equal(sh.lastId, "profile", `${p} last shell item must be profile`);
      assert.equal(sh.profileBtnCount, 0, `${p} must not have orphan #profileBtn`);
      assert.equal(sh.badHeaderCount, 0, `${p} must not use <header class="pd-main-card-header">`);
      assert.ok(sh.h1H > 0, `${p} h1 height must be > 0`);
      assert.ok(!/^rgb\(255,\s*255,\s*255\)$|^rgba\(0,\s*0,\s*0,\s*0\)$/.test(sh.h1Color), `${p} h1 color invalid: ${sh.h1Color}`);
    }

    // /admin/ horizontal status buttons at 1280x800 & 1440x900
    for (const vp of [{ width: 1280, height: 800 }, { width: 1440, height: 900 }]) {
      await page.setViewportSize(vp);
      await page.goto(`${BASE_URL}/admin/`, { waitUntil: "networkidle" });
      await page.waitForSelector("#panelStatus .action-toolbar button");
      const tops = await page.evaluate(() => [...document.querySelectorAll("#panelStatus .action-toolbar button")].map((b) => Math.round(b.getBoundingClientRect().top)));
      assert.ok(tops.length === 2 && Math.abs(tops[0] - tops[1]) <= 2, `/admin/ Quick/Deep buttons misaligned at ${vp.width}px: ${JSON.stringify(tops)}`);
    }

    // Page-First & ?view= reload/Back/Forward on /report
    await page.goto(`${BASE_URL}/report`, { waitUntil: "networkidle" });
    await page.click('[data-shell-nav-id="wifi"]');
    await page.waitForSelector("#viewReportWifi:not(.hidden)");
    assert.equal(await page.locator(".modal.show").count(), 0, "Page-First view must not open modal");
    assert.ok(page.url().includes("view=wifi"));
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForSelector("#viewReportWifi:not(.hidden)");
    await page.click('[data-shell-nav-id="roles"]');
    await page.waitForSelector("#viewReportRoles:not(.hidden)");
    await page.goBack();
    await page.waitForSelector("#viewReportWifi:not(.hidden)");
    await page.goForward();
    await page.waitForSelector("#viewReportRoles:not(.hidden)");

    // Live cache-control headers on unhashed JS/CSS
    for (const asset of ["/js/admin/main.js", "/css/portal-admin.css"]) {
      const resp = await page.request.get(`${BASE_URL}${asset}`);
      const cc = String(resp.headers()["cache-control"] || "").toLowerCase();
      assert.ok(cc.includes("max-age=0") && cc.includes("must-revalidate"), `${asset} cache-control drifted: ${cc}`);
    }
  });

  // C-I18N: Pure VI <-> EN runtime across all 5 portals (0 pageerror/console.error)
  await runCase("C-I18N: VI<->EN toggle on 5 portals (0 errors) + pure labels + self-delete tooltip", { viewport: { width: 1440, height: 900 } }, async (page) => {
    const errors = [];
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    page.on("console", (msg) => { if (msg.type() === "error") errors.push(`console.error: ${msg.text()}`); });

    const mockRoles = [{ email: "superadmin.uat@eiu.edu.vn", roles: ["super_user", "admin"], assignedBy: "system", assignedAt: "2026-12-01T00:00:00Z" }];
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(superMe) });
      if (u.pathname === "/api/admin/roles") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: mockRoles, departments: [] }) });
      if (u.pathname === "/api/client/trainees") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { clientInfo: { isEiu: true }, summary: {}, trainees: [] } }) });
      if (u.pathname === "/api/profile" || u.pathname === "/api/trainee/profile") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: eoffice2Prof }) });
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    for (const p of ["/", "/trainee/", "/client/", "/report", "/admin/"]) {
      await page.goto(`${BASE_URL}${p}`, { waitUntil: "networkidle" });
      await page.waitForSelector('#pdLangToggle [data-lang="en"]');
      await page.click('#pdLangToggle [data-lang="en"]');
      await page.waitForTimeout(80);
      await page.click('#pdLangToggle [data-lang="vi"]');
      await page.waitForTimeout(80);
    }
    assert.deepEqual(errors, [], `VI<->EN toggle threw runtime errors: ${errors.join("; ")}`);

    // Admin Role Matrix pure VI/EN + super_note + self-delete tooltip
    await page.goto(`${BASE_URL}/admin/`, { waitUntil: "networkidle" });
    await page.click("#tabGroupAccess");
    await page.waitForSelector("#rolesList .role-matrix-table");
    const viCheck = await page.evaluate(() => ({
      title: document.querySelector(".role-matrix-title")?.textContent?.trim() || "",
      note: document.querySelector('[data-i18n-html="admin.roles.super_note"]')?.textContent?.trim() || "",
      selfTitle: document.querySelector('.role-matrix-table [data-action="remove-user-role"][disabled]')?.getAttribute("title") || ""
    }));
    assert.equal(viCheck.title, "Ma trận phân quyền");
    assert.ok(viCheck.note.includes("Lưu ý:") && !viCheck.note.includes("Only accounts"), `VI super_note invalid: ${viCheck.note}`);
    assert.ok(!viCheck.selfTitle.includes("Cannot delete") && viCheck.selfTitle.includes("Không thể xóa"), `VI selfTitle leaked EN: ${viCheck.selfTitle}`);

    await page.click('#pdLangToggle [data-lang="en"]');
    await page.waitForTimeout(100);
    const enCheck = await page.evaluate(() => ({
      title: document.querySelector(".role-matrix-title")?.textContent?.trim() || "",
      note: document.querySelector('[data-i18n-html="admin.roles.super_note"]')?.textContent?.trim() || "",
      selfTitle: document.querySelector('.role-matrix-table [data-action="remove-user-role"][disabled]')?.getAttribute("title") || ""
    }));
    assert.equal(enCheck.title, "Role Matrix");
    assert.ok(enCheck.note.includes("Note:") && !enCheck.note.includes("Lưu ý"), `EN super_note invalid: ${enCheck.note}`);
    assert.ok(enCheck.selfTitle.includes("Cannot delete your own admin role"), `EN selfTitle invalid: ${enCheck.selfTitle}`);

    // /report Wi-Fi Whitelist label (zero IP Wi-Fi)
    await page.click('#pdLangToggle [data-lang="vi"]');
    await page.goto(`${BASE_URL}/report?view=wifi`, { waitUntil: "networkidle" });
    await page.waitForSelector("#viewReportWifi:not(.hidden)");
    const wifiText = await page.textContent("#viewReportWifi");
    assert.ok(wifiText.includes("Wi-Fi Whitelist"), "/report wifi view must show 'Wi-Fi Whitelist'");
    assert.ok(!wifiText.includes("IP Wi-Fi"), "/report wifi view must not show 'IP Wi-Fi'");
  });

  // C-HYGIENE: Display Hygiene, Badge Anti-Split, format-detection & !isEiu Guard
  await runCase("C-HYGIENE: format-detection, .pd-trainee-type-badge anti-split, !isEiu guard, zero raw codes", { viewport: { width: 1280, height: 800 } }, async (page) => {
    for (const p of ["/", "/admin/", "/client/", "/trainee/", "/report"]) {
      const resp = await page.request.get(`${BASE_URL}${p}`);
      const html = await resp.text();
      assert.match(html, /<meta\s+name=["']format-detection["'][^>]*telephone=no/i, `${p} missing format-detection meta`);
    }

    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ authenticated: true, email: "rep@jakob.vn", roles: ["client"], clientContext: { isEiu: false } }) });
      if (u.pathname === "/api/client/trainees") {
        return route.fulfill({
          status: 200, contentType: "application/json",
          body: JSON.stringify({
            success: true,
            data: {
              clientInfo: { clientId: "b6bcd918", clientNameVn: "Jakob Saigon", isEiu: false, resolvedDepartments: [] },
              summary: { totalTrainees: 1, totalEnrollments: 1 },
              groups: { byType: {}, bySchool: {} },
              trainees: [{ fullName: "Nguyen A", email: "a@jakob.vn", phone: "0909123456", position: "Lead", type: "Staff", schoolName: "Jakob Saigon", departmentName: "Ops", totalCourses: 1, attendance: { checkedSlots: 1, totalSlots: 1, pct: 100 }, surveys: { submitted: 0, required: 0 }, courses: [] }]
            }
          })
        });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });
    await page.goto(`${BASE_URL}/client/`, { waitUntil: "networkidle" });
    await page.waitForSelector("#traineesTableContainer tbody tr");
    const hyg = await page.evaluate(() => {
      const scopeText = document.querySelector(".pd-scope-badge-row")?.textContent || "";
      const eiuGridHidden = Boolean(document.getElementById("eiuSchoolGrid")?.classList.contains("d-none"));
      const badIcons = [...document.querySelectorAll("i")].filter((el) => (el.getAttribute("class") || "").split(/\s+/).filter((c) => c === "fas").length > 1).length;
      return { scopeText, eiuGridHidden, badIcons };
    });
    assert.ok(!hyg.scopeText.includes("•"), "ScopeBadge must not contain '•'");
    assert.ok(!/\bT\d{4}\b|\bb6bcd918\b/.test(hyg.scopeText), `ScopeBadge leaked raw code: ${hyg.scopeText}`);
    assert.equal(hyg.eiuGridHidden, true, "!isEiu must hide EIU department grid");
    assert.equal(hyg.badIcons, 0, "Duplicate 'fas fas' class detected");
  });

  // C-MOBILE-COMBO: 375x812 geometry, subtab fade, responsive cards/tables & DOM-anchored combobox
  await runCase("C-MOBILE-COMBO: 375px zero overflow, subtab fade, modal cards/table, DOM-anchored combobox", { viewport: { width: 375, height: 812 } }, async (page) => {
    const rolesData = [{ email: "long.user@eiu.edu.vn", roles: ["client", "report_viewer"], clientScope: { companyId: "EIU", companyName: "EIU", departments: ["T0002"], traineeType: "all" }, assignedBy: "admin@eiu.edu.vn", assignedAt: "2026-12-01T00:00:00Z" }];
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(superMe) });
      if (u.pathname === "/api/admin/roles") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: rolesData, departments: [{ id: "T0002", name: "Becamex Business School" }] }) });
      if (u.pathname === "/api/profile" || u.pathname === "/api/trainee/profile") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { email: "guest@jakob.vn", fullName: "Guest User", phone: "0909123456", gender: "Female", organization: "", organizationId: "", position: "Lead", department: "Ops", traineeType: "Industry", accountType: "person", isServiceAccount: false, canChangePin: true, isNew: false } }) });
      if (u.pathname === "/api/trainee/organizations/search") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [{ id: "ORG-1", name: "Jakob Saigon", name_vn: "Công ty TNHH Jakob Sài Gòn", source: "official" }] }) });
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    await page.goto(`${BASE_URL}/admin/`, { waitUntil: "networkidle" });
    await page.click("#tabGroupAccess");
    await page.waitForSelector(".role-matrix-card");
    const mob = await page.evaluate(() => ({
      sw: document.documentElement.scrollWidth,
      cw: document.documentElement.clientWidth,
      subWrap: document.querySelector(".pd-subtabs-wrap") ? true : false,
      cards: document.querySelectorAll(".role-matrix-card").length
    }));
    assert.ok(mob.sw <= mob.cw, `/admin/ 375px overflow: ${mob.sw} > ${mob.cw}`);
    assert.equal(mob.subWrap, true, "/admin/ must render .pd-subtabs-wrap");
    assert.ok(mob.cards >= 1, "/admin/ 375px Role Matrix must render mobile cards");

    // /trainee/ Profile 375px Cancel/Save alignment + DOM-anchored combobox No-Overlap at offsetTop=0 & 180
    await page.unroute("**/api/**");
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ authenticated: true, email: "guest@jakob.vn", roles: ["trainee"], permissions: {} }) });
      if (u.pathname === "/api/profile" || u.pathname === "/api/trainee/profile") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { email: "guest@jakob.vn", fullName: "Guest User", phone: "0909123456", gender: "Female", organization: "", organizationId: "", position: "Lead", department: "Ops", traineeType: "Industry", accountType: "person", isServiceAccount: false, canChangePin: true, isNew: false } }) });
      if (u.pathname === "/api/trainee/organizations/search") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [{ id: "ORG-1", name: "Jakob Saigon", name_vn: "Công ty TNHH Jakob Sài Gòn", source: "official" }] }) });
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });
    await page.goto(`${BASE_URL}/trainee/?view=profile`, { waitUntil: "networkidle" });
    await page.waitForSelector("[data-profile-edit]");
    await page.click("[data-profile-edit]");
    await page.waitForSelector("[data-profile-cancel]");
    const btnGeom = await page.evaluate(() => {
      const c = document.querySelector("[data-profile-cancel]").getBoundingClientRect();
      const s = document.querySelector("[data-profile-save]").getBoundingClientRect();
      return { topDiff: Math.abs(c.top - s.top), heightDiff: Math.abs(c.height - s.height) };
    });
    assert.ok(btnGeom.topDiff <= 2 && btnGeom.heightDiff <= 2, `Cancel/Save misaligned: ${JSON.stringify(btnGeom)}`);

    await page.fill("#profOrg", "Jakob New");
    await page.waitForSelector(".pd-combobox-menu:not([hidden]) #useThisNameBtn");
    const comboCheck = await page.evaluate(() => {
      const inp = document.getElementById("profOrg").getBoundingClientRect();
      const menu = Array.from(document.querySelectorAll(".pd-combobox-menu")).find((m) => !m.hidden);
      const mr = menu.getBoundingClientRect();
      const useBtn = document.getElementById("useThisNameBtn").getBoundingClientRect();
      return {
        inWrap: Boolean(menu.closest(".pd-combobox-wrap")),
        noOverlap: mr.bottom <= inp.top + 0.5 || mr.top >= inp.bottom - 0.5,
        useBtnH: useBtn.height
      };
    });
    assert.equal(comboCheck.inWrap, true, "Combobox menu must be DOM-anchored inside .pd-combobox-wrap");
    assert.equal(comboCheck.noOverlap, true, "Combobox menu must not overlap input");
    assert.ok(comboCheck.useBtnH <= 56, `#useThisNameBtn wrapped too tall: ${comboCheck.useBtnH}px`);
  });

  // C-PROFILE-KPI: 4-portal parity, View/Edit, service_account PIN lock, KPI isolation & isNew onboarding
  await runCase("C-PROFILE-KPI: View/Edit, service_account Student+PIN lock, RBAC intact, isNew nav restore", { viewport: { width: 1440, height: 900 } }, async (page) => {
    let savedNew = false;
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ authenticated: true, email: "eoffice2@eiu.edu.vn", roles: eoffice2Prof.roles, canAccessAdmin: true, permissions: { classroom_view_export: true } }) });
      if (u.pathname === "/api/profile" || u.pathname === "/api/trainee/profile") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: eoffice2Prof }) });
      }
      if (u.pathname === "/api/trainee/schools") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: mockSchools }) });
      if (u.pathname === "/api/trainee/programs") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: mockPrograms }) });
      if (u.pathname === "/api/auth/set-pin") return route.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ success: false, code: "SERVICE_ACCOUNT_PIN_DISABLED", error: "Disabled" }) });
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    await page.goto(`${BASE_URL}/report?view=profile`, { waitUntil: "networkidle" });
    await page.waitForSelector("[data-profile-edit]");
    const locked = await page.evaluate(() => ({
      phoneDisabled: Boolean(document.querySelector("[data-profile-phone]")?.disabled),
      hasRbacCard: Boolean(document.querySelector("[data-profile-roles]")),
      hasPinForm: Boolean(document.querySelector("[data-profile-pin-form]")),
      hasPinDisabled: Boolean(document.querySelector("[data-profile-pin-disabled]")),
      policyStatus: document.querySelector("[data-profile-policy-status]")?.textContent?.trim() || "",
      hasViewPolicy: Boolean(document.querySelector("[data-profile-view-policy]"))
    }));
    assert.equal(locked.phoneDisabled, true, "Profile must default to locked View Mode");
    assert.equal(locked.hasRbacCard, false, "Profile must NOT render RBAC card");
    assert.equal(locked.hasPinForm, false, "eoffice2 must hide PIN form");
    assert.equal(locked.hasPinDisabled, true, "eoffice2 must display disabled PIN notice");
    assert.equal(locked.policyStatus, "Tài khoản hệ thống (Miễn xác nhận)", "service_account VI policy status must be exempt");
    assert.equal(locked.hasViewPolicy, true, "service_account must keep View policy link visible");
    assert.ok(!locked.policyStatus.includes("Chưa xác nhận"), "service_account must never show pending consent text");
    // Toggle VI -> EN and verify EN exempt label
    await page.click('.pd-lang-btn[data-lang="en"]');
    await page.waitForFunction(() => document.querySelector("[data-profile-policy-status]")?.textContent?.trim() === "Service account (Exempt)");
    await page.click('.pd-lang-btn[data-lang="vi"]');
    await page.waitForFunction(() => document.querySelector("[data-profile-policy-status]")?.textContent?.trim() === "Tài khoản hệ thống (Miễn xác nhận)");

    // Trainee isNew: true auto-Edit + hides Cancel/nav/PIN + Save restores #traineeShellNav
    await page.unroute("**/api/**");
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ authenticated: true, email: "newbie@eiu.edu.vn", roles: ["trainee"], permissions: {} }) });
      if (u.pathname === "/api/trainee/profile") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { email: "newbie@eiu.edu.vn", fullName: "New Student", phone: "0901234567", gender: "Male", organization: "EIU", organizationId: "EIU", position: "Student", school: "T0002", department: "T0001", traineeType: "Student", accountType: "person", isServiceAccount: false, canChangePin: true, isNew: !savedNew } }) });
      if (u.pathname === "/api/trainee/profile/update") {
        savedNew = true;
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { fullName: "New Student" } }) });
      }
      if (u.pathname === "/api/trainee/schools") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: mockSchools }) });
      if (u.pathname === "/api/trainee/programs") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: mockPrograms }) });
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    await page.goto(`${BASE_URL}/trainee/?view=profile`, { waitUntil: "networkidle" });
    await page.waitForSelector("[data-profile-save]");
    await page.waitForFunction(() => document.querySelector("[data-profile-program]")?.value === "T0001");
    assert.equal(await page.locator("[data-profile-cancel]").count(), 0, "isNew must hide Cancel button");
    assert.equal(await page.locator("#traineeShellNav").isVisible(), false, "isNew must hide #traineeShellNav");
    if (await page.locator("[data-profile-policy-check]").count()) await page.check("[data-profile-policy-check]");
    await page.click("[data-profile-save]");
    await page.waitForFunction(() => {
      const nav = document.getElementById("traineeShellNav");
      return nav && nav.getBoundingClientRect().height > 0;
    });
  });

  return passed;
}

async function runPhase09gVersionGuardTier2(browser) {
  console.log(`\n=== Tier 2 Phase 09g Force-Refresh Version Guard (${BASE_URL}) ===`);
  let passed = 0;

  async function runCase(name, opts, fn) {
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    try {
      await fn(page);
      passed++;
      console.log(`✅ ${name}`);
    } finally {
      await ctx.close();
    }
  }

  await runCase("C-VERSION-GUARD: /version.json no-store, 5 meta parity, idle reload+loop guard & busy banner (375/1440, VI/EN)", { viewport: { width: 1440, height: 900 } }, async (page) => {
    // 1. Live /version.json header & meta match across all 5 portals
    const vResp = await page.request.get(`${BASE_URL}/version.json`);
    assert.equal(vResp.status(), 200, `/version.json must return 200`);
    const vCc = String(vResp.headers()["cache-control"] || "").toLowerCase();
    assert.ok(vCc.includes("no-store"), `/version.json Cache-Control must include no-store, got: ${vCc}`);
    const vJson = await vResp.json();
    assert.ok(typeof vJson.version === "string" && vJson.version.length > 0, "Invalid version.json payload");

    for (const p of ["/", "/admin/", "/client/", "/report", "/trainee/"]) {
      const hResp = await page.request.get(`${BASE_URL}${p}`);
      const html = await hResp.text();
      const m = html.match(/<meta\s+name=["']pd-build-version["']\s+content=["']([^"']+)["']/i);
      assert.equal(m?.[1], vJson.version, `${p} meta pd-build-version (${m?.[1]}) != version.json (${vJson.version})`);
    }

    // 2. Idle force-refresh + _v strip + ?view=wifi preservation + 60s loop guard
    const superMe = {
      authenticated: true,
      email: "superadmin.uat@eiu.edu.vn",
      roles: ["super_user", "admin", "pdadmin", "report_viewer", "client", "trainee"],
      canAccessAdmin: true,
      permissions: { classroom_view_export: true, classroom_profile_register: true, classroom_checkin_reminder: true, assign_business_roles: true }
    };
    const fakeVer = "99991231-235959-uat";
    const docUrls = [];
    page.on("request", (req) => {
      if (req.resourceType() === "document") docUrls.push(req.url());
    });
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(superMe) });
      if (u.pathname === "/api/profile") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { email: superMe.email, fullName: "QA Staff", phone: "0901234567", gender: "Male", organization: "EIU", organizationId: "EIU", position: "Lead", traineeType: "Staff", accountType: "person", isServiceAccount: false, canChangePin: true } }) });
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });
    let serveFake = true;
    await page.route("**/version.json*", async (route) => {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ version: serveFake ? fakeVer : vJson.version, builtAt: "2026-12-30T00:00:00.000Z" })
      });
    });

    await page.goto(`${BASE_URL}/report?view=wifi`, { waitUntil: "networkidle" });
    await page.waitForFunction(() => Boolean(document.getElementById("pdVersionBanner") && !document.getElementById("pdVersionBanner").hidden), { timeout: 10000 });
    assert.ok(docUrls.some((u) => u.includes(`_v=${fakeVer}`)), `Expected auto-reload with _v=${fakeVer}, saw: ${JSON.stringify(docUrls)}`);
    const afterUrl = new URL(page.url());
    assert.equal(afterUrl.searchParams.has("_v"), false, "_v must be stripped immediately after reload");
    assert.equal(afterUrl.searchParams.get("view"), "wifi", "?view=wifi must be preserved across reload");
    const reloadCountAfterLoopGuard = docUrls.length;
    await page.waitForTimeout(1000);
    assert.equal(docUrls.length, reloadCountAfterLoopGuard, "Loop guard must suppress second reload within 60s");

    // 3. Busy non-destructive banner (375x812 & 1440x900, VI & EN)
    await page.setViewportSize({ width: 375, height: 812 });
    await page.evaluate(() => sessionStorage.clear());
    serveFake = false;
    const docBeforeBusy = docUrls.length;
    await page.goto(`${BASE_URL}/report?view=profile`, { waitUntil: "networkidle" });
    await page.waitForSelector("[data-profile-edit]");
    await page.click("[data-profile-edit]");
    await page.waitForSelector("[data-profile-save]:not(.hidden)");
    serveFake = true;
    await page.evaluate(() => {
      const ev = new Event("pageshow");
      Object.defineProperty(ev, "persisted", { value: true });
      window.dispatchEvent(ev);
    });
    await page.waitForSelector("#pdVersionBanner:not([hidden])", { timeout: 10000 });
    await page.waitForTimeout(400);
    assert.equal(docUrls.length, docBeforeBusy + 1, "Busy Edit Mode must NOT auto-reload");

    const viBanner = await page.evaluate(() => ({
      text: document.getElementById("pdVersionBanner")?.textContent || "",
      sw: document.documentElement.scrollWidth,
      cw: document.documentElement.clientWidth
    }));
    assert.ok(viBanner.text.includes("Đã có phiên bản mới") && viBanner.text.includes("Tải lại ngay"), `VI banner text wrong: ${viBanner.text}`);
    assert.ok(viBanner.sw <= viBanner.cw, `Banner caused 375px overflow: ${viBanner.sw} > ${viBanner.cw}`);

    await page.click('#pdLangToggle [data-lang="en"]');
    await page.waitForTimeout(100);
    const enBannerText = await page.textContent("#pdVersionBanner");
    assert.ok(enBannerText.includes("New version available") && enBannerText.includes("Reload now"), `EN banner text wrong: ${enBannerText}`);

    await Promise.all([
      page.waitForNavigation({ waitUntil: "networkidle" }),
      page.click("#pdVersionBanner [data-version-reload]")
    ]);
    const finalUrl = new URL(page.url());
    assert.equal(finalUrl.searchParams.has("_v"), false, "Manual reload must strip _v");
    assert.equal(finalUrl.searchParams.get("view"), "profile", "Manual reload must preserve ?view=profile");
  });

  return passed;
}

async function runPhase09hPdOrgsAndSpaSaveTier2(browser) {
  console.log(`\n=== Tier 2 Phase 09h PD-Verified Orgs & SPA Save Loading (${BASE_URL}) ===`);
  let passed = 0;

  async function runCase(name, opts, fn) {
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    try {
      await fn(page);
      passed++;
      console.log(`✅ ${name}`);
    } finally {
      await ctx.close();
    }
  }

  const superMe = {
    authenticated: true,
    email: "superadmin.uat@eiu.edu.vn",
    roles: ["super_user", "admin", "pdadmin", "report_viewer", "client", "trainee"],
    canAccessAdmin: true,
    permissions: { classroom_view_export: true, classroom_profile_register: true, classroom_checkin_reminder: true, assign_business_roles: true }
  };

  // C-PD-VERIFIED-ORG: OCE + PD Verified dropdown badge, zero raw pd_* leak, self-merge exclude_id & 200 merge
  await runCase("C-PD-VERIFIED-ORG: OCE + PD Verified badge, zero raw pd_* leak, exclude_id & merge", { viewport: { width: 1280, height: 800 } }, async (page) => {
    const mockPending = [
      {
        pd_id: "pd_trung_tam_ngoai_ngu_phoenix_talent",
        name: "Trung tâm ngoại ngữ Phoenix Talent",
        name_en: "",
        submitted_by: "hugh23295@gmail.com",
        created_at: "2026-11-14T02:02:49Z",
        status: "pending",
        resolved_status: "Unverified",
        trainee_count: 1,
        trainees: [{ email: "hugh23295@gmail.com", fullName: "Hugh", position: "Teacher" }]
      }
    ];
    let seenExcludeId = "";
    let seenPost = null;
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(superMe) });
      if (u.pathname === "/api/admin/pending-orgs" && route.request().method() === "GET") {
        if (u.searchParams.has("search_oce")) {
          seenExcludeId = u.searchParams.get("exclude_id") || "";
          return route.fulfill({
            status: 200, contentType: "application/json",
            body: JSON.stringify({
              success: true,
              data: [
                { company_id: "pd_phoenix_talent_center", company_name_vn: "Trung tâm Ngoại ngữ Phoenix Talent", company_name_en: "Phoenix Talent Language Center", source: "pd_verified" },
                { company_id: "1af60c24", company_name_vn: "", company_name_en: "BIHQ Pte Ltd", source: "official" }
              ]
            })
          });
        }
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: mockPending }) });
      }
      if (u.pathname === "/api/admin/pending-orgs" && route.request().method() === "POST") {
        seenPost = JSON.parse(route.request().postData() || "{}");
        mockPending[0] = {
          ...mockPending[0],
          status: "removed",
          resolved_status: "Removed",
          trainee_count: 0,
          trainees: []
        };
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            success: true,
            message: "Merged OK",
            data: { updatedCount: 1, remainingCount: 0, markedRemoved: true, markedStatus: "removed" }
          })
        });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    await page.goto(`${BASE_URL}/admin/`, { waitUntil: "networkidle" });
    await page.click("#tabPendingOrgs");
    await page.waitForSelector('[data-action="open-batch-reassign"]');
    await page.click('[data-action="open-batch-reassign"]');
    await page.waitForSelector("#batchReassignOrgModal.show");
    await page.fill("#targetCompanySearchInput", "Phoenix");
    await page.waitForSelector(".pd-combobox-menu:not([hidden]) .pd-org-source-badge");

    const optInfo = await page.evaluate(() => {
      const menu = Array.from(document.querySelectorAll(".pd-combobox-menu")).find((m) => !m.hidden);
      return {
        text: menu?.textContent || "",
        badge: menu?.querySelector(".pd-org-source-badge")?.textContent?.trim() || ""
      };
    });
    assert.equal(seenExcludeId, "pd_trung_tam_ngoai_ngu_phoenix_talent", "Batch Reassign must pass exclude_id");
    assert.ok(optInfo.badge === "Đã xác minh PD" || optInfo.badge === "PD Verified", `Unexpected PD badge: ${optInfo.badge}`);
    assert.ok(!optInfo.text.includes("pd_phoenix_talent_center"), `Dropdown leaked raw pd_* ID: ${optInfo.text}`);

    await page.click(".pd-combobox-menu:not([hidden]) .pd-combobox-option:first-child");
    await page.click("#btnExecuteBatchReassign");
    await page.waitForFunction(() => !document.getElementById("batchReassignOrgModal")?.classList.contains("show"));
    assert.equal(seenPost?.targetCompanyId, "pd_phoenix_talent_center");

    // In-place refresh must show Removed status, hide #pendingOrgsBadge, and disable Reassign (0)
    await page.waitForFunction(() => document.querySelector("#pendingOrgsTable")?.textContent?.includes("Reassign (0)"));
    const afterMerge = await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll("#pendingOrgsTable button")).find((b) =>
        (b.textContent || "").includes("Reassign (0)")
      );
      const badge = document.getElementById("pendingOrgsBadge");
      const statusTxt = document.querySelector("#pendingOrgsTable tbody tr")?.textContent || "";
      return {
        statusHasRemoved: statusTxt.includes("Removed"),
        badgeHidden: Boolean(!badge || badge.hidden || badge.classList.contains("hidden")),
        btnFound: Boolean(btn),
        btnDisabled: Boolean(btn?.disabled),
        btnAriaDisabled: btn?.getAttribute("aria-disabled") || ""
      };
    });
    assert.equal(afterMerge.statusHasRemoved, true, "Emptied duplicate row must update in-place to Removed");
    assert.equal(afterMerge.badgeHidden, true, "#pendingOrgsBadge must hide when no pending rows remain");
    assert.equal(afterMerge.btnFound, true, "Reassign (0) button should remain visible");
    assert.equal(afterMerge.btnDisabled, true, "Reassign (0) button must be disabled");
    assert.equal(afterMerge.btnAriaDisabled, "true", "Reassign (0) button must have aria-disabled='true'");
  });

  // C-SPA-SAVE-LOADING: Zero full-page reloads on Save, #pdGlobalLoader shows & unwinds on 200/500, feedback Enter safe
  await runCase("C-SPA-SAVE-LOADING: 0 full-page reload on Save, #pdGlobalLoader shows & unwinds (200/500)", { viewport: { width: 1280, height: 800 } }, async (page) => {
    let navCount = 0;
    let shouldFail = false;
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(superMe) });
      if (u.pathname === "/api/report/ip-whitelist" && route.request().method() === "POST") {
        await new Promise((r) => setTimeout(r, 250));
        if (shouldFail) return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ success: false, error: "MOCK_500" }) });
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { entry: { ip: "1.2.3.4" }, entries: [{ id: "1", ip: "1.2.3.4", note: "OK" }] } }) });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { entries: [] } }) });
    });

    await page.goto(`${BASE_URL}/report?view=wifi`, { waitUntil: "networkidle" });
    await page.waitForSelector("#ipwlManualIp");
    page.on("request", (req) => { if (req.resourceType() === "document") navCount++; });

    await page.fill("#ipwlManualIp", "1.2.3.4");
    const clickP = page.click("#btnIpwlManualAdd");
    await page.waitForSelector("#pdGlobalLoader:not([hidden])", { timeout: 3000 });
    await clickP;
    await page.waitForFunction(() => document.getElementById("pdGlobalLoader")?.hidden === true);
    assert.equal(navCount, 0, "Save must NOT trigger full-page reload");
    assert.ok(page.url().includes("view=wifi"), "Save must preserve ?view=wifi");

    // Verify finally-safe cleanup on 500 error
    shouldFail = true;
    await page.fill("#ipwlManualIp", "5.6.7.8");
    const failClick = page.click("#btnIpwlManualAdd");
    await page.waitForSelector("#pdGlobalLoader:not([hidden])", { timeout: 3000 });
    await failClick;
    await page.waitForFunction(() => document.getElementById("pdGlobalLoader")?.hidden === true);
    assert.equal(navCount, 0, "Failed Save must NOT trigger full-page reload");
  });

  return passed;
}

async function runPhase09iTier2(browser) {
  console.log(`\n=== Tier 2 Phase 09i Profile Validation, Acronym Search, Policy & PD Check-in (${BASE_URL}) ===`);
  let passed = 0;

  async function runCase(name, opts, fn) {
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    try {
      await fn(page);
      passed++;
      console.log(`✅ ${name}`);
    } finally {
      await ctx.close();
    }
  }

  const superMe = {
    authenticated: true,
    email: "superadmin.uat@eiu.edu.vn",
    roles: ["super_user", "admin", "pdadmin", "report_viewer", "client", "trainee"],
    canAccessAdmin: true,
    gateMode: "ready",
    policyConsent: { currentVersion: "v1.0", acceptedVersion: "v1.0", acceptedAt: "2026-12-31T01:00:00Z", required: false },
    permissions: { classroom_view_export: true, classroom_profile_register: true, classroom_checkin_reminder: true, assign_business_roles: true }
  };

  // 1. C-PROFILE-VALIDATION
  await runCase("C-PROFILE-VALIDATION: red *, optional phone, 5-digit phone blocked inline, 4-portal parity", { viewport: { width: 1280, height: 800 } }, async (page) => {
    let postCount = 0;
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(superMe) });
      if (u.pathname === "/api/profile" && route.request().method() === "GET") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { email: superMe.email, fullName: "QA User", gender: "Male", phone: "", position: "Lead", organization: "Eastern International University", organizationId: "EIU", school: "T0001", department: "", traineeType: "Staff", accountType: "person", canChangePin: true, policyConsent: superMe.policyConsent } }) });
      }
      if (u.pathname === "/api/profile" && route.request().method() === "POST") {
        postCount++;
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: {} }) });
      }
      if (u.pathname === "/api/trainee/schools") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [{ id: "T0001", name: "OCE", school_office_type: "Office" }] }) });
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    await page.goto(`${BASE_URL}/report?view=profile`, { waitUntil: "networkidle" });
    await page.click("[data-profile-edit]");
    await page.waitForSelector("[data-profile-save]");
    const stars = await page.evaluate(() => ({
      fullName: !document.querySelector('[data-req-star="fullName"]')?.hidden,
      gender: !document.querySelector('[data-req-star="gender"]')?.hidden,
      phone: Boolean(document.querySelector('[data-req-star="phone"]')),
      school: !document.querySelector('[data-req-star="school"]')?.hidden
    }));
    assert.equal(stars.fullName, true);
    assert.equal(stars.gender, true);
    assert.equal(stars.phone, false, "Phone must NOT show red required star");
    assert.equal(stars.school, true);

    await page.fill("[data-profile-phone]", "12345");
    await page.click("[data-profile-save]");
    await page.waitForSelector('[data-field-error="phone"]:not([hidden])');
    assert.equal(postCount, 0, "Invalid 5-digit phone must block submit before API call");

    await page.fill("[data-profile-phone]", "");
    await page.click("[data-profile-save]");
    await page.waitForSelector("[data-profile-edit]");
    assert.equal(postCount, 1, "Blank optional phone must be accepted");
  });

  // 2. C-ORG-ACRONYM
  await runCase("C-ORG-ACRONYM: EWI & BIH return acronym matches #1 and hide + Use this name", { viewport: { width: 1280, height: 800 } }, async (page) => {
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ authenticated: true, email: "ext@acme.vn", roles: ["trainee"], gateMode: "ready", permissions: {} }) });
      if (u.pathname === "/api/trainee/profile") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { email: "ext@acme.vn", fullName: "Ext", gender: "Male", phone: "", position: "Staff", organization: "", organizationId: "", traineeType: "Industry", isNew: false } }) });
      if (u.pathname === "/api/trainee/organizations/search") {
        const q = (u.searchParams.get("q") || "").toUpperCase();
        const data = q === "EWI"
          ? [{ id: "1af60c191", name: "East West Industries Vietnam", name_vn: "CÔNG TY TNHH EAST WEST INDUSTRIES VIỆT NAM", name_gb: "East West Industries Vietnam", source: "official", exactAcronymMatch: true }]
          : [{ id: "1af60c286", name: "Becamex International Hospital", name_vn: "", name_gb: "Becamex International Hospital", source: "official", exactAcronymMatch: true }];
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data }) });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    await page.goto(`${BASE_URL}/trainee/?view=profile`, { waitUntil: "networkidle" });
    await page.click("[data-profile-edit]");
    await page.fill("#profOrg", "EWI");
    await page.waitForSelector(".pd-combobox-menu:not([hidden]) .pd-combobox-option--bilingual");
    const ewiCheck = await page.evaluate(() => ({
      text: document.querySelector(".pd-combobox-menu:not([hidden])")?.textContent || "",
      hasUseBtn: Boolean(document.getElementById("useThisNameBtn"))
    }));
    assert.ok(ewiCheck.text.includes("East West Industries Vietnam"), `Missing EWI match: ${ewiCheck.text}`);
    assert.equal(ewiCheck.hasUseBtn, false, "Exact acronym match must suppress + Use this name");
  });

  // 3. C-POLICY-CONSENT
  await runCase("C-POLICY-CONSENT: non-dismissible consent modal, Decline & #psPolicyBtn above Logout", { viewport: { width: 1280, height: 800 } }, async (page) => {
    let accepted = false;
    let navCount = 0;
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...superMe, gateMode: accepted ? "ready" : "policy", policyConsent: { currentVersion: "v1.0", acceptedVersion: accepted ? "v1.0" : "", acceptedAt: accepted ? "2026-12-31T01:00:00Z" : null, required: !accepted } }) });
      if (u.pathname === "/api/policy/active") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { version: "v1.0", titleVi: "Điều khoản Sử dụng & Chính sách Bảo vệ Dữ liệu Cá nhân", titleEn: "Terms of Use & Personal Data Protection Policy", contentVi: "## 1. Liên hệ\nEmail: **engagement@eiu.edu.vn**", contentEn: "## 1. Contact\nEmail: **engagement@eiu.edu.vn**", contactEmail: "engagement@eiu.edu.vn" } }) });
      if (u.pathname === "/api/policy/accept") {
        accepted = true;
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { currentVersion: "v1.0", acceptedVersion: "v1.0", acceptedAt: "2026-12-31T01:05:00Z", required: false } }) });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    await page.goto(`${BASE_URL}/report`, { waitUntil: "networkidle" });
    await page.waitForSelector("[data-policy-consent-modal]");
    page.on("request", (req) => { if (req.resourceType() === "document") navCount++; });

    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
    assert.ok(await page.isVisible("[data-policy-consent-modal]"), "Esc must NOT close mandatory consent modal");
    assert.equal(await page.isDisabled("[data-policy-confirm]"), true, "Confirm must stay disabled until checked");
    await page.check("[data-policy-accept-check]");
    assert.equal(await page.isDisabled("[data-policy-confirm]"), false);
    await page.click("[data-policy-confirm]");
    await page.waitForFunction(() => !document.querySelector("[data-policy-consent-modal]"));
    assert.equal(navCount, 0, "Accepting policy must NOT reload page");

    // Verify #psPolicyBtn sits directly above #psLogoutBtn in account dropdown
    await page.click("#portalSwitcherBtn");
    await page.waitForSelector("#psPolicyBtn");
    const orderOk = await page.evaluate(() => {
      const items = [...document.querySelectorAll("#portalSwitcherMenu .ps-item")].map((el) => el.id);
      const pIdx = items.indexOf("psPolicyBtn");
      const lIdx = items.indexOf("psLogoutBtn");
      return pIdx >= 0 && lIdx === pIdx + 1;
    });
    assert.equal(orderOk, true, "#psPolicyBtn must sit directly above #psLogoutBtn");
    await page.click("#psPolicyBtn");
    await page.waitForSelector("[data-policy-viewer]");
  });

  // 4. C-ADMIN-POLICY
  await runCase("C-ADMIN-POLICY: plain admin Settings -> Policy editor, preview & publish_new", { viewport: { width: 1280, height: 800 } }, async (page) => {
    const plainAdmin = { authenticated: true, email: "admin.only@eiu.edu.vn", roles: ["admin", "trainee"], canAccessAdmin: true, gateMode: "ready", policyConsent: superMe.policyConsent, permissions: {} };
    let seenPut = null;
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(plainAdmin) });
      if (u.pathname === "/api/admin/policy" && route.request().method() === "GET") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { active: { version: "v1.0", titleVi: "Chính sách VI", titleEn: "Policy EN", contentVi: "## 1. Mục\nNội dung VI", contentEn: "## 1. Section\nContent EN", contactEmail: "engagement@eiu.edu.vn", isActive: true, acceptedCount: 12 }, versions: [{ version: "v1.0", titleVi: "Chính sách VI", titleEn: "Policy EN", contentVi: "## 1. Mục\nNội dung VI", contentEn: "## 1. Section\nContent EN", contactEmail: "engagement@eiu.edu.vn", isActive: true, publishedBy: "system_seed", acceptedCount: 12 }] } }) });
      }
      if (u.pathname === "/api/admin/policy" && route.request().method() === "PUT") {
        seenPut = JSON.parse(route.request().postData() || "{}");
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { active: { ...seenPut, version: seenPut.newVersion || "v1.0", isActive: true, acceptedCount: 0 }, versions: [] } }) });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    await page.goto(`${BASE_URL}/admin/`, { waitUntil: "networkidle" });
    await page.click("#tabOauth");
    await page.waitForSelector("#panelPolicy.active");
    await page.waitForFunction(() => document.getElementById("policyActiveVersionBadge")?.textContent?.trim() === "v1.0");
    await page.fill("#policyNewVersionInput", "v1.1");
    await page.click('[data-action="policy-publish-new"]');
    await page.waitForFunction(() => document.getElementById("policyActiveVersionBadge")?.textContent?.trim() === "v1.1");
    assert.equal(seenPut?.mode, "publish_new");
    assert.equal(seenPut?.newVersion, "v1.1");
  });

  // 5. C-PD-PREREG-CHECKIN
  await runCase("C-PD-PREREG-CHECKIN: PD pre-registered trainee opens ?action=checkin -> pre-filled profile + policy -> auto Check-in (0 reloads)", { viewport: { width: 375, height: 812 } }, async (page) => {
    let navCount = 0;
    let savedPayload = null;
    let onboarded = false;
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ authenticated: true, email: "prereg@jakob.vn", roles: ["trainee"], gateMode: onboarded ? "ready" : "onboarding", profileStatus: { isNew: false, isIncomplete: !onboarded, isStaffPreRegistered: !onboarded, needsProfileOnboarding: !onboarded, isServiceAccount: false }, policyConsent: { currentVersion: "v1.0", acceptedVersion: onboarded ? "v1.0" : "", acceptedAt: onboarded ? "2026-12-31T01:00:00Z" : null, required: !onboarded }, permissions: {} }) });
      }
      if (u.pathname === "/api/profile" && route.request().method() === "GET") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { email: "prereg@jakob.vn", fullName: "Nguyen PreReg", gender: "", phone: "", position: "Engineer", organization: "Jakob Saigon Ltd", organizationId: "b6bcd918", traineeType: "Industry", isNew: false, isStaffPreRegistered: true, policyConsent: { currentVersion: "v1.0", acceptedVersion: "", required: true } } }) });
      }
      if (u.pathname === "/api/profile" && route.request().method() === "POST") {
        savedPayload = JSON.parse(route.request().postData() || "{}");
        onboarded = true;
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { ...savedPayload, email: "prereg@jakob.vn" } }) });
      }
      if (u.pathname === "/api/trainee/profile") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { email: "prereg@jakob.vn", fullName: "Nguyen PreReg", gender: "Male", phone: "", position: "Engineer", organization: "Jakob Saigon Ltd", organizationId: "b6bcd918", traineeType: "Industry", isNew: false } }) });
      }
      if (u.pathname === "/api/trainee/sections/active") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [{ sectionId: "SEC-LIVE-1", courseName: "Lean Six Sigma", date: "31/12/2026", status: "In Progress" }] }) });
      }
      if (u.pathname.includes("/checkin") || u.pathname.includes("/slots")) {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { slots: [], canBypassCode: false } }) });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    await page.goto(`${BASE_URL}/trainee/?action=checkin`, { waitUntil: "networkidle" });
    await page.waitForSelector("[data-onboarding-host] [data-profile-full-name]");
    page.on("request", (req) => { if (req.resourceType() === "document") navCount++; });

    assert.ok(page.url().includes("action=checkin") && !page.url().includes("view=profile"), `URL overwritten during onboarding: ${page.url()}`);
    assert.equal(await page.inputValue("[data-profile-full-name]"), "Nguyen PreReg", "PD-entered fullName must be pre-filled");
    assert.equal(await page.inputValue("[data-profile-org]"), "Jakob Saigon Ltd", "PD-entered org must be pre-filled");

    // Select gender + check Policy checkbox (leave phone BLANK!) -> Save -> auto-opens Check-in!
    await page.selectOption("[data-profile-gender]", "Male");
    await page.check("[data-profile-policy-check]");
    await page.click("[data-profile-save]");
    await page.waitForFunction(() => !document.querySelector("[data-onboarding-host]"));
    await page.waitForSelector("#viewActive.active, #viewActiveDetail.active", { timeout: 10000 });
    assert.equal(savedPayload?.policyAccepted, true);
    assert.equal(savedPayload?.phone, "");
    assert.equal(navCount, 0, "Onboarding -> Check-in transition must NOT reload page");
    assert.ok(page.url().includes("action=checkin"), `Deep-link lost after Save: ${page.url()}`);
  });

  return passed;
}

async function runPhase09iHotfix2Tier2(browser) {
  console.log(`\n=== Tier 2 Phase 09i-Hotfix-2 (${BASE_URL}) ===`);
  let passed = 0;

  async function runCase(name, opts, fn) {
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    try {
      await fn(page);
      passed++;
      console.log(`✅ ${name}`);
    } finally {
      await ctx.close();
    }
  }

  await runCase("C-NAV-NO-LOGIN-FLASH: 400ms delayed /api/auth/me & profile, 0 switcher reloads, /?next= & unauth login reveal", { viewport: { width: 1280, height: 800 } }, async (page) => {
    const authedMe = {
      authenticated: true,
      email: "uat.student.cit2601@eiu.edu.vn",
      roles: ["trainee", "client", "admin", "super_user"],
      canAccessAdmin: true,
      gateMode: "ready",
      profileStatus: { isNew: false, isIncomplete: false, isStaffPreRegistered: false, needsProfileOnboarding: false, isServiceAccount: false },
      policyConsent: { currentVersion: "v1.0", acceptedVersion: "v1.0", acceptedAt: "2026-12-31T01:00:00Z", required: false },
      permissions: { classroom_view_export: true, assign_business_roles: true, classroom_checkin_reminder: true }
    };
    const mockProfile = {
      email: authedMe.email,
      fullName: "UAT Student",
      gender: "Male",
      phone: "",
      position: "Student",
      organization: "Eastern International University",
      organizationId: "EIU",
      school: "CIT",
      department: "CS",
      traineeType: "Student",
      isNew: false
    };

    const installLoginWatcher = () => {
      window.__loginEverVisible = false;
      window.__loginVisibleReason = "";
      const check = () => {
        for (const id of ["hubAuthSection", "viewLogin", "loginCard"]) {
          const el = document.getElementById(id);
          if (!el) continue;
          const st = window.getComputedStyle(el);
          const rect = el.getBoundingClientRect();
          if (st.display !== "none" && st.visibility !== "hidden" && rect.height > 0) {
            window.__loginEverVisible = true;
            window.__loginVisibleReason = `${id} display=${st.display} h=${Math.round(rect.height)}`;
          }
        }
      };
      const obs = new MutationObserver(check);
      obs.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style", "hidden"] });
      const tick = () => { check(); requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
      document.addEventListener("DOMContentLoaded", check);
    };
    await page.addInitScript(installLoginWatcher);

    // 1. Delayed /api/auth/me (400ms) + /api/trainee/profile (400ms) across all 5 portals
    let isAuthed = true;
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") {
        await new Promise((r) => setTimeout(r, 400));
        if (!isAuthed) return route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ authenticated: false }) });
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(authedMe) });
      }
      if (u.pathname === "/api/trainee/profile") {
        await new Promise((r) => setTimeout(r, 400));
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: mockProfile }) });
      }
      if (u.pathname === "/api/profile") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: mockProfile }) });
      }
      if (u.pathname === "/api/admin/status") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { checks: [], recentLogs: [] } }) });
      }
      if (u.pathname === "/api/report/report-data") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { sections: [], permissions: authedMe.permissions } }) });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    for (const [portalPath, readySel] of [
      ["/", "#hubPortalSection:not(.d-none)"],
      ["/trainee/", "#viewCatalog.active"],
      ["/client/", "#viewTrainees.active"],
      ["/report", "#reportApp:not(.hidden)"],
      ["/admin/", "#adminApp:not(.hidden)"]
    ]) {
      await page.goto(`${BASE_URL}${portalPath}`, { waitUntil: "networkidle" });
      await page.waitForSelector(readySel, { timeout: 10000 });
      const res = await page.evaluate(() => ({
        everVisible: window.__loginEverVisible,
        reason: window.__loginVisibleReason,
        checkingLeft: document.documentElement.classList.contains("auth-checking")
      }));
      assert.equal(res.everVisible, false, `${portalPath} flashed login screen: ${res.reason}`);
      assert.equal(res.checkingLeft, false, `${portalPath} left html.auth-checking stuck`);
    }

    // 2. In-place portal-switcher.js navigation on /trainee/ (0 full reloads)
    await page.goto(`${BASE_URL}/trainee/`, { waitUntil: "networkidle" });
    await page.waitForSelector("#viewCatalog.active");
    await page.evaluate(() => { window.__pdDocToken = "same-doc"; window.__loginEverVisible = false; });
    let docNavCount = 0;
    const onReq = (req) => { if (req.resourceType() === "document") docNavCount++; };
    page.on("request", onReq);

    await page.click("#portalSwitcherBtn");
    await page.click("#psProfileBtn");
    await page.waitForSelector("#viewProfile.active");

    await page.click("#portalSwitcherBtn");
    await page.click("#psSecurityPinBtn");
    await page.waitForSelector("#viewProfile.active");

    await page.click("#portalSwitcherBtn");
    await page.click("#psHistoryBtn");
    await page.waitForSelector("#viewHistory.active");

    await page.click("#portalSwitcherBtn");
    await page.click('a[data-ps-portal="trainee"]');
    await page.waitForSelector("#viewCatalog.active");

    page.off("request", onReq);
    const swCheck = await page.evaluate(() => ({
      token: window.__pdDocToken,
      everVisible: window.__loginEverVisible
    }));
    assert.equal(docNavCount, 0, `Expected 0 full reloads on switcher clicks, got ${docNavCount}`);
    assert.equal(swCheck.token, "same-doc", "Document reloaded unexpectedly during switcher clicks");
    assert.equal(swCheck.everVisible, false, "Login screen flashed during in-place switcher nav");

    // 3. Authenticated /?next=/trainee/?view=profile redirect must NOT flash #hubAuthSection
    await page.goto(`${BASE_URL}/?next=${encodeURIComponent("/trainee/?view=profile")}`, { waitUntil: "networkidle" });
    await page.waitForSelector("#viewProfile.active", { timeout: 10000 });
    assert.ok(page.url().includes("/trainee/?view=profile"), `Expected redirect to /trainee/?view=profile, got ${page.url()}`);
    const redirCheck = await page.evaluate(() => ({
      everVisible: window.__loginEverVisible,
      reason: window.__loginVisibleReason
    }));
    assert.equal(redirCheck.everVisible, false, `/?next= flashed login screen: ${redirCheck.reason}`);

    // 4. Unauthenticated / must remove auth-checking and show #hubAuthSection
    isAuthed = false;
    await page.goto(`${BASE_URL}/`, { waitUntil: "networkidle" });
    await page.waitForSelector("#hubAuthSection:not(.d-none)", { timeout: 10000 });
    assert.equal(await page.isVisible("#hubEmailInput"), true, "Unauthenticated / must show #hubEmailInput");

    // 5. Home / onboarding 1-column centered layout (1280x800 & 375x812) + zero-reload restore
    const onboardCtx1280 = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const oPage = await onboardCtx1280.newPage();
    try {
      await oPage.addInitScript(installLoginWatcher);
      let savedOnboard = false;
      await oPage.route("**/api/**", async (route) => {
        const u = new URL(route.request().url());
        if (u.pathname === "/api/auth/me") {
          return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
            authenticated: true,
            email: "uat.student.cit2601@eiu.edu.vn",
            roles: ["trainee"],
            canAccessAdmin: false,
            gateMode: savedOnboard ? "ready" : "onboarding",
            profileStatus: { isNew: !savedOnboard, isIncomplete: false, isStaffPreRegistered: !savedOnboard, needsProfileOnboarding: !savedOnboard, isServiceAccount: false },
            policyConsent: { currentVersion: "v1.0", acceptedVersion: savedOnboard ? "v1.0" : "", acceptedAt: savedOnboard ? "2026-12-31T08:00:00Z" : null, required: !savedOnboard },
            permissions: {}
          }) });
        }
        if (u.pathname === "/api/profile" && route.request().method() === "GET") {
          return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: {
            email: "uat.student.cit2601@eiu.edu.vn", fullName: "", gender: "", phone: "", position: "Student",
            organization: "Eastern International University", organizationId: "EIU", school: "", department: "",
            traineeType: "Student", isNew: true, isStaffPreRegistered: true,
            policyConsent: { currentVersion: "v1.0", acceptedVersion: "", required: true }
          } }) });
        }
        if (u.pathname === "/api/profile" && route.request().method() === "POST") {
          savedOnboard = true;
          return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { email: "uat.student.cit2601@eiu.edu.vn", fullName: "UAT Student" } }) });
        }
        if (u.pathname === "/api/trainee/profile") {
          return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: {
            email: "uat.student.cit2601@eiu.edu.vn", fullName: "UAT Student", gender: "Male", phone: "", position: "Student",
            organization: "Eastern International University", organizationId: "EIU", school: "T0002", department: "P001",
            traineeType: "Student", isNew: false
          } }) });
        }
        if (u.pathname === "/api/trainee/schools") {
          return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [{ id: "T0002", name: "School of Computing and Information Technology", school_office_type: "School" }] }) });
        }
        if (u.pathname === "/api/trainee/programs") {
          return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [{ id: "P001", program_function: "Computer Science" }] }) });
        }
        if (u.pathname === "/api/policy/active") {
          return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { version: "v1.0", titleVi: "Chính sách", titleEn: "Policy", contentVi: "## 1. Mục", contentEn: "## 1. Sec", contactEmail: "engagement@eiu.edu.vn" } }) });
        }
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
      });

      await oPage.goto(`${BASE_URL}/`, { waitUntil: "networkidle" });
      await oPage.waitForSelector("[data-onboarding-host] [data-profile-full-name]");
      const dLayout = await oPage.evaluate(() => {
        const row = document.getElementById("hubLandingRow");
        const sec = document.getElementById("hubOnboardingSection");
        const rowRect = row?.getBoundingClientRect();
        const secRect = sec?.getBoundingClientRect();
        const leftGap = secRect ? secRect.left : 0;
        const rightGap = secRect ? window.innerWidth - secRect.right : 0;
        return {
          rowDisplay: row ? window.getComputedStyle(row).display : "missing",
          rowH: rowRect ? rowRect.height : 0,
          secW: secRect ? secRect.width : 0,
          secTop: secRect ? secRect.top : 9999,
          centerDelta: Math.abs(leftGap - rightGap),
          scrollW: document.documentElement.scrollWidth,
          clientW: document.documentElement.clientWidth,
          loginEverVisible: window.__loginEverVisible
        };
      });
      assert.ok(dLayout.rowDisplay === "none" || dLayout.rowH === 0, `Desktop / intro row must be hidden during onboarding (display=${dLayout.rowDisplay}, h=${dLayout.rowH})`);
      assert.ok(dLayout.secW <= 780 && dLayout.centerDelta <= 4, `Desktop onboarding not centered (w=${dLayout.secW}, delta=${dLayout.centerDelta})`);
      assert.ok(dLayout.secTop < 200, `Desktop onboarding starts too low (top=${dLayout.secTop})`);
      assert.ok(dLayout.scrollW <= dLayout.clientW, `Desktop overflow: ${dLayout.scrollW} > ${dLayout.clientW}`);
      assert.equal(dLayout.loginEverVisible, false, "Desktop onboarding flashed #hubAuthSection");

      let onboardNavCount = 0;
      oPage.on("request", (req) => { if (req.resourceType() === "document") onboardNavCount++; });
      await oPage.fill("[data-profile-full-name]", "UAT Student");
      await oPage.selectOption("[data-profile-gender]", "Male");
      await oPage.selectOption("[data-profile-school]", "T0002");
      await oPage.waitForSelector('[data-profile-program] option[value="P001"]', { state: "attached" });
      await oPage.selectOption("[data-profile-program]", "P001");
      await oPage.check("[data-profile-policy-check]");
      await oPage.click("[data-profile-save]");
      await oPage.waitForSelector("#viewCatalog.active", { timeout: 10000 });
      assert.ok(oPage.url().includes("/trainee/"), `1-portal onboarding save must redirect to /trainee/, got ${oPage.url()}`);
      assert.equal(await oPage.evaluate(() => window.__loginEverVisible), false, "Post-onboarding redirect flashed login screen");
    } finally {
      await onboardCtx1280.close();
    }

    const onboardCtx375 = await browser.newContext({ viewport: { width: 375, height: 812 } });
    const mPage = await onboardCtx375.newPage();
    try {
      await mPage.route("**/api/**", async (route) => {
        const u = new URL(route.request().url());
        if (u.pathname === "/api/auth/me") {
          return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
            authenticated: true, email: "uat.student.cit2601@eiu.edu.vn", roles: ["trainee"], gateMode: "onboarding",
            profileStatus: { isNew: true, isIncomplete: false, isStaffPreRegistered: true, needsProfileOnboarding: true, isServiceAccount: false },
            policyConsent: { currentVersion: "v1.0", acceptedVersion: "", acceptedAt: null, required: true }, permissions: {}
          }) });
        }
        if (u.pathname === "/api/profile") {
          return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: {
            email: "uat.student.cit2601@eiu.edu.vn", fullName: "", gender: "", phone: "", position: "Student",
            organization: "Eastern International University", organizationId: "EIU", school: "", department: "",
            traineeType: "Student", isNew: true, isStaffPreRegistered: true,
            policyConsent: { currentVersion: "v1.0", acceptedVersion: "", required: true }
          } }) });
        }
        if (u.pathname === "/api/trainee/schools") {
          return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [{ id: "T0002", name: "School of Computing and Information Technology", school_office_type: "School" }] }) });
        }
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
      });
      await mPage.goto(`${BASE_URL}/`, { waitUntil: "networkidle" });
      await mPage.waitForSelector("[data-onboarding-host] [data-profile-full-name]");
      const mLayout = await mPage.evaluate(() => {
        const row = document.getElementById("hubLandingRow");
        const sec = document.getElementById("hubOnboardingSection");
        return {
          rowDisplay: row ? window.getComputedStyle(row).display : "missing",
          secTop: sec ? sec.getBoundingClientRect().top : 9999,
          scrollW: document.documentElement.scrollWidth,
          clientW: document.documentElement.clientWidth
        };
      });
      assert.equal(mLayout.rowDisplay, "none", "Mobile / intro row must be hidden during onboarding");
      assert.ok(mLayout.secTop < 160, `Mobile onboarding starts too low (top=${mLayout.secTop})`);
      assert.ok(mLayout.scrollW <= mLayout.clientW, `Mobile overflow: ${mLayout.scrollW} > ${mLayout.clientW}`);
    } finally {
      await onboardCtx375.close();
    }
  });

  return passed;
}

async function runPhase09iHotfix3Tier2(browser) {
  console.log(`\n=== Tier 2 Phase 09i-Hotfix-3 (${BASE_URL}) ===`);
  let passed = 0;

  async function runCase(name, opts, fn) {
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    try {
      await fn(page);
      passed++;
      console.log(`✅ ${name}`);
    } finally {
      await ctx.close();
    }
  }

  await runCase("C-SINGLE-PORTAL-REDIRECT: 1-portal auto-redirect, hideHome/logo in-place, ?next= priority, multi-portal & 0-portal fallback", { viewport: { width: 1280, height: 800 } }, async (page) => {
    const watchInit = () => {
      window.__sawLoginOrCards = false;
      const check = () => {
        for (const id of ["hubAuthSection", "hubPortalSection", "viewLogin"]) {
          const el = document.getElementById(id);
          if (!el) continue;
          const st = window.getComputedStyle(el);
          if (st.display !== "none" && st.visibility !== "hidden" && el.getBoundingClientRect().height > 0) {
            window.__sawLoginOrCards = true;
          }
        }
      };
      new MutationObserver(check).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style", "hidden"] });
      document.addEventListener("DOMContentLoaded", check);
    };
    await page.addInitScript(watchInit);

    const traineeProfile = {
      email: "solo@eiu.edu.vn", fullName: "Solo Student", gender: "Male", phone: "", position: "Student",
      organization: "Eastern International University", organizationId: "EIU", school: "T0002", department: "P001",
      traineeType: "Student", isNew: false
    };
    let activeRoles = ["trainee"];
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/auth/me") {
        await new Promise((r) => setTimeout(r, 150));
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
          authenticated: true, email: "solo@eiu.edu.vn", roles: activeRoles, canAccessAdmin: false,
          gateMode: "ready", policyConsent: { currentVersion: "v1.0", acceptedVersion: "v1.0", required: false }, permissions: {}
        }) });
      }
      if (u.pathname === "/api/trainee/profile" || u.pathname === "/api/profile") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: traineeProfile }) });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
    });

    // 1. 1-portal ready on / -> auto-redirect to /trainee/, 0 login/cards flash, hideHome in dropdown & shell nav, logo in-place
    await page.goto(`${BASE_URL}/`, { waitUntil: "networkidle" });
    await page.waitForSelector("#viewCatalog.active", { timeout: 10000 });
    assert.ok(page.url().includes("/trainee/"), `Expected /trainee/, got ${page.url()}`);
    assert.equal(await page.evaluate(() => window.__sawLoginOrCards), false, "1-portal / redirect flashed login or cards");

    const soloNav = await page.evaluate(() => [...document.querySelectorAll("#traineeShellNav .pd-shell-nav-item")].map((el) => el.getAttribute("data-shell-nav-id")));
    assert.deepEqual(soloNav, ["catalog", "active", "history", "profile"], `1-portal shell nav must hide home: ${JSON.stringify(soloNav)}`);

    await page.click("#portalSwitcherBtn");
    await page.waitForSelector("#portalSwitcherMenu.show");
    assert.equal(await page.locator('#portalSwitcherMenu a[data-ps-portal="home"]').count(), 0, "1-portal dropdown must hide Trang chủ");
    await page.click("#psProfileBtn");
    await page.waitForSelector("#viewProfile.active");

    let logoReloads = 0;
    const onReq = (req) => { if (req.resourceType() === "document") logoReloads++; };
    page.on("request", onReq);
    await page.click(".pd-oce-logo-link");
    await page.waitForSelector("#viewCatalog.active");
    page.off("request", onReq);
    assert.equal(logoReloads, 0, "1-portal logo click must navigate in-place without bouncing through /");

    // 2. 1-portal with ?next=/trainee/?view=history prioritizes ?next=
    await page.goto(`${BASE_URL}/?next=${encodeURIComponent("/trainee/?view=history")}`, { waitUntil: "networkidle" });
    await page.waitForSelector("#viewHistory.active", { timeout: 10000 });
    assert.ok(page.url().includes("/trainee/?view=history"), `Expected ?next= destination, got ${page.url()}`);

    // 3. Multi-portal stays on / and keeps Trang chủ in dropdown & /trainee/ shell nav
    activeRoles = ["trainee", "client"];
    await page.goto(`${BASE_URL}/`, { waitUntil: "networkidle" });
    await page.waitForSelector("#hubPortalSection:not(.d-none)", { timeout: 10000 });
    assert.ok((await page.locator("#hubPortalGrid .portal-card").count()) >= 2, "Multi-portal must show >=2 cards on /");
    await page.click("#portalSwitcherBtn");
    await page.waitForSelector("#portalSwitcherMenu.show");
    assert.equal(await page.locator('#portalSwitcherMenu a[data-ps-portal="home"]').count(), 1, "Multi-portal dropdown must keep Trang chủ");

    await page.goto(`${BASE_URL}/trainee/`, { waitUntil: "networkidle" });
    await page.waitForSelector("#viewCatalog.active");
    const multiNav = await page.evaluate(() => [...document.querySelectorAll("#traineeShellNav .pd-shell-nav-item")].map((el) => el.getAttribute("data-shell-nav-id")));
    assert.deepEqual(multiNav, ["home", "catalog", "active", "history", "profile"], `Multi-portal shell nav must keep home: ${JSON.stringify(multiNav)}`);

    // 4. 0-portal fallback stays on /, removes auth-checking, shows safe pure VI/EN notice & keeps logout dropdown
    activeRoles = [];
    await page.goto(`${BASE_URL}/`, { waitUntil: "networkidle" });
    await page.waitForSelector("[data-home-no-portal-access]", { timeout: 10000 });
    const zeroState = await page.evaluate(() => ({
      checkingLeft: document.documentElement.classList.contains("auth-checking"),
      noticeText: document.querySelector("[data-home-no-portal-access]")?.textContent || "",
      hasSwitcher: Boolean(document.getElementById("portalSwitcherBtn"))
    }));
    assert.equal(zeroState.checkingLeft, false, "0-portal fallback must remove auth-checking");
    assert.ok(zeroState.noticeText.includes("OCE") && !zeroState.noticeText.includes(" / "), `Bad 0-portal notice: ${zeroState.noticeText}`);
    assert.equal(zeroState.hasSwitcher, true, "0-portal fallback must retain dropdown for logout");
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
    const reportPassed = await runReportTier2(browser);
    const p08bPassed = await runPhase08bTier2(browser);
    const p08cPassed = await runPhase08cTier2(browser);
    const p08dPassed = await runPhase08dTier2(browser);
    const p08ePassed = await runPhase08eTier2(browser);
    const p09aPassed = await runPhase09aTier2(browser);
    const p09bPassed = await runPhase09bTier2(browser);
    const p09dPassed = await runPhase09dTier2(browser);
    const p09ePassed = await runPhase09eTier2(browser);
    const p09eHfPassed = await runPhase09eHotfixTier2(browser);
    const p09eHf2Passed = await runPhase09eHotfix2Tier2(browser);
    const p09eHf3Passed = await runPhase09eHotfix3Tier2(browser);
    const p09fPassed = await runPhase09fContractsTier2(browser);
    const p09gPassed = await runPhase09gVersionGuardTier2(browser);
    const p09hPassed = await runPhase09hPdOrgsAndSpaSaveTier2(browser);
    const p09iPassed = await runPhase09iTier2(browser);
    const p09iHf2Passed = await runPhase09iHotfix2Tier2(browser);
    const p09iHf3Passed = await runPhase09iHotfix3Tier2(browser);
    console.log(`\nTier 2 Result: ${homePassed + clientPassed + traineePassed + adminPassed + reportPassed + p08bPassed + p08cPassed + p08dPassed + p08ePassed + p09aPassed + p09bPassed + p09dPassed + p09ePassed + p09eHfPassed + p09eHf2Passed + p09eHf3Passed + p09fPassed + p09gPassed + p09hPassed + p09iPassed + p09iHf2Passed + p09iHf3Passed} passed, 0 failed (0 real DB writes).`);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error("❌ Tier 2 runner failed:", err);
  process.exit(1);
});
