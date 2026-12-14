/**
 * Pure domain helpers for normalizing survey question types and aggregating responses.
 */

export function normalizeQuestionType(raw) {
  return String(raw || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
}

export function parseSemicolonOptions(optionsStr) {
  if (!optionsStr) return [];
  return String(optionsStr)
    .split(/[;\r\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function parseScaleRange(optionsStr) {
  let min = 1;
  let max = 5;
  let explicit = false;
  if (optionsStr) {
    const nums = String(optionsStr)
      .match(/\b\d+\b/g)
      ?.map((s) => parseInt(s, 10))
      .filter((n) => Number.isFinite(n) && n >= 0 && n <= 100);
    if (nums && nums.length >= 2) {
      min = Math.min(...nums);
      max = Math.max(...nums);
      explicit = true;
    } else if (nums && nums.length === 1 && nums[0] > 1) {
      min = 1;
      max = nums[0];
      explicit = true;
    }
  }
  return { min, max, explicit };
}

export function parseMultiAnswerTokens(ansStr, declaredOptions = []) {
  if (!ansStr) return [];
  const trimmed = String(ansStr).trim();
  if (!trimmed) return [];

  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed.map((v) => String(v ?? "").trim()).filter(Boolean);
      }
    } catch (_) {}
  }

  // If any declared option contains a comma, split strictly on semicolons/newlines
  // so options like "Leadership, Management" are never torn apart.
  const optionsContainComma = declaredOptions.some((opt) => opt.includes(","));
  const splitter = optionsContainComma ? /[;\r\n]+/ : /,\s*|;\s*|\r?\n/;
  return trimmed.split(splitter).map((s) => s.trim()).filter(Boolean);
}

export function aggregateQuestion(q, mappingSubs = [], responsesBySubmission = {}) {
  const normType = normalizeQuestionType(q.type);
  let kind = "text";
  if (normType === "radio") kind = "single";
  else if (normType === "checkbox") kind = "multi";
  else if (normType === "scale" || normType === "rating") kind = "scale";
  else if (normType === "nps") kind = "nps";
  else if (normType === "text" || normType === "short_text" || normType === "long_text") kind = "text";
  else kind = "text"; // unknown types fallback to text

  let answeredCount = 0;

  if (kind === "single") {
    const declaredOptions = parseSemicolonOptions(q.options);
    const countMap = {};
    declaredOptions.forEach((opt) => { countMap[opt] = 0; });

    for (const sub of mappingSubs) {
      const subAnswers = responsesBySubmission[sub.submissionId] || {};
      const rawAns = subAnswers[q.questionId];
      if (rawAns === undefined || rawAns === null || String(rawAns).trim() === "") continue;
      answeredCount++;
      const ansStr = String(rawAns).trim();
      countMap[ansStr] = (countMap[ansStr] || 0) + 1;
    }

    const allOptions = Array.from(new Set([...declaredOptions, ...Object.keys(countMap)]));
    const options = allOptions.map((opt) => ({
      label: opt,
      count: countMap[opt] || 0,
      percent: answeredCount > 0 ? Math.round(((countMap[opt] || 0) / answeredCount) * 1000) / 10 : 0
    }));

    return {
      questionId: q.questionId,
      text: q.text,
      type: normType || "radio",
      kind: "single",
      optionsStr: q.options,
      answered: answeredCount,
      options,
      distribution: countMap
    };
  }

  if (kind === "multi") {
    const declaredOptions = parseSemicolonOptions(q.options);
    const countMap = {};
    declaredOptions.forEach((opt) => { countMap[opt] = 0; });

    for (const sub of mappingSubs) {
      const subAnswers = responsesBySubmission[sub.submissionId] || {};
      const rawAns = subAnswers[q.questionId];
      if (rawAns === undefined || rawAns === null || String(rawAns).trim() === "") continue;
      answeredCount++;
      const ansStr = String(rawAns).trim();

      const selectedThisSub = new Set();
      const tokens = parseMultiAnswerTokens(ansStr, declaredOptions);

      for (const opt of declaredOptions) {
        if (tokens.includes(opt) || ansStr === opt) {
          selectedThisSub.add(opt);
        }
      }

      for (const token of tokens) {
        let matched = false;
        for (const opt of declaredOptions) {
          if (opt.toLowerCase() === token.toLowerCase()) {
            selectedThisSub.add(opt);
            matched = true;
            break;
          }
        }
        if (!matched && token) {
          selectedThisSub.add(token);
        }
      }

      for (const chosen of selectedThisSub) {
        countMap[chosen] = (countMap[chosen] || 0) + 1;
      }
    }

    const allOptions = Array.from(new Set([...declaredOptions, ...Object.keys(countMap)]));
    const options = allOptions.map((opt) => ({
      label: opt,
      count: countMap[opt] || 0,
      percent: answeredCount > 0 ? Math.round(((countMap[opt] || 0) / answeredCount) * 1000) / 10 : 0
    }));

    return {
      questionId: q.questionId,
      text: q.text,
      type: normType || "checkbox",
      kind: "multi",
      optionsStr: q.options,
      answered: answeredCount,
      options,
      distribution: countMap
    };
  }

  if (kind === "scale") {
    const parsedRange = parseScaleRange(q.options);
    let min = parsedRange.min;
    let max = parsedRange.max;
    const countMap = {};
    let ratingSum = 0;
    let ratingCount = 0;
    const observedRatings = [];

    for (const sub of mappingSubs) {
      const subAnswers = responsesBySubmission[sub.submissionId] || {};
      const rawAns = subAnswers[q.questionId];
      if (rawAns === undefined || rawAns === null || String(rawAns).trim() === "") continue;
      const num = parseFloat(String(rawAns).trim());
      if (!Number.isFinite(num)) continue;
      answeredCount++;
      ratingSum += num;
      ratingCount++;
      const key = Math.round(num);
      observedRatings.push(key);
      countMap[key] = (countMap[key] || 0) + 1;
    }

    if (observedRatings.length > 0) {
      min = Math.min(min, ...observedRatings);
      max = Math.max(max, ...observedRatings);
    }
    if (!parsedRange.explicit && max < 5 && min >= 1) {
      max = 5;
    }

    const levels = [];
    for (let lvl = min; lvl <= max; lvl++) {
      levels.push(lvl);
      if (countMap[lvl] === undefined) countMap[lvl] = 0;
    }

    const average = ratingCount > 0 ? Math.round((ratingSum / ratingCount) * 10) / 10 : 0;
    const options = levels.map((lvl) => ({
      label: `${lvl} sao`,
      level: lvl,
      count: countMap[lvl] || 0,
      percent: answeredCount > 0 ? Math.round(((countMap[lvl] || 0) / answeredCount) * 1000) / 10 : 0
    }));

    return {
      questionId: q.questionId,
      text: q.text,
      type: normType || "scale",
      kind: "scale",
      optionsStr: q.options,
      min,
      max,
      average,
      answered: answeredCount,
      options,
      distribution: countMap
    };
  }

  if (kind === "nps") {
    const countMap = {};
    for (let lvl = 0; lvl <= 10; lvl++) {
      countMap[lvl] = 0;
    }
    let sum = 0;
    let npsCount = 0;
    let promoterCount = 0;
    let passiveCount = 0;
    let detractorCount = 0;

    for (const sub of mappingSubs) {
      const subAnswers = responsesBySubmission[sub.submissionId] || {};
      const rawAns = subAnswers[q.questionId];
      if (rawAns === undefined || rawAns === null || String(rawAns).trim() === "") continue;
      const num = parseInt(String(rawAns).trim(), 10);
      if (!Number.isFinite(num) || num < 0 || num > 10) continue;
      answeredCount++;
      sum += num;
      npsCount++;
      countMap[num] = (countMap[num] || 0) + 1;
      if (num >= 9) promoterCount++;
      else if (num >= 7) passiveCount++;
      else detractorCount++;
    }

    const promoterPct = answeredCount > 0 ? Math.round((promoterCount / answeredCount) * 1000) / 10 : 0;
    const passivePct = answeredCount > 0 ? Math.round((passiveCount / answeredCount) * 1000) / 10 : 0;
    const detractorPct = answeredCount > 0 ? Math.round((detractorCount / answeredCount) * 1000) / 10 : 0;
    const npsScore = Math.round(promoterPct - detractorPct);
    const average = npsCount > 0 ? Math.round((sum / npsCount) * 10) / 10 : 0;

    const options = Array.from({ length: 11 }, (_, i) => ({
      label: String(i),
      level: i,
      count: countMap[i] || 0,
      percent: answeredCount > 0 ? Math.round(((countMap[i] || 0) / answeredCount) * 1000) / 10 : 0
    }));

    return {
      questionId: q.questionId,
      text: q.text,
      type: normType || "nps",
      kind: "nps",
      optionsStr: q.options,
      npsScore,
      average,
      answered: answeredCount,
      groups: {
        promoters: { count: promoterCount, percent: promoterPct },
        passives: { count: passiveCount, percent: passivePct },
        detractors: { count: detractorCount, percent: detractorPct }
      },
      options,
      distribution: countMap
    };
  }

  // Default: text quotes (for text, short_text, long_text, and unknown types)
  const texts = [];
  for (const sub of mappingSubs) {
    const subAnswers = responsesBySubmission[sub.submissionId] || {};
    const rawAns = subAnswers[q.questionId];
    if (rawAns === undefined || rawAns === null || String(rawAns).trim() === "") continue;
    answeredCount++;
    const ansStr = String(rawAns).trim();
    texts.push({
      text: ansStr,
      email: sub.email || "",
      submittedAt: sub.submittedAt || ""
    });
  }

  texts.sort((a, b) => Date.parse(b.submittedAt || 0) - Date.parse(a.submittedAt || 0));

  return {
    questionId: q.questionId,
    text: q.text,
    type: normType || "text",
    kind: "text",
    optionsStr: q.options,
    answered: answeredCount,
    texts
  };
}
