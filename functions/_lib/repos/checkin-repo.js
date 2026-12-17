import { psqlFindOne, psqlInsertRow, psqlSelectRows, eqTrimLower, quoteTableForKey } from "../psql-adapter.js";
import { queryPostgres } from "../postgres.js";
import { cleanEmail, nowVietnamLocal, parseVietnamDateParts, parseTimeParts, vietnamLocalToUtcMs } from "./repo-utils.js";
import { getRegistrationPsql } from "./registration-repo.js";

export async function listCheckinPlansForSectionPsql(env, sectionId, options = {}) {
  return psqlSelectRows(env, "CHECKIN_PLAN", {
    where: { "section id": String(sectionId || "").trim() },
    orderBy: options.orderBy || [{ column: "checkin date", direction: "ASC" }, { column: "checkin valid from", direction: "ASC" }],
    limit: options.limit || 100
  });
}

export async function getCheckinSlotPsql(env, slotId) {
  return psqlFindOne(env, "CHECKIN_PLAN", { "checkin slot id": String(slotId || "").trim() });
}

export async function listCheckinLogsForTraineePsql(env, email, sectionId, options = {}) {
  const where = { "trainee id": eqTrimLower(cleanEmail(email)) };
  if (sectionId) where["section id"] = String(sectionId || "").trim();
  return psqlSelectRows(env, "CHECKIN_LOG", { where, limit: options.limit || 500 });
}

export async function getCheckinLogPsql(env, email, slotId, options = {}) {
  return psqlFindOne(env, "CHECKIN_LOG", {
    "trainee id": eqTrimLower(cleanEmail(email)),
    "checkin slot id": String(slotId || "").trim()
  }, options);
}

export async function insertCheckinLogPsql(env, email, sectionId, slotId, data = {}, options = {}) {
  const clean = cleanEmail(email);
  const sid = String(sectionId || "").trim();
  const slot = String(slotId || "").trim();
  const existing = await getCheckinLogPsql(env, clean, slot, { bypassCache: true });
  if (existing) return { action: "existing", row: existing, rowCount: 0 };
  const basePayload = {
    "section attendee id": data["section attendee id"] || `${clean}_${slot}`,
    "checkin slot id": slot,
    "section id": sid,
    "trainee id": clean,
    "checkin time stamp": data["checkin time stamp"] || data["checkin timestamp"] || nowVietnamLocal()
  };
  if (data["checkin source"]) {
    try {
      return await psqlInsertRow(env, "CHECKIN_LOG", {
        ...basePayload,
        "checkin source": data["checkin source"]
      }, options);
    } catch (err) {
      if (!String(err?.message || "").includes("checkin source")) throw err;
    }
  }
  return psqlInsertRow(env, "CHECKIN_LOG", basePayload, options);
}

function buildCheckinTimeWindowPsql(slotRow) {
  const typeValue = String(slotRow["checkin type"] || slotRow["type"] || "Scheduled Check-In");
  const typeLower = typeValue.toLowerCase().trim();
  const isFlexible = typeLower.includes("flexible");
  const dateValue = slotRow["checkin date"];
  const fromValue = slotRow["checkin valid from"];
  const toValue = slotRow["checkin valid to"];

  if (!dateValue) {
    return { enforced: false, reason: "Missing check-in date; time window not enforced for this slot.", typeValue };
  }

  let dateParts = null;
  if (dateValue instanceof Date) {
    if (Number.isNaN(dateValue.getTime())) {
      return { enforced: true, valid: false, reason: "Invalid check-in date configuration.", typeValue };
    }
    const vnParts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Ho_Chi_Minh",
      year: "numeric",
      month: "numeric",
      day: "numeric"
    }).formatToParts(dateValue).reduce((acc, p) => { acc[p.type] = Number(p.value); return acc; }, {});
    dateParts = { year: vnParts.year, month: vnParts.month, day: vnParts.day };
  } else {
    dateParts = parseVietnamDateParts(dateValue);
  }

  if (!dateParts || !dateParts.year || !dateParts.month || !dateParts.day) {
    return { enforced: true, valid: false, reason: "Invalid check-in date configuration.", typeValue };
  }

  let fParts = { hour: 0, minute: 0, second: 0 };
  let tParts = { hour: 23, minute: 59, second: 59 };

  if (!isFlexible) {
    if (!fromValue || !toValue) {
      return { enforced: false, reason: "Missing scheduled check-in from/to; time window not enforced for this slot.", typeValue };
    }
    fParts = parseTimeParts(fromValue, false);
    tParts = parseTimeParts(toValue, true);
    if (!fParts || !tParts) {
      return { enforced: true, valid: false, reason: "Invalid check-in time configuration.", typeValue };
    }
  }

  const startMs = vietnamLocalToUtcMs({ ...dateParts, ...fParts });
  let endMs = vietnamLocalToUtcMs({ ...dateParts, ...tParts });
  if (endMs < startMs) endMs += 24 * 60 * 60 * 1000;

  const nowMs = Date.now();
  const formatTime = (d) => {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Ho_Chi_Minh",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false
    }).format(d).replace(",", "");
  };

  return {
    enforced: true,
    valid: true,
    isOpen: nowMs >= startMs && nowMs <= endMs,
    now: formatTime(new Date(nowMs)),
    validFrom: formatTime(new Date(startMs)),
    validTo: formatTime(new Date(endMs)),
    dateValue: String(dateValue),
    fromValue: isFlexible ? "00:00:00" : String(fromValue),
    toValue: isFlexible ? "23:59:59" : String(toValue),
    typeValue,
    rule: isFlexible ? "Flexible date-only check-in window" : "Scheduled date-and-time check-in window"
  };
}

