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
    /\[rolenegar-template-style:(\{.*\})\]/,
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

function buildTemplateResumeHtml(project, profile, fonts = {}) {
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
  return `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(project.docTitle || parsed.name)}</title><style>${embeddedFonts}@page{size:A4;margin:0}*{box-sizing:border-box}html,body{margin:0;direction:rtl;font-family:${profile.font === "Vazirmatn" ? '"Vazirmatn Variable",Vazirmatn' : `"${profile.font}"`},Tahoma,Arial,sans-serif;color:#343A36}body{max-width:210mm;margin:24px auto;background:#eef1ef;line-height:1.85}.template-resume{display:grid;grid-template-columns:${columns};direction:${leftSidebar ? "ltr" : "rtl"};width:210mm;min-height:297mm;background:#fff;box-shadow:0 8px 30px #1d332622}.resume-sidebar{background:${profile.background};color:${profile.primary};padding:16mm 9mm 14mm;direction:rtl}.resume-main{background:#fff;padding:15mm 11mm 18mm;direction:rtl}.resume-avatar{width:31mm;height:31mm;border-radius:50%;margin:0 auto 9mm;background:#e8f0e8;border:2px solid #fff;position:relative}.resume-avatar:before{content:"";position:absolute;top:21%;left:36%;width:28%;height:28%;border-radius:50%;background:#a8bfb0}.resume-avatar:after{content:"";position:absolute;left:22%;bottom:10%;width:56%;height:35%;border-radius:55% 55% 18% 18%;background:#a8bfb0}.resume-sidebar h1{text-align:center;font-size:21pt;line-height:1.4;margin:0;color:${profile.primary}}.resume-role{text-align:center;color:${profile.accent};font-size:10pt;margin:4mm 0 10mm}.resume-side-section{margin-top:8mm}.resume-side-section h2,.resume-section h2{font-size:14pt;line-height:1.4;margin:0 0 3mm;padding-bottom:2mm;color:${profile.primary};border-bottom:1px solid #a8bfb0}.resume-side-section ul{list-style:none;margin:0;padding:0}.resume-side-section li{font-size:10pt;margin:0 0 1mm}.skill-rule{display:block;width:65%;height:1.5mm;background:${profile.accent};margin:1mm 0 3mm 0;border-radius:2px}.resume-contact{font-size:9pt;margin:2mm 0;display:flex;gap:2mm;justify-content:space-between}.resume-contact b{white-space:nowrap}.resume-section{margin-bottom:6mm}.resume-section h2{border-color:#d4ddd7;margin:0 0 2mm}.resume-main p{font-size:10pt;margin:1mm 0 2mm;line-height:1.75}.resume-main ul{margin:1mm 0 3mm;padding-right:6mm}.resume-main li{margin:1mm 0;font-size:10pt}.resume-timeline{display:flex;justify-content:space-between;gap:5mm;align-items:flex-start;margin:2mm 0;color:${profile.primary};font-size:10pt}.resume-timeline time{color:${profile.accent};white-space:nowrap;font-size:9pt}.resume-section a{color:${profile.accent}}@media print{body{max-width:none;margin:0;background:white}.template-resume{box-shadow:none;width:210mm;min-height:297mm;-webkit-print-color-adjust:exact;print-color-adjust:exact;break-inside:avoid}.resume-sidebar,.resume-main{-webkit-print-color-adjust:exact;print-color-adjust:exact}}</style></head><body><div class="template-resume">${sidebar}${main}</div></body></html>`;
}

