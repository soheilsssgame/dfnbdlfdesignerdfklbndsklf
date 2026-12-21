const LAYOUTS = {
  cards: { template: "list-grid-candy-card-lite", family: "list" },

  steps: { template: "list-row-simple-horizontal-arrow", family: "sequence" },
  timeline: { template: "sequence-timeline-simple", family: "sequence" },
  chart: { template: "chart-column-simple", family: "chart" },
  diagram: { template: "mermaid-flowchart", family: "diagram" },
};

export const INFOGRAPHIC_LAYOUTS = [
  {
    id: "auto",
    label: "پیشنهاد هوشمند",
    description: "انتخاب چیدمان از روی نوع محتوا",
  },
  {
    id: "cards",
    label: "کارت‌های اطلاعاتی",
    description: "برای نکته‌ها و ویژگی‌ها",
  },
  {
    id: "steps",
    label: "مسیر مرحله‌ای",
    description: "برای فرایند و اقدام‌ها",
  },
  {
    id: "timeline",
    label: "خط زمانی",
    description: "برای ترتیب زمانی یا مراحل",
  },
  {
    id: "chart",
    label: "نمودار ستونی",
    description: "فقط برای دادهٔ عددی مستند",
  },
  {
    id: "diagram",
    label: "نمودار ارتباطی",
    description: "فقط با جدول صریحِ مبدأ و مقصد",
  },
];

function toLatinDigits(value) {
  return String(value).replace(/[۰-۹٠-٩]/g, (digit) => {
    const code = digit.charCodeAt(0);
    return String(code >= 0x6f0 ? code - 0x6f0 : code - 0x660);
  });
}

function parseNumber(value) {
  const normalized = toLatinDigits(value)
    .replace(/[٬,،\s]/g, "")
    .replace(/٫/g, ".")
    .replace(/٪/g, "%");
  if (!/^-?\d+(?:\.\d+)?%?$/.test(normalized)) return null;
  const result = Number.parseFloat(normalized.replace(/%$/, ""));
  return Number.isFinite(result) ? result : null;
}

function parseTable(lines) {
  const rows = [];
  for (const line of lines) {
    const cells = line
      .trim()
      .replace(/^\||\|$/g, "")
      .split("|")
      .map((cell) => cell.trim());
    if (cells.length > 1 && !cells.every((cell) => /^:?-{2,}:?$/.test(cell)))
      rows.push(cells);
  }
  if (rows.length < 2) return null;
  const headers = rows[0];
  const numericColumn = headers.findIndex((_, column) =>
    rows
      .slice(1)
      .every((row) => row[column] && parseNumber(row[column]) !== null),
  );
  const labelColumn = headers.findIndex(
    (_, column) => column !== numericColumn,
  );
  const values =
    numericColumn >= 0 && labelColumn >= 0
      ? rows.slice(1).map((row) => ({
          label: row[labelColumn],
          value: parseNumber(row[numericColumn]),
        }))
      : [];
  const normalizeHeader = (header) =>
    String(header)
      .normalize("NFKC")
      .replace(/[\u064A\u0649]/g, "ی")
      .replace(/\u0643/g, "ک")
      .replace(/[\s‌ٔ/\\_-]/g, "")
      .toLocaleLowerCase("fa-IR");
  const fromHeaders = new Set(["از", "مبدا", "منبع", "پیشنیاز", "from", "source"]);
  const toHeaders = new Set(["به", "مقصد", "هدف", "وابسته", "پساز", "to", "target"]);
  const fromColumn = headers.findIndex((header) => fromHeaders.has(normalizeHeader(header)));
  const toColumn = headers.findIndex((header) => toHeaders.has(normalizeHeader(header)));
  const relations =
    fromColumn >= 0 && toColumn >= 0 && fromColumn !== toColumn
      ? rows
          .slice(1)
          .map((row) => ({
            from: String(row[fromColumn] || "").trim(),
            to: String(row[toColumn] || "").trim(),
            label: String(
              row.find((_, index) => index !== fromColumn && index !== toColumn) || "",
            ).trim(),
          }))
          .filter((relation) => relation.from && relation.to)
      : [];
  return {
    headers,
    rows: rows.slice(1),
    values,
    relations,
    measure: numericColumn >= 0 ? headers[numericColumn] : "",
  };
}

function collectContent(markdown) {
  const lines = String(markdown || "").split(/\r?\n/);
  const headings = [];
  const items = [];
  const tableLines = [];
  const paragraphs = [];
  let hasOrderedItems = false;
  let hasUnorderedItems = false;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("|")) {
      tableLines.push(line);
      continue;
    }
    const heading = line.match(/^#{1,3}\s+(.+)$/);
    if (heading) {
      headings.push(heading[1].trim());
      continue;
    }
    const listItem = line.match(/^(?:[-*+]\s+|\d+[.)]\s+)(.+)$/);
    if (listItem) {
      const numbered = /^\d+[.)]\s+/.test(line);
      hasOrderedItems ||= numbered;
      hasUnorderedItems ||= !numbered;
      const text = listItem[1].replace(/\*\*/g, "").trim();
      const [label, ...rest] = text.split(/[.!?؟؛:،]\s+/);
      items.push({
        label: (label || text).slice(0, 72),
        desc: rest.join(". ").slice(0, 220),
      });
      continue;
    }
    paragraphs.push(line.replace(/\*\*/g, ""));
  }

  const table = tableLines.length ? parseTable(tableLines) : null;
  if (!items.length && table?.rows.length) {
    for (const row of table.rows) {
      items.push({
        label: (row[0] || "").slice(0, 72),
        desc: row.slice(1).join(" · ").slice(0, 220),
      });
    }
  }
  if (!items.length) {
    for (const paragraph of paragraphs) {
      const compact = paragraph.replace(/\s+/g, " ").trim();
      if (!compact) continue;
      const [label, ...rest] = compact.split(/[.!?؟؛:،]\s+/);
      items.push({
        label: (label || compact).slice(0, 72),
        desc: rest.join(". ").slice(0, 220),
      });
    }
  }

  return {
    headings,
    items,
    paragraphs,
    table,
    hasOrderedItems,
    hasUnorderedItems,
  };
}

