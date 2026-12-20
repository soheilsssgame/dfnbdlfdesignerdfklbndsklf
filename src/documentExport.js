const DEFAULT_COLORS = {
  primary: "#273975",
  secondary: "#7967D8",
  accent: "#E5A865",
  surface: "#EFF2FC",
  ink: "#252B40",
};
const FONT_OPTIONS = new Set(["Vazirmatn", "Tahoma", "Arial"]);

function customFontFace(brand = {}) {
  const data = brand.customFontData;
  const family = brand.customFontName;
  const format = brand.customFontFormat;
  if (
    !/^[\p{L}\p{N} _-]{1,48}$/u.test(family || "") ||
    !["woff2", "woff", "truetype", "opentype"].includes(format) ||
    !/^data:font\/(?:woff2|woff|ttf|otf);base64,[A-Za-z0-9+/=]+$/.test(
      data || "",
    )
  )
    return "";
  return `@font-face{font-family:"${family}";src:url("${data}") format("${format}");font-weight:100 900;font-style:normal;font-display:swap}`;
}

export function brandTokens(brand = {}) {
  const colors = Object.fromEntries(
    Object.entries(DEFAULT_COLORS).map(([id, fallback]) => {
      const candidate = brand.colors?.find((item) => item.id === id)?.value;
      return [
        id,
        /^#[\da-f]{6}$/i.test(candidate || "") ? candidate : fallback,
      ];
    }),
  );
  const customFont = /^[\p{L}\p{N} _-]{1,48}$/u.test(brand.font || "");
  const font = FONT_OPTIONS.has(brand.font)
    ? brand.font
    : customFont
      ? brand.font
      : "Vazirmatn";
  return { ...colors, font };
}

export function escapeHtml(value = "") {
  return String(value).replace(
    /[&<>"']/g,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        character
      ],
  );
}

export function renderMarkdownHtml(markdown = "") {
  const lines = String(markdown).split(/\r?\n/);
  const html = [];
  let listOpen = false;
  const closeList = () => {
    if (listOpen) html.push("</ul>");
    listOpen = false;
  };
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (/^\s*-\s+/.test(line)) {
      if (!listOpen) html.push('<ul class="content-list">');
      listOpen = true;
      html.push(`<li>${inlineMarkdown(line.replace(/^\s*-\s+/, ""))}</li>`);
      continue;
    }
    closeList();
    if (!line.trim()) continue;
    if (line.trim().startsWith("|")) {
      const rows = [];
      while (index < lines.length && lines[index].trim().startsWith("|")) {
        rows.push(
          lines[index++]
            .split("|")
            .slice(1, -1)
            .map((cell) => cell.trim()),
        );
      }
      index--;
      const contentRows = rows.filter(
        (row) => !row.every((cell) => /^:?-{2,}:?$/.test(cell)),
      );
      if (contentRows.length) {
        const renderRow = (cells, tag) =>
          `<tr>${cells.map((cell) => `<${tag}>${inlineMarkdown(cell)}</${tag}>`).join("")}</tr>`;
        html.push(
          `<table><thead>${renderRow(contentRows[0], "th")}</thead><tbody>${contentRows
            .slice(1)
            .map((row) => renderRow(row, "td"))
            .join("")}</tbody></table>`,
        );
      }
      continue;
    }
    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      const level = Math.min(heading[1].length + 1, 4);
      html.push(`<h${level}>${inlineMarkdown(heading[2])}</h${level}>`);
    } else {
      html.push(`<p>${inlineMarkdown(line)}</p>`);
    }
  }
  closeList();
  return html.join("\n");
}

function inlineMarkdown(value) {
  return escapeHtml(value).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
}

function safeLogoSource(logo) {
  return /^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(logo || "")
    ? logo
    : "";
}

