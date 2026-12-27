const ALLOWED = {
  composition: new Set(["sidebar", "two-column", "single-column", "editorial"]),
  pageOrientation: new Set(["portrait", "landscape", "square"]),
  density: new Set(["airy", "balanced", "compact"]),
  coverStyle: new Set(["minimal", "split", "full-bleed", "none"]),
  headerStyle: new Set(["plain", "rule", "band", "running"]),
  titleAlignment: new Set(["start", "center", "end"]),
  sectionTreatment: new Set(["plain", "numbered", "rule", "panel"]),
  decorativeMotif: new Set(["none", "geometric", "editorial", "organic"]),
  imageTreatment: new Set(["none", "inline", "full-bleed", "cropped-panel"]),
  sidebarSide: new Set(["left", "right"]),
};
const COLOR_IDS = new Set(["primary", "secondary", "accent", "surface", "ink"]);
const OUTPUT_FORMATS = new Set([
  "docx",
  "magazine",
  "booklet",
  "presentation",
  "web",
  "social",
  "infographic",
  "custom",
]);

function safeProfile(profile) {
  if (!profile || typeof profile !== "object" || Array.isArray(profile))
    return null;
  const next = {};
  for (const [key, allowed] of Object.entries(ALLOWED))
    if (allowed.has(profile[key])) next[key] = profile[key];
  for (const key of ["includeContents", "includeClosingPage"])
    if (typeof profile[key] === "boolean") next[key] = profile[key];
  if (profile.referencePages && typeof profile.referencePages === "object") {
    const pages = {};
    for (const key of [
      "coverPage",
      "contentsPage",
      "sectionDividerPage",
      "bodyPage",
      "closingPage",
    ]) {
      const value = profile.referencePages[key];
      if (value === null) pages[key] = null;
      else if (Number.isInteger(value) && value >= 1 && value <= 200)
        pages[key] = value;
    }
    if (Object.keys(pages).length) next.referencePages = pages;
  }
  for (const key of ["sidebarRatio", "whitespaceScale"]) {
    const value = Number(profile[key]);
    if (Number.isFinite(value))
      next[key] =
        key === "sidebarRatio"
          ? Math.max(0.22, Math.min(0.48, value))
          : Math.max(0.8, Math.min(1.25, value));
  }
  return Object.keys(next).length ? next : null;
}