function sanitizeCheckinPlanRow(plan) {
  if (!plan || typeof plan !== "object") return plan;
  const copy = { ...plan };
  delete copy["checkin code"];
  delete copy["checkin_code"];
  delete copy.checkinCode;
  return copy;
}

export async function getTraineeCheckinDataPsql(env, email, sectionId, options = {}) {
  const clean = cleanEmail(email);
  const safeSectionId = String(sectionId || "").trim();
  const previewAll = Boolean(options?.previewAll);

  if (!previewAll) {
    const registration = await getRegistrationPsql(env, clean, safeSectionId);
    if (!registration) {
      return {
        allowed: false,
        sectionId: safeSectionId,
        plans: [],
        logs: [],
        planCount: 0,
        logCount: 0,
        message: "Trainee is not registered for this section."
      };
    }
  }

  const rawPlans = await listCheckinPlansForSectionPsql(env, safeSectionId);
  const plans = rawPlans.map(sanitizeCheckinPlanRow);
  const logs = previewAll ? [] : await listCheckinLogsForTraineePsql(env, clean, safeSectionId);

  return {
    allowed: true,
    sectionId: safeSectionId,
    plans,
    logs,
    planCount: plans.length,
    logCount: logs.length
  };
}

export async function submitTraineeCheckinPsql(env, email, sectionId, slotId, inputCode, dryRun = true, options = {}) {
  const clean = cleanEmail(email);
  const safeSectionId = String(sectionId || "").trim();
  const safeSlotId = String(slotId || "").trim();
  const cleanInputCode = String(inputCode || "").toLowerCase().trim();
  const bypassCodeVerified = Boolean(options?.bypassCodeVerified);

  const registration = await getRegistrationPsql(env, clean, safeSectionId, { bypassCache: true });
  if (!registration) {
    return {
      status: "Forbidden",
      message: "Trainee is not registered for this section.",
      sectionId: safeSectionId,
      slotId: safeSlotId,
      checkedIn: false
    };
  }

  const slot = await getCheckinSlotPsql(env, safeSlotId);
  if (!slot || String(slot["section id"] || slot["section_id"] || "").trim() !== safeSectionId) {
    return {
      status: "Slot Not Found",
      message: "Check-in slot not found for this section.",
      sectionId: safeSectionId,
      slotId: safeSlotId,
      checkedIn: false
    };
  }

  const realCode = String(slot["checkin code"] || slot["checkin_code"] || "").toLowerCase().trim();
  if (!bypassCodeVerified && realCode !== cleanInputCode) {
    return {
      status: "Incorrect Code",
      message: "Incorrect check-in code. Please try again.",
      sectionId: safeSectionId,
      slotId: safeSlotId,
      checkedIn: false
    };
  }

  const timeWindow = buildCheckinTimeWindowPsql(slot);
  if (timeWindow.enforced && !timeWindow.valid) {
    return {
      status: "Invalid Time Window",
      message: timeWindow.reason || "Invalid check-in time window configuration.",
      sectionId: safeSectionId,
      slotId: safeSlotId,
      checkedIn: false,
      timeWindow
    };
  }
  if (timeWindow.enforced && !timeWindow.isOpen) {
    return {
      status: "Time Window Closed",
      message: `Check-in is only allowed from ${timeWindow.validFrom} to ${timeWindow.validTo}.`,
      sectionId: safeSectionId,
      slotId: safeSlotId,
      checkedIn: false,
      timeWindow
    };
  }

  const existingLog = await getCheckinLogPsql(env, clean, safeSlotId, { bypassCache: true });
  if (existingLog) {
    return {
      status: "Already Checked In",
      message: "You have already checked in for this slot.",
      sectionId: safeSectionId,
      slotId: safeSlotId,
      checkedIn: true,
      duplicate: true
    };
  }

  let dbResult = null;
  const sectionAttendeeId = `${clean}_${safeSlotId}`;
  if (!dryRun) {
    dbResult = await insertCheckinLogPsql(env, clean, safeSectionId, safeSlotId, {
      "section attendee id": sectionAttendeeId,
      "checkin time stamp": nowVietnamLocal(),
      "checkin source": "self"
    });
  }

  return {
    status: "Success",
    message: dryRun ? "Dry run OK. No check-in log was appended." : "Check-in successful!",
    sectionId: safeSectionId,
    slotId: safeSlotId,
    traineeEmail: clean,
    checkedIn: !dryRun,
    dryRun,
    bypassedCode: bypassCodeVerified,
    timeWindow,
    updatedFields: ["section attendee id", "checkin slot id", "section id", "trainee id", "checkin time stamp"],
    updatedCellCount: 5,
    googleUpdatedCells: dbResult ? 1 : 0
  };
}