function templateResumeProfile(project, brand = {}) {
  const asset = project.references?.find(
    (item) => item.role === "template" && item.extractedText,
  );
  if (
    !asset ||
    !/رزومه|سوابق شغلی|مهارت(?:های|‌های) تخصصی/i.test(asset.extractedText)
  )
    return null;
  const tokens = brandTokens(brand);
  const fallback = {
    background: tokens.surface,
    primary: tokens.primary,
    accent: tokens.accent,
    sidebarSide: "right",
    sidebarRatio: 0.36,
    source: "brand-fallback",
    font: tokens.font,
    customFontFace: customFontFace(brand),
  };
  const match = asset.extractedText.match(
    /\[rolenegar-template-style:(\{[^\]]+\})\]/,
  );
  if (!match) return fallback;
  try {
    const profile = JSON.parse(match[1]);
    if (
      ![profile.background, profile.primary, profile.accent].every((value) =>
        /^#[0-9A-F]{6}$/i.test(value || ""),
      )
    )
      return fallback;
    return {
      ...fallback,
      ...profile,
      sidebarSide: profile.sidebarSide === "left" ? "left" : "right",
      font: tokens.font,
      sidebarRatio: Math.max(
        0.24,
        Math.min(0.46, Number(profile.sidebarRatio) || 0.36),
      ),
    };
  } catch {
    return fallback;
  }
}