function summarizeStructure(content = "") {
  const sections = [];
  let current = {
    level: 0,
    paragraphs: 0,
    bullets: 0,
    numbered: 0,
    tables: [],
  };
  const addCurrent = () => {
    if (
      current.level ||
      current.paragraphs ||
      current.bullets ||
      current.numbered ||
      current.tables.length
    )
      sections.push(current);
  };
  for (const line of String(content).slice(0, 120_000).split(/\r?\n/)) {
    const heading = line.match(/^\s*(#{1,3})\s+/);
    if (heading) {
      addCurrent();
      current = {
        level: heading[1].length,
        paragraphs: 0,
        bullets: 0,
        numbered: 0,
        tables: [],
      };
    } else if (/^\s*\|/.test(line)) {
      const columns = Math.max(1, line.split("|").length - 2);
      if (current.tables.length < 8) current.tables.push(columns);
    } else if (/^\s*(?:[-*+]\s+)/.test(line)) current.bullets += 1;
    else if (/^\s*\d+[.)]\s+/.test(line)) current.numbered += 1;
    else if (line.trim()) current.paragraphs += 1;
  }
  addCurrent();
  const bounded = sections.slice(0, 40).map((section) => ({
    level: Math.max(0, Math.min(3, section.level)),
    paragraphs: Math.min(section.paragraphs, 30),
    bullets: Math.min(section.bullets, 40),
    numbered: Math.min(section.numbered, 40),
    tables: section.tables.slice(0, 8).map((columns) => Math.min(columns, 16)),
  }));
  return {
    sectionCount: bounded.length,
    sections: bounded,
    totalWords: Math.min(
      20_000,
      (String(content).match(/[\p{L}\p{N}]+/gu) || []).length,
    ),
  };
}

export function buildApprovedDesignMemory(
  content,
  design = {},
  outputFormat = "docx",
  approvedAt = new Date().toISOString(),
) {
  const colors = Array.isArray(design?.colors)
    ? design.colors
        .filter(
          (color) =>
            COLOR_IDS.has(color?.id) &&
            /^#[\da-f]{6}$/i.test(color.value || ""),
        )
        .slice(0, 5)
        .map(({ id, value }) => ({ id, value: value.toUpperCase() }))
    : [];
  const font = /^[\p{L}\p{N} _-]{1,48}$/u.test(design?.font || "")
    ? design.font.trim()
    : "";
  return {
    version: 1,
    approvedAt:
      typeof approvedAt === "string" && approvedAt.length <= 40
        ? approvedAt
        : new Date().toISOString(),
    outputFormat: OUTPUT_FORMATS.has(outputFormat) ? outputFormat : "docx",
    style: {
      ...(font ? { font } : {}),
      colors,
      templateProfile: safeProfile(design?.templateProfile),
    },
    structure: summarizeStructure(content),
  };
}

export function requestsApprovedStyleReuse(instruction = "") {
  const text = String(instruction)
    .normalize("NFKC")
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک");
  return /(?:طبق|بر\s*اساس|برمبنای|مثل|همانند)\s*(?:همان|همون|سبک|قالب|طراحی|نسخه)|(?:همان|همون)\s*(?:سبک|قالب|طراحی|نسخه)\s*(?:قبلی|تأییدشده|تاییدشده)|همون.{0,24}(?:تأیید|تایید)|(?:same|previous|approved)\s+(?:design|style|layout)/iu.test(
    text,
  );
}

export function sanitizeApprovedDesignMemory(memory) {
  if (!memory || typeof memory !== "object" || Array.isArray(memory))
    return null;
  const style =
    memory.style && typeof memory.style === "object" ? memory.style : {};
  const structure =
    memory.structure && typeof memory.structure === "object"
      ? memory.structure
      : {};
  const sections = Array.isArray(structure.sections)
    ? structure.sections.slice(0, 40).map((section) => ({
        level: Number.isInteger(section?.level)
          ? Math.max(0, Math.min(3, section.level))
          : 0,
        paragraphs: Number.isInteger(section?.paragraphs)
          ? Math.max(0, Math.min(30, section.paragraphs))
          : 0,
        bullets: Number.isInteger(section?.bullets)
          ? Math.max(0, Math.min(40, section.bullets))
          : 0,
        numbered: Number.isInteger(section?.numbered)
          ? Math.max(0, Math.min(40, section.numbered))
          : 0,
        tables: Array.isArray(section?.tables)
          ? section.tables
              .slice(0, 8)
              .map((columns) =>
                Number.isInteger(columns)
                  ? Math.max(1, Math.min(16, columns))
                  : 1,
              )
          : [],
      }))
    : [];
  const colors = Array.isArray(style.colors)
    ? style.colors
        .filter(
          (color) =>
            COLOR_IDS.has(color?.id) &&
            /^#[\da-f]{6}$/i.test(color.value || ""),
        )
        .slice(0, 5)
        .map(({ id, value }) => ({ id, value: value.toUpperCase() }))
    : [];
  const parsedApprovalDate =
    typeof memory.approvedAt === "string" && memory.approvedAt.length <= 40
      ? Date.parse(memory.approvedAt)
      : NaN;
  const approvedAt = Number.isFinite(parsedApprovalDate)
    ? new Date(parsedApprovalDate).toISOString()
    : "";
  const result = {
    version: 1,
    approvedAt,
    outputFormat: OUTPUT_FORMATS.has(memory.outputFormat)
      ? memory.outputFormat
      : "docx",
    style: {
      ...(/^[\p{L}\p{N} _-]{1,48}$/u.test(style.font || "")
        ? { font: style.font.trim() }
        : {}),
      colors,
      templateProfile: safeProfile(style.templateProfile),
    },
    structure: {
      sectionCount: Math.min(
        40,
        Math.max(0, Number(structure.sectionCount) || sections.length),
      ),
      sections,
      totalWords: Math.min(
        20_000,
        Math.max(0, Number(structure.totalWords) || 0),
      ),
    },
  };
  return JSON.stringify(result).length <= 12_000 ? result : null;
}