export async function submitAssistedCheckinPsql(env, email, sectionId, slotId, dryRun = false) {
  const clean = cleanEmail(email);
  const safeSectionId = String(sectionId || "").trim();
  const safeSlotId = String(slotId || "").trim();

  const registration = await getRegistrationPsql(env, clean, safeSectionId, { bypassCache: true });
  if (!registration) {
    return {
      status: "Forbidden",
      message: "Trainee is not registered for this section.",
      sectionId: safeSectionId,
      slotId: safeSlotId,
      checkedIn: false
    };
  }

  const slot = await getCheckinSlotPsql(env, safeSlotId);
  if (!slot || String(slot["section id"] || slot["section_id"] || "").trim() !== safeSectionId) {
    return {
      status: "Slot Not Found",
      message: "Check-in slot not found for this section.",
      sectionId: safeSectionId,
      slotId: safeSlotId,
      checkedIn: false
    };
  }

  const existingLog = await getCheckinLogPsql(env, clean, safeSlotId, { bypassCache: true });
  if (existingLog) {
    return {
      status: "Already Checked In",
      message: "Trainee has already checked in for this slot.",
      sectionId: safeSectionId,
      slotId: safeSlotId,
      checkedIn: true,
      duplicate: true
    };
  }

  let dbResult = null;
  const sectionAttendeeId = `${clean}_${safeSlotId}`;
  if (!dryRun) {
    dbResult = await insertCheckinLogPsql(env, clean, safeSectionId, safeSlotId, {
      "section attendee id": sectionAttendeeId,
      "checkin time stamp": nowVietnamLocal(),
      "checkin source": "assisted"
    });
  }

  return {
    status: "Success",
    message: dryRun ? "Dry run OK." : "Assisted check-in recorded.",
    sectionId: safeSectionId,
    slotId: safeSlotId,
    traineeEmail: clean,
    checkedIn: !dryRun,
    dryRun,
    googleUpdatedCells: dbResult ? 1 : 0
  };
}

export async function removeAssistedCheckinPsql(env, email, sectionId, slotId) {
  const clean = cleanEmail(email);
  const safeSectionId = String(sectionId || "").trim();
  const safeSlotId = String(slotId || "").trim();
  if (!clean || !safeSectionId || !safeSlotId) {
    return { removed: false, status: "Invalid Params", message: "Missing email, sectionId, or slotId." };
  }

  const logTable = quoteTableForKey(env, "CHECKIN_LOG");
  const delRes = await queryPostgres(
    env,
    `DELETE FROM ${logTable}
     WHERE "section id" = $1
       AND "checkin slot id" = $2
       AND LOWER(TRIM("trainee id")) = $3
       AND LOWER(TRIM(COALESCE("checkin source", ''))) = 'assisted'`,
    [safeSectionId, safeSlotId, clean]
  );

  if (delRes.error) {
    if (String(delRes.error).includes("checkin source") || delRes.code === "42703") {
      return { removed: false, status: "Migration Required", message: "Missing checkin source column (run 011_add_checkin_source.sql)." };
    }
    return { removed: false, status: "Error", message: delRes.error };
  }

  if ((delRes.rowCount || 0) === 0) {
    return { removed: false, status: "Protected Or Missing", message: "Cannot uncheck self check-in or missing assisted log." };
  }

  return {
    removed: true,
    status: "Unchecked",
    message: "Assisted check-in removed.",
    sectionId: safeSectionId,
    slotId: safeSlotId,
    traineeEmail: clean
  };
}