function resumeSections(content) {
  const sections = [];
  const contact = [];
  let name = "[نام و نام‌خانوادگی]";
  let role = "[عنوان تخصصی]";
  let current = null;
  const headingMap = new Map([
    ["خلاصه", "خلاصه"],
    ["خلاصهاجرایی", "خلاصه اجرایی"],
    ["سوابقشغلی", "سوابق شغلی"],
    ["تجربهنمونه", "تجربهٔ نمونه"],
    ["تجربهکاری", "تجربهٔ کاری"],
    ["تحصیلات", "تحصیلات"],
    ["سوابقتحصیلی", "سوابق تحصیلی"],
    ["پروژهها", "پروژه‌ها"],
    ["دستاوردها", "دستاوردها"],
    ["گواهینامهها", "گواهینامه‌ها"],
    ["افتخارات", "افتخارات"],
    ["مهارتها", "مهارت‌ها"],
    ["مهارتهایتخصصی", "مهارت‌های تخصصی"],
    ["توانمندیها", "توانمندی‌ها"],
    ["مهارتهاینرم", "مهارت‌های نرم"],
    ["زبانها", "زبان‌ها"],
    ["اطلاعات تماس", "اطلاعات تماس"],
    ["دورهها", "دوره‌ها"],
  ]);
  for (const rawLine of String(content || "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || /^نمونه(?:ٔ|‌)?\s*(?:آزمایشی|ساختگی)/.test(line)) continue;
    const heading = line.match(/^#{1,3}\s+(.+)$/)?.[1]?.trim();
    const field = line.match(/^([^:：]{2,24})\s*[:：]\s*(.+)$/);
    const key = field?.[1].replace(/[\s‌]/g, "");
    if (field && /^(?:نام|نامکامل)$/.test(key)) {
      name = field[2].trim();
      continue;
    }
    if (
      field &&
      /^(?:عنوانشغلی|عنوان‌شغلی|عنوانتخصصی|عنوان‌تخصصی)$/.test(key)
    ) {
      role = field[2].trim();
      continue;
    }
    if (
      field &&
      /^(?:شهر|محلسکونت|تلفن|موبایل|ایمیل|پست‌الکترونیک)$/.test(key)
    ) {
      contact.push({ label: field[1].trim(), value: field[2].trim() });
      continue;
    }
    const candidate = heading || line.replace(/^[-•*]\s*/, "");
    const normalized = candidate.replace(/[\s‌ٔ]/g, "");
    const title = headingMap.get(normalized);
    if (title) {
      current = { title, lines: [] };
      sections.push(current);
      continue;
    }
    if (!current) {
      current = { title: "اطلاعات تکمیلی", lines: [] };
      sections.push(current);
    }
    current.lines.push(line);
  }
  return { name, role, contact, sections };
}

function buildTemplateResumeHtml(
  project,
  profile,
  fonts = {},
  templateCover = "",
) {
  const parsed = resumeSections(project.content);
  const embeddedFonts =
    [
      [
        fonts.arabic,
        "U+0600-06FF,U+0750-077F,U+0870-08FF,U+200C-200E,U+FB50-FDFF,U+FE70-FEFC",
      ],
      [fonts.latinExt, "U+0100-02FF,U+1E00-1EFF"],
      [
        fonts.latin,
        "U+0000-00FF,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215",
      ],
    ]
      .map(([source, range]) =>
        /^data:font\/woff2;base64,[A-Za-z0-9+/=]+$/.test(source || "")
          ? `@font-face{font-family:'Vazirmatn Variable';src:url('${source}') format('woff2');font-weight:100 900;font-style:normal;font-display:swap;unicode-range:${range}}`
          : "",
      )
      .join("") + (profile.customFontFace || "");
  const sidebarSections = parsed.sections.filter((section) =>
    /مهارت|توانمند|زبان|اطلاعات تماس/.test(section.title),
  );
  const mainSections = parsed.sections.filter(
    (section) => !sidebarSections.includes(section),
  );
  const contact = parsed.contact.length
    ? parsed.contact
    : [
        { label: "شهر", value: "[شهر]" },
        { label: "تلفن", value: "[تلفن]" },
        { label: "ایمیل", value: "[ایمیل]" },
      ];
  const sectionHtml = (section) => {
    const body = [];
    let paragraphs = [];
    const flush = () => {
      if (paragraphs.length)
        body.push(renderMarkdownHtml(paragraphs.join("\n")));
      paragraphs = [];
    };
    for (const line of section.lines) {
      const date = line.match(
        /((?:(?:13|14|19|20|۱۳|۱۴|۱۹|۲۰)[\d۰-۹]{2})\s*(?:تا|[-–—])\s*(?:(?:13|14|19|20|۱۳|۱۴|۱۹|۲۰)[\d۰-۹]{2}|تاکنون|اکنون|حال))/,
      )?.[1];
      if (!date) {
        paragraphs.push(line);
        continue;
      }
      flush();
      const details = line
        .replace(date, "")
        .replace(/[—–|·]\s*$/, "")
        .trim();
      body.push(
        `<div class="resume-timeline"><strong>${escapeHtml(details)}</strong><time>${escapeHtml(date)}</time></div>`,
      );
    }
    flush();
    return `<section class="resume-section"><h2>${escapeHtml(section.title)}</h2>${body.join("\n")}</section>`;
  };
  const sideMarkup = sidebarSections
    .map((section) => {
      const isSkill = /مهارت|توانمند/.test(section.title);
      const content = isSkill
        ? `<ul>${section.lines.map((line) => `<li>${escapeHtml(line.replace(/^[-•*]\s*/, ""))}<i class="skill-rule"></i></li>`).join("")}</ul>`
        : renderMarkdownHtml(section.lines.join("\n"));
      return `<section class="resume-side-section"><h2>${escapeHtml(section.title)}</h2>${content}</section>`;
    })
    .join("\n");
  const mainMarkup = mainSections.map(sectionHtml).join("\n");
  const leftSidebar = profile.sidebarSide === "left";
  const columns = `${Math.round(profile.sidebarRatio * 100)}% ${100 - Math.round(profile.sidebarRatio * 100)}%`;
  const sidebar = `<aside class="resume-sidebar"><div class="resume-avatar"><i></i></div><h1>${escapeHtml(parsed.name)}</h1><p class="resume-role">${escapeHtml(parsed.role)}</p><section class="resume-side-section"><h2>اطلاعات تماس</h2>${contact.map((item) => `<p class="resume-contact"><b>${escapeHtml(item.label)}</b><span>${escapeHtml(item.value)}</span></p>`).join("")}</section>${sideMarkup}</aside>`;
  const main = `<main class="resume-main">${mainMarkup}</main>`;
  const coverSource = safeLogoSource(templateCover);
  const coverMarkup = coverSource
    ? `<img src="${coverSource}" alt="جلد بازطراحی‌شده از قالب مرجع" style="display:block;width:210mm;height:297mm;object-fit:contain;margin:0 auto 8mm;page-break-after:always">`
    : "";
  return `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(project.docTitle || parsed.name)}</title><style>${embeddedFonts}@page{size:A4;margin:0}*{box-sizing:border-box}html,body{margin:0;direction:rtl;font-family:${profile.font === "Vazirmatn" ? '"Vazirmatn Variable",Vazirmatn' : `"${profile.font}"`},Tahoma,Arial,sans-serif;color:#343A36}body{max-width:210mm;margin:24px auto;background:#eef1ef;line-height:1.85}.template-resume{display:grid;grid-template-columns:${columns};direction:${leftSidebar ? "ltr" : "rtl"};width:210mm;min-height:297mm;background:#fff;box-shadow:0 8px 30px #1d332622}.resume-sidebar{background:${profile.background};color:${profile.primary};padding:16mm 9mm 14mm;direction:rtl}.resume-main{background:#fff;padding:15mm 11mm 18mm;direction:rtl}.resume-avatar{width:31mm;height:31mm;border-radius:50%;margin:0 auto 9mm;background:#e8f0e8;border:2px solid #fff;position:relative}.resume-avatar:before{content:"";position:absolute;top:21%;left:36%;width:28%;height:28%;border-radius:50%;background:#a8bfb0}.resume-avatar:after{content:"";position:absolute;left:22%;bottom:10%;width:56%;height:35%;border-radius:55% 55% 18% 18%;background:#a8bfb0}.resume-sidebar h1{text-align:center;font-size:21pt;line-height:1.4;margin:0;color:${profile.primary}}.resume-role{text-align:center;color:${profile.accent};font-size:10pt;margin:4mm 0 10mm}.resume-side-section{margin-top:8mm}.resume-side-section h2,.resume-section h2{font-size:14pt;line-height:1.4;margin:0 0 3mm;padding-bottom:2mm;color:${profile.primary};border-bottom:1px solid #a8bfb0}.resume-side-section ul{list-style:none;margin:0;padding:0}.resume-side-section li{font-size:10pt;margin:0 0 1mm}.skill-rule{display:block;width:65%;height:1.5mm;background:${profile.accent};margin:1mm 0 3mm 0;border-radius:2px}.resume-contact{font-size:9pt;margin:2mm 0;display:flex;gap:2mm;justify-content:space-between}.resume-contact b{white-space:nowrap}.resume-section{margin-bottom:6mm}.resume-section h2{border-color:#d4ddd7;margin:0 0 2mm}.resume-main p{font-size:10pt;margin:1mm 0 2mm;line-height:1.75}.resume-main ul{margin:1mm 0 3mm;padding-right:6mm}.resume-main li{margin:1mm 0;font-size:10pt}.resume-timeline{display:flex;justify-content:space-between;gap:5mm;align-items:flex-start;margin:2mm 0;color:${profile.primary};font-size:10pt}.resume-timeline time{color:${profile.accent};white-space:nowrap;font-size:9pt}.resume-section a{color:${profile.accent}}@media print{body{max-width:none;margin:0;background:white}.template-resume{box-shadow:none;width:210mm;min-height:297mm;-webkit-print-color-adjust:exact;print-color-adjust:exact;break-inside:avoid}.resume-sidebar,.resume-main{-webkit-print-color-adjust:exact;print-color-adjust:exact}}</style></head><body>${coverMarkup}<div class="template-resume">${sidebar}${main}</div></body></html>`;
}

export function buildBrandedHtml(
  project,
  brand = {},
  logo = "",
  fonts = {},
  templateCover = "",
) {
  const templateProfile = templateResumeProfile(project, brand);
  const visualTemplate = project.references
    ?.find((item) => item.role === "template" && item.extractedText)
    ?.extractedText.match(/\[rolenegar-template-style:(\{[^\]]+\})\]/);
  if (visualTemplate) {
    try {
      const style = JSON.parse(visualTemplate[1]);
      if (
        [style.primary, style.accent, style.background].every((color) =>
          /^#[\da-f]{6}$/i.test(color || ""),
        )
      ) {
        const overrides = {
          primary: style.primary,
          accent: style.accent,
          surface: style.background,
        };
        brand = {
          ...brand,
          colors: Object.entries(DEFAULT_COLORS).map(([id, fallback]) => {
            const current = brand.colors?.find((item) => item.id === id);
            return {
              id,
              value: overrides[id] || current?.value || fallback,
            };
          }),
        };
      }
    } catch {
      // Ignore malformed profile markers and retain the selected brand palette.
    }
  }
  const isResumeContent = /رزومه|نام\s*[:：]|خلاصه|سوابق شغلی|تجربه/i.test(
    `${project.docTitle || ""}\n${project.content || ""}`,
  );
  if (templateProfile && isResumeContent)
    return buildTemplateResumeHtml(
      project,
      templateProfile,
      fonts,
      templateCover,
    );
  const tokens = brandTokens(brand);
  const title = escapeHtml(
    project.docTitle || project.title || "سند طراحی‌شده",
  );
  const subtitle = escapeHtml(project.subtitle || "");
  const brandName = escapeHtml(brand.name || "");
  const tagline = escapeHtml(brand.tagline || "");
  const logoSource = safeLogoSource(logo);
  const coverSource = safeLogoSource(templateCover);
  const coverMarkup = coverSource
    ? `<img class="reference-cover" src="${coverSource}" alt="جلد بازطراحی‌شده از قالب مرجع" style="display:block;width:210mm;height:297mm;object-fit:contain;margin:0 auto 6mm;break-after:page">`
    : "";
  const fontFace = (source, unicodeRange) =>
    /^data:font\/woff2;base64,[A-Za-z0-9+/=]+$/.test(source || "")
      ? `@font-face{font-family:'Vazirmatn Variable';src:url('${source}') format('woff2');font-weight:100 900;font-style:normal;font-display:swap;unicode-range:${unicodeRange}}`
      : "";
  const embeddedFonts =
    tokens.font === "Vazirmatn"
      ? `${fontFace(fonts.arabic, "U+0600-06FF,U+0750-077F,U+0870-08FF,U+200C-200E,U+FB50-FDFF,U+FE70-FEFC")}${fontFace(fonts.latinExt, "U+0100-02FF,U+1E00-1EFF")}${fontFace(fonts.latin, "U+0000-00FF,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215")}`
      : "";
  const allEmbeddedFonts = embeddedFonts + customFontFace(brand);
  const htmlFont =
    tokens.font === "Vazirmatn" ? '"Vazirmatn Variable"' : `"${tokens.font}"`;
  const identity =
    brandName || tagline || logoSource
      ? `<header class="brand-identity">${logoSource ? `<img src="${logoSource}" alt="لوگوی ${brandName || "برند"}">` : ""}<div>${brandName ? `<strong>${brandName}</strong>` : ""}${tagline ? `<span>${tagline}</span>` : ""}</div></header>`
      : "";
  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<style>
@page{size:A4;margin:20mm}
${allEmbeddedFonts}
:root{--brand-primary:${tokens.primary};--brand-secondary:${tokens.secondary};--brand-accent:${tokens.accent};--brand-surface:${tokens.surface};--brand-ink:${tokens.ink};--brand-font:${htmlFont},Tahoma,Arial,sans-serif}
*{box-sizing:border-box}html{direction:rtl}body{font-family:var(--brand-font);color:var(--brand-ink);max-width:800px;margin:40px auto;padding:0 24px;line-height:2;font-size:15px}
.brand-identity{display:flex;align-items:center;gap:14px;padding-bottom:16px;margin-bottom:24px;border-bottom:3px solid var(--brand-accent);color:var(--brand-primary)}.brand-identity img{max-width:100px;max-height:56px;object-fit:contain}.brand-identity div{display:flex;flex-direction:column;gap:2px}.brand-identity strong{font-size:17px}.brand-identity span{font-size:12px;color:var(--brand-secondary)}
h1{font-size:26px;line-height:1.6;color:var(--brand-primary);margin:0 0 6px} .subtitle{color:var(--brand-secondary);margin:0 0 28px;padding-bottom:16px;border-bottom:1px solid var(--brand-surface)}
h2,h3,h4{color:var(--brand-primary);line-height:1.7;margin:22px 0 8px;break-after:avoid}h2{font-size:21px;border-bottom:1px solid var(--brand-surface);padding-bottom:5px}h3{font-size:18px}h4{font-size:16px}p{margin:0 0 10px;white-space:pre-wrap}strong{color:var(--brand-primary)}.content-list{padding-right:24px;margin:8px 0 16px}.content-list li{padding-right:4px;margin:4px 0}.content-list li::marker{color:var(--brand-accent)}table{width:100%;border-collapse:collapse;margin:16px 0 22px;break-inside:avoid}th,td{padding:8px 10px;border:1px solid var(--brand-surface);text-align:right}th{background:var(--brand-surface);border-bottom:2px solid var(--brand-accent);color:var(--brand-primary)}
@media print{body{max-width:none;margin:0;padding:0;font-size:11pt;-webkit-print-color-adjust:exact;print-color-adjust:exact}.brand-identity,h1,h2,h3,h4,table{break-inside:avoid}a{color:inherit}}
</style>
</head>
<body>${coverMarkup}${identity}<main><h1>${title}</h1>${subtitle ? `<p class="subtitle">${subtitle}</p>` : ""}${renderMarkdownHtml(project.content || "")}</main></body>
</html>`;
}

export function buildBrandedText(project, brand = {}) {
  const lines = [];
  if (brand.name) lines.push(String(brand.name));
  if (brand.tagline) lines.push(String(brand.tagline));
  if (lines.length)
    lines.push("─".repeat(Math.min(Math.max(lines[0].length, 12), 60)));
  lines.push(project.docTitle || project.title || "سند طراحی‌شده");
  if (project.subtitle) lines.push(project.subtitle);
  lines.push("", project.content || "");
  return lines.join("\n");
}