export function createInfographicSpec({
  title = "",
  subtitle = "",
  content = "",
  layout = "cards",
} = {}) {
  const extracted = collectContent(content);
  const numericValues = extracted.table?.values || [];
  const requestedLayout =
    layout === "auto" || LAYOUTS[layout] ? layout : "cards";
  const selectedLayout =
    requestedLayout === "auto"
      ? extracted.table?.relations?.length >= 2
        ? "diagram"
        : numericValues.length >= 2 && extracted.table?.headers.length >= 2
          ? "chart"
          : extracted.hasOrderedItems && extracted.items.length > 1
            ? "steps"
            : "cards"
      : requestedLayout;
  const hasChartData = numericValues.length >= 2;
  const hasDiagramData = (extracted.table?.relations?.length || 0) >= 2;
  const safeLayout =
    (selectedLayout === "chart" && !hasChartData) ||
    (selectedLayout === "diagram" && !hasDiagramData)
      ? "cards"
      : selectedLayout;
  const itemSource =
    safeLayout === "chart"
      ? numericValues.slice(0, 12).map(({ label, value }) => ({ label, value }))
      : safeLayout === "diagram"
        ? (extracted.table?.relations || []).slice(0, 30)
        : extracted.items.slice(0, 8);
  const warnings = [];
  if (!itemSource.length)
    warnings.push("برای ساخت اینفوگرافی، محتوا یا فهرستی اضافه کن.");
  if (safeLayout !== "diagram" && extracted.items.length > 8)
    warnings.push(
      "برای خوانایی، در این طرح فقط ۸ مورد اول نمایش داده می‌شود؛ متن کامل در سند باقی می‌ماند.",
    );
  if (selectedLayout === "chart" && !hasChartData)
    warnings.push(
      "دادهٔ عددی کافی از جدول پیدا نشد؛ برای جلوگیری از ساخت نمودار گمراه‌کننده، چیدمان کارت‌ها انتخاب شد.",
    );
  if (extracted.table && !hasChartData && selectedLayout === "chart")
    warnings.push(
      "جدول عددهای معتبرِ هم‌ستون ندارد؛ مقادیر به نمودار تبدیل نشدند.",
    );
  if (safeLayout === "chart" && numericValues.length > 12)
    warnings.push(
      "برای خوانایی، فقط ۱۲ مقدار نخست نمایش داده می‌شود؛ جدول کامل در سند باقی می‌ماند.",
    );
  if (safeLayout === "chart" && extracted.table?.headers.length > 2)
    warnings.push(
      "این نمودار یک ستون عددی را نشان می‌دهد؛ ستون‌های دیگر در متن اصلی باقی می‌مانند.",
    );
  if (selectedLayout === "diagram" && !hasDiagramData)
    warnings.push(
      "برای رسم رابطه‌ها، جدول باید ستون‌های صریح «از» و «به» و دست‌کم دو رابطه داشته باشد؛ نمودار ساخته نشد.",
    );
  if (safeLayout === "diagram" && (extracted.table?.relations?.length || 0) > 30)
    warnings.push(
      "برای خوانایی، فقط ۳۰ رابطهٔ نخست نمایش داده می‌شود؛ جدول کامل در سند باقی می‌ماند.",
    );

  const safeTitle = String(
    title || extracted.headings[0] || "اینفوگرافیک",
  ).slice(0, 120);
  const safeDesc = String(subtitle || extracted.paragraphs[0] || "").slice(
    0,
    180,
  );
  const data =
    safeLayout === "diagram"
      ? {
          title: safeTitle,
          desc: safeDesc,
          relations: itemSource,
        }
      : safeLayout === "chart"
        ? {
          title: safeTitle,
          desc: [safeDesc, extracted.table?.measure]
            .filter(Boolean)
            .join(" · ")
            .slice(0, 180),
          values: itemSource,
        }
      : safeLayout === "timeline"
        ? {
            title: safeTitle,
            desc: safeDesc,
            sequences: itemSource.map((item) => ({
              label: item.label,
              desc: item.desc,
              time: "",
            })),
          }
        : safeLayout === "steps"
          ? {
              title: safeTitle,
              desc: safeDesc,
              items: itemSource.map((item, index) => ({
                label: item.label,
                desc: item.desc,
                index: index + 1,
              })),
            }
          : {
              title: safeTitle,
              desc: safeDesc,
              items: itemSource,
            };
  if (safeLayout === "steps") data.lists = itemSource;

  return {
    version: 1,
    layout: safeLayout,
    requestedLayout,
    template: LAYOUTS[safeLayout].template,
    family: LAYOUTS[safeLayout].family,
    data,
    itemCount: itemSource.length,
    sourceTable: extracted.table,
    warnings,
  };
}

export function infographicFilename(value = "infographic") {
  return (
    String(value)
      .normalize("NFKC")
      .replace(/[^\p{L}\p{N} _-]/gu, "")
      .trim()
      .replace(/\s+/g, "-")
      .slice(0, 72) || "infographic"
  );
}