function proposalSections(markdown = "") {
  const sections = [];
  let current = { title: "Overview", lines: [] };
  for (const line of String(markdown).split(/\r?\n/)) {
    const heading = line.match(/^#{1,3}\s+(.+)$/);
    if (heading) {
      if (current.lines.some((entry) => entry.trim())) sections.push(current);
      current = { title: heading[1].trim(), lines: [] };
    } else current.lines.push(line);
  }
  if (current.lines.some((entry) => entry.trim())) sections.push(current);
  return sections
    .map((section) => ({
      ...section,
      content: section.lines.join("\n").trim(),
    }))
    .filter((section) => section.content);
}

function luminance(hex) {
  const rgb = hex
    .slice(1)
    .match(/.{2}/g)
    .map((value) => parseInt(value, 16) / 255)
    .map((value) =>
      value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
    );
  return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
}

function templatePalette(project, brand) {
  const reference = project.references?.find(
    (item) => item.role === "template" && item.extractedText,
  );
  const marker = reference?.extractedText.match(
    /\[rolenegar-template-style:(\{.*\})\]/,
  );
  let palette = [];
  if (marker) {
    try {
      palette = JSON.parse(marker[1]).palette || [];
    } catch {}
  }
  palette = palette.filter((color) => /^#[0-9a-f]{6}$/i.test(color || ""));
  const tokens = brandTokens(brand);
  const pick = (predicate, fallback) => palette.find(predicate) || fallback;
  const dark = pick((color) => luminance(color) < 0.18, tokens.ink);
  const vivid = palette.filter((color) => {
    const parts = color
      .slice(1)
      .match(/.{2}/g)
      .map((part) => parseInt(part, 16));
    return (
      Math.max(...parts) - Math.min(...parts) > 75 && luminance(color) > 0.12
    );
  });
  const blue = pick((color) => {
    const [r, g, b] = color
      .slice(1)
      .match(/.{2}/g)
      .map((part) => parseInt(part, 16));
    return b > r * 1.2 && b > g * 0.9;
  }, vivid[0] || tokens.primary);
  const pink = pick((color) => {
    const [r, g, b] = color
      .slice(1)
      .match(/.{2}/g)
      .map((part) => parseInt(part, 16));
    return r > 170 && b > 150 && g > 90 && luminance(color) > 0.3;
  }, tokens.secondary);
  const red = pick((color) => {
    const [r, g, b] = color
      .slice(1)
      .match(/.{2}/g)
      .map((part) => parseInt(part, 16));
    return r > g * 1.4 && r > b * 1.4 && luminance(color) < 0.5;
  }, tokens.accent);
  const aqua = pick((color) => {
    const [r, g, b] = color
      .slice(1)
      .match(/.{2}/g)
      .map((part) => parseInt(part, 16));
    return g > r * 1.12 && b > r * 1.12 && luminance(color) > 0.55;
  }, tokens.surface);
  const paper = pick((color) => luminance(color) > 0.88, "#F8F8F8");
  const titleInk = luminance(dark) < 0.25 ? dark : tokens.ink;
  return { dark, blue, pink, red, aqua, paper, titleInk, tokens };
}

function buildProposalDesignerHtml(project, brand, logo, fonts) {
  const theme = templatePalette(project, brand);
  const { tokens } = theme;
  const rtl = /[\u0600-\u08FF]/.test(
    `${project.docTitle || ""} ${project.content || ""}`,
  );
  const direction = rtl ? "rtl" : "ltr";
  const language = rtl ? "fa" : "en";
  const title = escapeHtml(
    project.docTitle || project.title || "Project Proposal",
  );
  const subtitle = escapeHtml(project.subtitle || brand.tagline || "");
  const brandName = escapeHtml(brand.name || "Project Studio");
  const logoSource = safeLogoSource(logo);
  const sections = proposalSections(project.content);
  const groups = [];
  for (let index = 0; index < sections.length; index += 2)
    groups.push(sections.slice(index, index + 2));
  const tocEntries = sections
    .map(
      (section, index) =>
        `<li><span class="toc-number">${String(index + 1).padStart(2, "0")}</span><span>${escapeHtml(section.title)}</span><b>${String(index + 1).padStart(2, "0")}</b></li>`,
    )
    .join("");
  const cover = `<section class="designer-page cover-page"><div class="cover-shapes" aria-hidden="true"><i class="shape shape-red"></i><i class="shape shape-pink"></i><i class="shape shape-aqua"></i><i class="shape shape-orbit"></i></div><div class="cover-top"><div class="brand-lockup">${logoSource ? `<img src="${logoSource}" alt="">` : ""}<span>${brandName}${brand.tagline ? `<small>${escapeHtml(brand.tagline)}</small>` : ""}</span></div><span class="cover-mark">00 / ${rtl ? "پروپوزال پروژه" : "PROJECT PROPOSAL"}</span></div><div class="cover-title"><p class="eyebrow">${rtl ? "پیشنهاد همکاری" : "A PROPOSAL FOR YOUR NEXT PROJECT"}</p><h1>${title}</h1>${subtitle ? `<p class="cover-subtitle">${subtitle}</p>` : ""}</div><div class="cover-meta"><div><span>${rtl ? "تهیه‌شده برای" : "PREPARED FOR"}</span><strong>${escapeHtml(brand.clientName || (rtl ? "تیم پروژه" : "Project stakeholders"))}</strong></div><div><span>${rtl ? "تهیه‌شده توسط" : "PREPARED BY"}</span><strong>${brandName}</strong></div><div><span>${rtl ? "وضعیت" : "DOCUMENT"}</span><strong>${rtl ? "نمونه برای بازبینی" : "DESIGN EDITION · REVIEW DRAFT"}</strong></div></div></section>`;
  const contents =
    sections.length > 1
      ? `<section class="designer-page contents-page"><div class="contents-dark"><p class="eyebrow">${rtl ? "راهنمای سند" : "THE PROPOSAL"}</p><h2>${rtl ? "فهرست" : "Table of contents"}<sup>*</sup></h2><div class="contents-orbit" aria-hidden="true"></div><p class="contents-note">${rtl ? "هر بخش برای تصمیم‌گیری روشن و مرور سریع چیده شده است." : "A clear route from the brief to the work, plan and next step."}</p></div><div class="contents-list"><div class="contents-heading"><span>${brandName}</span><b>${rtl ? "ساختار پیشنهادی" : "OUR PLAN"}</b></div><ol>${tocEntries}</ol><div class="contents-foot">${rtl ? "پروپوزال طراحی‌شده بر اساس مرجع" : "A PURPOSE-BUILT PROJECT PROPOSAL"}</div></div></section>`
      : "";
  const spreads = groups
    .map((group, groupIndex) => {
      const first = group[0];
      const pageNo = String(groupIndex + 1).padStart(2, "0");
      const sectionsHtml = group
        .map(
          (section, index) =>
            `<section class="proposal-section"><div class="section-kicker"><span>${pageNo}.${index + 1}</span><i></i></div><h3>${escapeHtml(section.title)}</h3><div class="section-copy">${renderMarkdownHtml(section.content)}</div></section>`,
        )
        .join("");
      const firstParagraph = first.content
        .split(/\r?\n/)
        .find((line) => line.trim() && !/^(?:#{1,6}\s|[-*]\s|\|)/.test(line));
      const pullQuote = firstParagraph
        ? `<blockquote>${escapeHtml(firstParagraph.replace(/\*\*/g, "").slice(0, 160))}</blockquote>`
        : "";
      return `<section class="designer-page spread-page" style="--spread-accent:${groupIndex % 2 ? theme.red : theme.blue}"><div class="spread-art"><div class="spread-circle spread-circle-a"></div><div class="spread-circle spread-circle-b"></div><div class="spread-overline">${brandName} <span>/</span> ${rtl ? "پروپوزال" : "PROJECT PROPOSAL"}</div><div class="spread-number">${pageNo}<sup>*</sup></div><div class="spread-label">${escapeHtml(first.title)}</div><div class="spread-foot">${String(groupIndex + 2).padStart(2, "0")} / ${String(groups.length + 1).padStart(2, "0")}</div></div><div class="spread-content"><div class="running-head"><span>${rtl ? "شرح پروژه" : "PROJECT OVERVIEW"}</span><b>${pageNo}</b></div>${pullQuote}${sectionsHtml}<div class="spread-rule"></div></div></section>`;
    })
    .join("");
  const fontFace = (source, range) =>
    /^data:font\/woff2;base64,[A-Za-z0-9+/=]+$/.test(source || "")
      ? `@font-face{font-family:'Vazirmatn Variable';src:url('${source}') format('woff2');font-weight:100 900;font-display:swap;unicode-range:${range}}`
      : "";
  const embeddedFonts =
    tokens.font === "Vazirmatn"
      ? `${fontFace(fonts.arabic, "U+0600-06FF,U+0750-077F,U+0870-08FF,U+200C-200E,U+FB50-FDFF,U+FE70-FEFC")}${fontFace(fonts.latinExt, "U+0100-02FF,U+1E00-1EFF")}${fontFace(fonts.latin, "U+0000-00FF,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215")}`
      : "";
  const allFonts = embeddedFonts + customFontFace(brand);
  const requestedProfile = brand.templateProfile || {};
  const option = (key, values, fallback) =>
    values.includes(requestedProfile[key]) ? requestedProfile[key] : fallback;
  const composition = option(
    "composition",
    ["sidebar", "two-column", "single-column", "editorial"],
    "editorial",
  );
  const orientation = option(
    "pageOrientation",
    ["portrait", "landscape", "square"],
    "landscape",
  );
  const density = option(
    "density",
    ["airy", "balanced", "compact"],
    "balanced",
  );
  const coverStyle = option(
    "coverStyle",
    ["minimal", "split", "full-bleed", "none"],
    "split",
  );
  const headerStyle = option(
    "headerStyle",
    ["plain", "rule", "band", "running"],
    "rule",
  );
  const titleAlignment = option(
    "titleAlignment",
    ["start", "center", "end"],
    "start",
  );
  const sectionTreatment = option(
    "sectionTreatment",
    ["plain", "numbered", "rule", "panel"],
    "numbered",
  );
  const decorativeMotif = option(
    "decorativeMotif",
    ["none", "geometric", "editorial", "organic"],
    "geometric",
  );
  const sidebarSide = option("sidebarSide", ["left", "right"], "right");
  const sidebarRatio = Math.max(
    0.22,
    Math.min(0.48, Number(requestedProfile.sidebarRatio) || 0.36),
  );
  const whitespaceScale = Math.max(
    0.8,
    Math.min(1.25, Number(requestedProfile.whitespaceScale) || 1),
  );
  const htmlFont =
    tokens.font === "Vazirmatn" ? '"Vazirmatn Variable"' : `"${tokens.font}"`;
  const css = `@page cover{size:A4 portrait;margin:0}@page contents{size:A4 landscape;margin:0}@page spread{size:A4 landscape;margin:0}:root{--brand-primary:${tokens.primary};--brand-accent:${tokens.accent};--brand-secondary:${tokens.secondary};--brand-surface:${tokens.surface};--brand-font:${htmlFont};--ink:${theme.titleInk};--dark:${theme.dark};--blue:${theme.blue};--pink:${theme.pink};--red:${theme.red};--aqua:${theme.aqua};--paper:${theme.paper};--accent:${tokens.accent};--font:${htmlFont},Arial,sans-serif;--direction:${direction}}*{box-sizing:border-box}html{direction:${direction};font-family:var(--font)}body{margin:0;background:#e8e9ed;color:var(--ink);font-family:var(--font);direction:${direction}}main{display:block}.designer-page{position:relative;margin:24px auto 40px;overflow:hidden;box-shadow:0 20px 60px #20253030;break-after:page;page-break-after:always;-webkit-print-color-adjust:exact;print-color-adjust:exact}.designer-page:last-child{break-after:auto;page-break-after:auto}.cover-page{page:cover;width:210mm;height:297mm;background:var(--blue);color:#fff;padding:15mm;display:flex;flex-direction:column;justify-content:space-between}.cover-shapes{position:absolute;inset:0;overflow:hidden;pointer-events:none}.shape{position:absolute;display:block;border-radius:50%}.shape-red{width:92mm;height:92mm;background:var(--red);left:4%;top:-14%;opacity:.98}.shape-pink{width:112mm;height:112mm;background:var(--pink);right:-9%;top:-19%}.shape-aqua{width:106mm;height:106mm;background:var(--aqua);right:-28%;top:29%}.shape-orbit{width:130mm;height:130mm;border:24mm solid var(--dark);left:11%;bottom:-27%;opacity:.96}.cover-top,.cover-title,.cover-meta{position:relative;z-index:1}.cover-top{display:flex;justify-content:space-between;align-items:center;font-size:10pt;letter-spacing:.1em}.brand-lockup{display:flex;align-items:center;gap:10px;font-weight:800}.brand-lockup img{max-width:30mm;max-height:16mm;object-fit:contain}.brand-lockup small{display:block;font-size:7pt;font-weight:500;opacity:.8;letter-spacing:0}.cover-mark{font-size:8pt;opacity:.9}.cover-title{align-self:stretch;max-width:88%;background:var(--dark);margin-inline-start:-15mm;padding:13mm 12mm 16mm;position:relative}.cover-title:after{content:"";position:absolute;right:-22mm;top:0;width:22mm;height:100%;background:var(--blue);clip-path:polygon(0 0,100% 0,100% 100%,0 100%)}.eyebrow{font-size:8pt;letter-spacing:.17em;font-weight:800;text-transform:uppercase;margin:0 0 6mm;opacity:.9}.cover-title h1{font-size:38pt;line-height:1.03;max-width:95%;margin:0;overflow-wrap:anywhere}.cover-subtitle{font-size:15pt;line-height:1.45;margin:7mm 0 0;color:var(--aqua)}.cover-meta{display:grid;grid-template-columns:1fr 1fr;gap:10mm 6mm;border-top:1px solid #ffffff80;padding-top:7mm}.cover-meta div{display:grid;gap:2mm}.cover-meta span{font-size:7pt;letter-spacing:.13em;opacity:.8}.cover-meta strong{font-size:10pt}.contents-page{page:contents;width:297mm;height:210mm;background:#fff;display:grid;grid-template-columns:1fr 1fr;direction:ltr}.contents-dark{position:relative;background:var(--dark);color:#fff;padding:15mm 16mm;overflow:hidden}.contents-dark h2{max-width:92%;font-size:38pt;line-height:1.02;margin:0;position:relative;z-index:1}.contents-dark sup{color:var(--blue);font-size:.6em}.contents-note{position:absolute;z-index:1;left:16mm;bottom:16mm;max-width:65%;font-size:10pt;line-height:1.6;color:#fff}.contents-orbit{position:absolute;width:94mm;height:94mm;border:18mm solid var(--blue);border-radius:50%;right:-35mm;bottom:-30mm;opacity:.8}.contents-list{padding:14mm 16mm;display:flex;flex-direction:column}.contents-heading{display:flex;justify-content:space-between;align-items:center;color:var(--dark);font-weight:800;text-transform:uppercase;letter-spacing:.06em;font-size:11pt}.contents-heading b{font-size:8pt;color:var(--blue)}.contents-list ol{list-style:none;padding:0;margin:auto 0;display:grid;gap:0}.contents-list li{display:grid;grid-template-columns:16mm 1fr 12mm;align-items:center;border-bottom:1px solid var(--dark);padding:4mm 0;font-size:12pt;font-weight:700}.toc-number{color:var(--blue);font-size:9pt}.contents-list li b{text-align:end;color:var(--dark);font-size:9pt}.contents-foot{font-size:7pt;letter-spacing:.12em;color:#697078}.spread-page{page:spread;width:297mm;height:210mm;background:#fff;display:grid;grid-template-columns:1fr 1fr;direction:ltr}.spread-art{position:relative;background:var(--dark);color:#fff;overflow:hidden;padding:14mm;display:flex;flex-direction:column;justify-content:space-between}.spread-art:before{content:"";position:absolute;inset:0 auto 0 50%;width:50%;background:var(--spread-accent);opacity:.96}.spread-circle{position:absolute;border-radius:50%;pointer-events:none}.spread-circle-a{width:105mm;height:105mm;right:-45mm;top:-30mm;background:var(--pink)}.spread-circle-b{width:86mm;height:86mm;left:-35mm;bottom:-37mm;border:17mm solid var(--aqua);opacity:.8}.spread-overline,.spread-number,.spread-label,.spread-foot{z-index:1;position:relative}.spread-overline{font-size:8pt;letter-spacing:.1em;font-weight:800;max-width:75%}.spread-overline span{color:var(--pink)}.spread-number{font-size:100pt;line-height:.8;font-weight:900;letter-spacing:-.08em;margin:auto 0;color:#fff}.spread-number sup{font-size:30pt;color:var(--pink);vertical-align:top}.spread-label{max-width:90%;font-size:26pt;line-height:1.05;font-weight:800}.spread-foot{font-size:8pt;letter-spacing:.12em}.spread-content{padding:12mm 15mm;overflow:hidden;display:flex;flex-direction:column;gap:3mm}.running-head{display:flex;justify-content:space-between;color:#404850;font-size:7pt;letter-spacing:.12em;font-weight:800;border-bottom:1px solid #d7d9dc;padding-bottom:3mm}.running-head b{color:var(--spread-accent)}.spread-content blockquote{font-size:19pt;line-height:1.23;font-weight:800;color:var(--dark);margin:4mm 0 2mm;padding-inline-start:8mm;border-inline-start:3mm solid var(--spread-accent)}.proposal-section{margin:2mm 0 4mm}.section-kicker{display:flex;align-items:center;gap:3mm;color:var(--spread-accent);font-size:8pt;font-weight:900;letter-spacing:.08em}.section-kicker i{height:1px;flex:1;background:#d7d9dc}.proposal-section h3{font-size:15pt;margin:1mm 0 2mm;color:var(--dark);line-height:1.2}.section-copy{font-size:8.5pt;line-height:1.55;color:#3f454a}.section-copy p{margin:0 0 2.2mm}.section-copy ul{margin:1mm 0 2mm;padding-inline-start:5mm}.section-copy li{padding-inline-start:1mm;margin:.5mm 0}.section-copy li::marker{color:var(--spread-accent)}.section-copy table{width:100%;border-collapse:collapse;font-size:8pt;margin:2mm 0}.section-copy th,.section-copy td{padding:1.7mm 2mm;border-bottom:1px solid #d8dade;text-align:start}.section-copy th{background:var(--aqua);color:var(--dark)}.spread-rule{height:2mm;width:18mm;background:var(--spread-accent);margin-top:auto}@media screen{.cover-page{max-width:794px;max-height:1123px}.contents-page,.spread-page{max-width:1123px;max-height:794px}}@media print{body{background:#fff}.designer-page{margin:0;box-shadow:none;width:auto;height:auto;break-after:page;page-break-after:always}.designer-page:last-child{break-after:auto;page-break-after:auto}.cover-page{width:210mm;height:297mm}.contents-page,.spread-page{width:297mm;height:210mm}.section-copy{font-size:9pt}}`;
  const panelPlacement =
    composition === "single-column"
      ? ".spread-art,.spread-content{grid-column:1}"
      : sidebarSide === "left"
        ? ".spread-art{grid-column:1}.spread-content{grid-column:2}"
        : ".spread-art{grid-column:2}.spread-content{grid-column:1}";
  const pageDimensions =
    orientation === "square"
      ? {
          width: "210mm",
          height: "210mm",
          maxWidth: "794px",
          maxHeight: "794px",
        }
      : orientation === "portrait"
        ? {
            width: "210mm",
            height: "297mm",
            maxWidth: "794px",
            maxHeight: "1123px",
          }
        : {
            width: "297mm",
            height: "210mm",
            maxWidth: "1123px",
            maxHeight: "794px",
          };
  const pageSize =
    orientation === "square" ? "210mm 210mm" : `A4 ${orientation}`;
  const columns =
    composition === "sidebar"
      ? sidebarSide === "left"
        ? `${sidebarRatio}fr ${1 - sidebarRatio}fr`
        : `${1 - sidebarRatio}fr ${sidebarRatio}fr`
      : composition === "single-column"
        ? "1fr"
        : "1fr 1fr";
  const densityLineHeight =
    density === "airy" ? "1.75" : density === "compact" ? "1.35" : "1.55";
  const profileCss = [
    `@page cover{size:${pageSize};margin:0}@page contents{size:${pageSize};margin:0}@page spread{size:${pageSize};margin:0}`,
    `:root{--profile-sidebar-ratio:${sidebarRatio};--profile-whitespace:${whitespaceScale}}`,
    `.cover-page{width:${pageDimensions.width};height:${pageDimensions.height};${coverStyle === "minimal" ? "background:var(--paper);color:var(--dark);" : ""}${coverStyle === "full-bleed" ? "padding:0;" : ""}${coverStyle === "none" ? "display:none;" : ""}}`,
    `.cover-title{text-align:${titleAlignment === "start" ? "start" : titleAlignment === "end" ? "end" : "center"}}.cover-title h1{max-width:100%}`,
    `.contents-page,.spread-page{width:${pageDimensions.width};height:${pageDimensions.height}}.spread-page{grid-template-columns:${columns}}`,
    panelPlacement,
    `.spread-content{padding:calc(12mm * var(--profile-whitespace)) calc(15mm * var(--profile-whitespace));gap:calc(3mm * var(--profile-whitespace))}.proposal-section{margin:calc(2mm * var(--profile-whitespace)) 0 calc(4mm * var(--profile-whitespace))}`,
    `.spread-page .spread-art{${composition === "single-column" ? "min-height:32mm" : ""}}`,
    `.running-head{${headerStyle === "plain" ? "border:0" : headerStyle === "band" ? "background:var(--brand-surface);padding:3mm" : ""}${headerStyle === "running" ? "position:sticky;top:0;" : ""}}`,
    `.proposal-section h3{${sectionTreatment === "panel" ? "background:var(--brand-surface);padding:2mm 3mm" : sectionTreatment === "rule" ? "border-bottom:1px solid var(--spread-accent);padding-bottom:2mm" : ""}}`,
    `.section-kicker{${sectionTreatment === "plain" ? "display:none" : ""}}`,
    `.cover-shapes{${decorativeMotif === "none" ? "display:none" : ""}}.shape{${decorativeMotif === "organic" ? "border-radius:42% 58% 61% 39% / 53% 37% 63% 47%" : decorativeMotif === "editorial" ? "border-radius:0" : ""}}`,
    `.density-${density} .section-copy{line-height:${densityLineHeight}}`,
    `@media screen{.cover-page,.contents-page,.spread-page{max-width:${pageDimensions.maxWidth};max-height:${pageDimensions.maxHeight}}}`,
  ].join("");
  return `<!doctype html><html lang="${language}" dir="${direction}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>${allFonts}${css}${profileCss}</style></head><body class="profile-${composition} density-${density}"><main>${cover}${contents}${spreads}</main></body></html>`;
}

export function buildBrandedHtml(project, brand = {}, logo = "", fonts = {}) {
  const templateProfile = templateResumeProfile(project, brand);
  const visualTemplate = project.references
    ?.find((item) => item.role === "template" && item.extractedText)
    ?.extractedText.match(/\[rolenegar-template-style:(\{.*\})\]/);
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
    return buildTemplateResumeHtml(project, templateProfile, fonts);
  return buildProposalDesignerHtml(project, brand, logo, fonts);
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
