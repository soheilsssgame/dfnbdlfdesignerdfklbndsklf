const COLOR_SLOTS = new Set([
  "primary",
  "secondary",
  "accent",
  "surface",
  "ink",
]);
const SAFE_FONT_NAME = /^[\p{L}\p{N} _-]{1,48}$/u;
const TEMPLATE_PROFILE_OPTIONS = {
  composition: new Set(["sidebar", "two-column", "single-column", "editorial"]),
  pageOrientation: new Set(["portrait", "landscape", "square"]),
  density: new Set(["airy", "balanced", "compact"]),
  coverStyle: new Set(["minimal", "split", "full-bleed", "none"]),
  headerStyle: new Set(["plain", "rule", "band", "running"]),
  titleAlignment: new Set(["start", "center", "end"]),
  sectionTreatment: new Set(["plain", "numbered", "rule", "panel"]),
  decorativeMotif: new Set(["none", "geometric", "editorial", "organic"]),
  imageTreatment: new Set(["none", "inline", "full-bleed", "cropped-panel"]),
  backgroundTreatment: new Set([
    "layered",
    "gradient",
    "editorial-grid",
    "minimal",
  ]),
  logoPosition: new Set([
    "top-left",
    "top-right",
    "top-center",
    "bottom-left",
    "bottom-right",
  ]),
  sidebarSide: new Set(["left", "right"]),
};

function readJsonResponse(raw) {
  const text = String(raw || "").trim();
  const firstBrace = text.indexOf("{");
  const lastBrace = text.lastIndexOf("}");
  const candidates = [
    text,
    text.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1],
    firstBrace >= 0 && lastBrace > firstBrace
      ? text.slice(firstBrace, lastBrace + 1)
      : null,
  ];
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      const parsed = JSON.parse(candidate.trim());
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed))
        return parsed;
    } catch {}
  }
  return null;
}

function safeTemplateProfile(proposed) {
  if (!proposed || typeof proposed !== "object" || Array.isArray(proposed))
    return null;
  const profile = { version: 1 };
  for (const [field, allowed] of Object.entries(TEMPLATE_PROFILE_OPTIONS)) {
    if (allowed.has(proposed[field])) profile[field] = proposed[field];
  }
  const ratio = Number(proposed.sidebarRatio);
  if (Number.isFinite(ratio))
    profile.sidebarRatio = Math.max(0.22, Math.min(0.48, ratio));
  const whitespaceScale = Number(proposed.whitespaceScale);
  if (Number.isFinite(whitespaceScale))
    profile.whitespaceScale = Math.max(0.8, Math.min(1.25, whitespaceScale));
  const logoScale = Number(proposed.logoScale);
  if (Number.isFinite(logoScale))
    profile.logoScale = Math.max(0.08, Math.min(0.24, logoScale));
  for (const field of ["includeContents", "includeClosingPage"])
    if (typeof proposed[field] === "boolean") profile[field] = proposed[field];
  if (proposed.referencePages && typeof proposed.referencePages === "object") {
    const pageMap = {};
    for (const field of [
      "coverPage",
      "contentsPage",
      "sectionDividerPage",
      "bodyPage",
      "closingPage",
    ]) {
      const value = proposed.referencePages[field];
      if (value === null) pageMap[field] = null;
      else if (Number.isInteger(value) && value >= 1 && value <= 200)
        pageMap[field] = value;
    }
    if (Object.keys(pageMap).length) profile.referencePages = pageMap;
  }
  if (
    !profile.composition ||
    !profile.pageOrientation ||
    !profile.density ||
    !profile.sectionTreatment
  )
    return null;
  return profile;
}

function safeModelDesign(proposed, current = {}) {
  if (!proposed || typeof proposed !== "object" || Array.isArray(proposed))
    return null;
  const next = {
    ...current,
    colors: Array.isArray(current.colors)
      ? current.colors.map((color) => ({ ...color }))
      : [],
  };
  for (const key of ["name", "tagline", "tone", "notes"]) {
    if (typeof proposed[key] === "string") {
      const limit = key === "notes" ? 5_000 : key === "tagline" ? 500 : 180;
      next[key] = proposed[key].trim().slice(0, limit);
    }
  }
  if (
    typeof proposed.font === "string" &&
    SAFE_FONT_NAME.test(proposed.font.trim())
  )
    next.font = proposed.font.trim();
  const templateProfile = safeTemplateProfile(proposed.templateProfile);
  if (templateProfile) next.templateProfile = templateProfile;
  if (Array.isArray(proposed.colors)) {
    for (const color of proposed.colors.slice(0, 5)) {
      if (
        !COLOR_SLOTS.has(color?.id) ||
        !/^#[\da-f]{6}$/i.test(color.value || "")
      )
        continue;
      const existingIndex = next.colors.findIndex(
        (item) => item.id === color.id,
      );
      const nextColor = {
        id: color.id,
        name:
          typeof color.name === "string" ? color.name.slice(0, 50) : color.id,
        value: color.value.toUpperCase(),
      };
      if (existingIndex >= 0)
        next.colors[existingIndex] = {
          ...next.colors[existingIndex],
          ...nextColor,
        };
      else if (next.colors.length < 8) next.colors.push(nextColor);
    }
  }
  return JSON.stringify(next) === JSON.stringify(current) ? null : next;
}

export function parseModelResponse(raw, currentDesign = {}) {
  const parsed = readJsonResponse(raw);
  if (!parsed) return { content: String(raw || "").trim(), design: null };
  const questions = Array.isArray(parsed.questions)
    ? parsed.questions
        .filter((question) => typeof question === "string")
        .map((question) => question.trim().slice(0, 300))
        .filter(Boolean)
        .slice(0, 3)
    : [];
  const content =
    typeof parsed.content === "string" ? parsed.content.trim() : "";
  if (!content && questions.length)
    return { content: "", design: null, questions };
  if (!content) return { content: "", design: null, questions: [] };
  return {
    content,
    design: safeModelDesign(parsed.design, currentDesign),
    questions: [],
  };
}
