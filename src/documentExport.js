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
  let listType = "";
  const closeList = () => {
    if (listType) html.push(`</${listType}>`);
    listType = "";
  };
  const openList = (type, start) => {
    if (listType === type) return;
    closeList();
    html.push(type === "ol" ? `<ol start="${start}">` : "<ul>");
    listType = type;
  };
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const unordered = line.match(/^\s*[-*+]\s+(.+)$/);
    const ordered = line.match(/^\s*(\d+)[.)]\s+(.+)$/);
    if (unordered) {
      openList("ul");
      html.push(`<li>${inlineMarkdown(unordered[1])}</li>`);
      continue;
    }
    if (ordered) {
      openList("ol", Number(ordered[1]) || 1);
      html.push(
        `<li value="${Number(ordered[1]) || 1}">${inlineMarkdown(ordered[2])}</li>`,
      );
      continue;
    }
    closeList();
    const quote = line.match(/^\s*>\s?(.*)$/);
    if (quote) {
      html.push(`<blockquote>${inlineMarkdown(quote[1])}</blockquote>`);
      continue;
    }
    if (/^\s*(?:---+|___+|\*\*\*+)\s*$/.test(line)) {
      html.push("<hr>");
      continue;
    }
    if (!line.trim()) continue;
    if (line.trim().startsWith("|")) {
      const rows = [];
      while (index < lines.length && lines[index].trim().startsWith("|")) {
        rows.push(
          lines[index++]
            .trim()
            .replace(/^\||\|$/g, "")
            .split(/(?<!\\)\|/)
            .map((cell) => cell.replace(/\\\|/g, "|").trim()),
        );
      }
      index--;
      const contentRows = rows.filter(
        (row) => !row.every((cell) => /^:?-{2,}:?$/.test(cell)),
      );
      if (contentRows.length) {
        const width = Math.max(...contentRows.map((row) => row.length));
        const renderRow = (cells, tag) =>
          `<tr>${Array.from({ length: width }, (_, cellIndex) => `<${tag}>${inlineMarkdown(cells[cellIndex] || "")}</${tag}>`).join("")}</tr>`;
        html.push(
          `<table><thead>${renderRow(contentRows[0], "th")}</thead><tbody>${contentRows
            .slice(1)
            .map((row) => renderRow(row, "td"))
            .join("")}</tbody></table>`,
        );
      }
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      const level = Math.min(6, heading[1].length + 1);
      html.push(`<h${level}>${inlineMarkdown(heading[2])}</h${level}>`);
    } else {
      html.push(`<p>${inlineMarkdown(line)}</p>`);
    }
  }
  closeList();
  return html.join("\n");
}

function inlineMarkdown(value) {
  return escapeHtml(value)
    .replace(
      /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g,
      '<a href="$2" rel="noopener noreferrer">$1</a>',
    )
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(?<!\*)\*([^*]+)\*(?!\*)/g, "<em>$1</em>")
    .replace(/`([^`]+)`/g, "<code>$1</code>");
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
  let current = { title: "Overview", lines: [], level: 1 };
  for (const line of String(markdown).split(/\r?\n/)) {
    const heading = line.match(/^#{1,3}\s+(.+)$/);
    if (heading) {
      if (
        current.title !== "Overview" ||
        current.lines.some((entry) => entry.trim())
      )
        sections.push(current);
      current = {
        title: heading[1].trim(),
        lines: [],
        level: heading[0].match(/^#+/)?.[0].length || 1,
      };
    } else current.lines.push(line);
  }
  if (
    current.title !== "Overview" ||
    current.lines.some((entry) => entry.trim())
  )
    sections.push(current);
  return sections.map((section) => ({
    ...section,
    content: section.lines.join("\n").trim(),
  }));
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

function safeArtworkDataUrl(value) {
  return /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(value || "")
    ? value
    : "";
}

function artworkTextSlot(slot, text, className, rtl) {
  const clean = String(text || "").trim();
  if (!clean) return "";
  const number = (value, fallback) =>
    Number.isFinite(Number(value))
      ? Math.max(0, Math.min(100, Number(value)))
      : fallback;
  const left = number(slot?.x, 15);
  const top = number(slot?.y, 55);
  const width = Math.min(92 - left, number(slot?.width, 70));
  const fontSize = Math.max(8, Math.min(48, Number(slot?.fontSizePt) || 16));
  const color = /^#[0-9A-F]{6}$/i.test(slot?.color || "")
    ? slot.color
    : "#FFFFFF";
  return `<div class="${className}" style="left:${left}%;top:${top}%;width:${width}%;font-size:${fontSize}pt;color:${color};direction:${rtl ? "rtl" : "ltr"};text-align:center">${escapeHtml(clean)}</div>`;
}

function logoPositionStyle(position) {
  if (position === "top-left") return "left:5%;top:5%";
  if (position === "bottom-left") return "left:5%;bottom:5%";
  if (position === "bottom-right") return "right:5%;bottom:5%";
  if (position === "top-center")
    return "left:50%;top:5%;transform:translateX(-50%)";
  return "right:5%;top:5%";
}

function referencePageOrientations(project) {
  const extractedText = project.references?.find(
    (item) => item.role === "template" && item.extractedText,
  )?.extractedText;
  const marker = extractedText?.match(
    /\[rolenegar-template-layout:([A-Za-z0-9+/=]+)\]/,
  );
  if (!marker) return {};
  try {
    const bytes = Uint8Array.from(atob(marker[1]), (character) =>
      character.charCodeAt(0),
    );
    const layout = JSON.parse(new TextDecoder().decode(bytes));
    return Object.fromEntries(
      (layout.pages || []).flatMap((page, index) => {
        const number = Number(page.page) || index + 1;
        const width = Number(page.width);
        const height = Number(page.height);
        return Number.isInteger(number) && width > 0 && height > 0
          ? [
              [
                number,
                width > height * 1.04
                  ? "landscape"
                  : height > width * 1.04
                    ? "portrait"
                    : "square",
              ],
            ]
          : [];
      }),
    );
  } catch {
    return {};
  }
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
  const templateProfile = brand.templateProfile || {};
  const logoPosition = [
    "top-left",
    "top-right",
    "top-center",
    "bottom-left",
    "bottom-right",
  ].includes(templateProfile.logoPosition)
    ? templateProfile.logoPosition
    : "top-right";
  const logoScale = Math.max(
    0.08,
    Math.min(0.24, Number(templateProfile.logoScale) || 0.14),
  );
  const referenceLogo = logoSource
    ? `<img class="reference-brand-logo" src="${logoSource}" alt="${escapeHtml(brand.name || "Brand logo")}" style="${logoPositionStyle(logoPosition)};width:${logoScale * 100}%">`
    : "";
  const pageLogo = logoSource
    ? `<img class="page-brand-logo" src="${logoSource}" alt="${escapeHtml(brand.name || "Brand logo")}">`
    : "";
  const backgroundTreatment = [
    "layered",
    "gradient",
    "editorial-grid",
    "minimal",
  ].includes(templateProfile.backgroundTreatment)
    ? templateProfile.backgroundTreatment
    : "layered";
  const decorativeMotifClass = [
    "none",
    "geometric",
    "editorial",
    "organic",
  ].includes(templateProfile.decorativeMotif)
    ? templateProfile.decorativeMotif
    : "geometric";
  const sections = proposalSections(project.content);
  const groups = [];
  for (let index = 0; index < sections.length; index += 2)
    groups.push(sections.slice(index, index + 2));
  const artwork = brand.templateArtwork || {};
  const contentsImage = safeArtworkDataUrl(artwork.contents?.dataUrl);
  const includeContents =
    typeof templateProfile.includeContents === "boolean"
      ? templateProfile.includeContents
      : sections.length > 1;
  const dividerImage = safeArtworkDataUrl(artwork.divider?.dataUrl);
  const closingImage = safeArtworkDataUrl(artwork.closing?.dataUrl);
  const includeClosing =
    templateProfile.includeClosingPage === true ||
    (templateProfile.includeClosingPage !== false && Boolean(closingImage));
  const hasCover = templateProfile.coverStyle !== "none";
  const groupPageNumbers = [];
  let nextPageNumber = 1 + Number(hasCover) + Number(includeContents);
  for (const group of groups) {
    if (dividerImage && group[0]?.level === 1) nextPageNumber += 1;
    groupPageNumbers.push(nextPageNumber);
    nextPageNumber += 1;
  }
  const totalPageCount = nextPageNumber - 1 + Number(includeClosing);
  const tocEntries = sections
    .map((section, index) => {
      const pageNumber = groupPageNumbers[Math.floor(index / 2)];
      return `<li><span class="toc-number">${String(index + 1).padStart(2, "0")}</span><span>${escapeHtml(section.title)}</span><b>${String(pageNumber).padStart(2, "0")}</b></li>`;
    })
    .join("");
  const coverMetadata = [
    [rtl ? "مشتری" : "PREPARED FOR", brand.clientName],
    [rtl ? "تهیه‌کننده" : "PREPARED BY", brand.preparedBy],
    [rtl ? "تاریخ" : "DATE", brand.projectDate],
    [rtl ? "شناسهٔ پروژه" : "PROJECT ID", brand.projectCode],
  ]
    .filter(([, value]) => String(value || "").trim())
    .map(
      ([label, value]) =>
        `<div><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`,
    )
    .join("");
  const coverArtwork = artwork.cover;
  const coverImage = safeArtworkDataUrl(coverArtwork?.dataUrl);
  const coverSlots = [...(coverArtwork?.textSlots || [])].sort(
    (a, b) => (Number(b.fontSizePt) || 0) - (Number(a.fontSizePt) || 0),
  );
  const cover = coverImage
    ? `<section class="designer-page cover-page reference-art-page" style="background-image:url('${coverImage}')">${referenceLogo}${artworkTextSlot(coverSlots[0], project.docTitle || project.title || title, "reference-cover-title", rtl)}${artworkTextSlot(coverSlots[1], project.subtitle || brand.clientName || subtitle, "reference-cover-subtitle", rtl)}</section>`
    : `<section class="designer-page cover-page cover-bg-${backgroundTreatment} cover-motif-${decorativeMotifClass}"><div class="cover-shapes" aria-hidden="true"><i class="shape shape-red"></i><i class="shape shape-pink"></i><i class="shape shape-aqua"></i><i class="shape shape-orbit"></i></div><div class="cover-top"><div class="brand-lockup">${logoSource ? `<img src="${logoSource}" alt="">` : ""}<span>${brandName}${brand.tagline ? `<small>${escapeHtml(brand.tagline)}</small>` : ""}</span></div><span class="cover-mark">${rtl ? "پروپوزال" : "PROJECT PROPOSAL"}</span></div><div class="cover-title"><p class="eyebrow">${escapeHtml(brand.documentType || (rtl ? "پیشنهاد پروژه" : "PROPOSAL"))}</p><h1>${title}</h1>${subtitle ? `<p class="cover-subtitle">${subtitle}</p>` : ""}</div>${coverMetadata ? `<div class="cover-meta">${coverMetadata}</div>` : ""}</section>`;
  const contents = includeContents
    ? `<section class="designer-page contents-page${contentsImage ? " reference-contents-page" : ""}"${contentsImage ? ` style="background-image:url('${contentsImage}')"` : ""}><div class="contents-dark"><p class="eyebrow">${rtl ? "راهنمای سند" : "THE PROPOSAL"}</p><h2>${rtl ? "فهرست" : "Contents"}</h2><div class="contents-orbit" aria-hidden="true"></div><p class="contents-note">${rtl ? "نمای کلی فصل‌ها و مسیر مطالعه" : "Section list and page references"}</p></div><div class="contents-list"><div class="contents-heading"><span>${pageLogo}${brandName}</span><b>${rtl ? "فهرست" : "CONTENTS"}</b></div><ol>${tocEntries}</ol><div class="contents-foot">${rtl ? "نمای کلی بخش‌های سند" : "DOCUMENT SECTION INDEX"}</div></div></section>`
    : "";
  const dividerSlots = [...(artwork.divider?.textSlots || [])].sort(
    (a, b) => (Number(b.fontSizePt) || 0) - (Number(a.fontSizePt) || 0),
  );
  const spreads = groups
    .map((group, groupIndex) => {
      const first = group[0];
      const pageNo = String(groupIndex + 1).padStart(2, "0");
      const sectionsHtml = group
        .map(
          (section, index) =>
            `<section class="proposal-section level-${section.level}"><div class="section-kicker"><span>${pageNo}.${index + 1}</span><i></i></div><h${Math.min(4, section.level + 1)}>${escapeHtml(section.title)}</h${Math.min(4, section.level + 1)}><div class="section-copy">${renderMarkdownHtml(section.content)}</div></section>`,
        )
        .join("");
      const printedPageNumber = String(groupPageNumbers[groupIndex]).padStart(
        2,
        "0",
      );
      const bodyImage = safeArtworkDataUrl(artwork.body?.dataUrl);
      const dividerPage =
        dividerImage && first.level === 1
          ? `<section class="designer-page section-divider reference-art-page" style="background-image:url('${dividerImage}')">${artworkTextSlot(dividerSlots[0], first.title, "reference-divider-title", rtl)}</section>`
          : "";
      return `${dividerPage}<section class="designer-page spread-page spread-variant-${groupIndex % 4} bg-${backgroundTreatment} motif-${decorativeMotifClass}${bodyImage ? " reference-body-page" : ""}" style="--spread-accent:${groupIndex % 2 ? theme.red : theme.blue}${bodyImage ? `;background-image:url('${bodyImage}')` : ""}"><div class="spread-art"><div class="spread-circle spread-circle-a"></div><div class="spread-circle spread-circle-b"></div><div class="spread-overline">${pageLogo}${brandName} <span>/</span> ${rtl ? "پروپوزال" : "PROJECT PROPOSAL"}</div><div class="spread-number">${pageNo}</div><div class="spread-label">${escapeHtml(first.title)}</div><div class="spread-foot">${printedPageNumber} / ${String(totalPageCount).padStart(2, "0")}</div></div><div class="spread-content"><div class="running-head"><span>${escapeHtml(project.docTitle || project.title || brandName)}</span><b>${printedPageNumber}</b></div>${sectionsHtml}<div class="spread-rule"></div></div></section>`;
    })
    .join("");
  const closingArtwork = artwork.closing;
  const closingSlots = [...(closingArtwork?.textSlots || [])]
    .filter((slot) => Number(slot.y) >= 30 && Number(slot.y) <= 75)
    .sort((a, b) => Number(a.y) - Number(b.y));
  const finalSection = sections.at(-1);
  const closingHeading =
    finalSection?.title || (rtl ? "گام بعدی" : "Next steps");
  const closingCopy = finalSection?.content
    ?.split(/\r?\n/)
    .find((line) => line.trim() && !/^(?:#{1,6}\s|[-*]\s|\|)/.test(line))
    ?.replace(/\*\*/g, "")
    .slice(0, 180);
  const closing = !includeClosing
    ? ""
    : closingImage
      ? `<section class="designer-page closing-page reference-art-page" style="background-image:url('${closingImage}')">${artworkTextSlot(closingSlots[0], closingHeading, "reference-closing-title", rtl)}${artworkTextSlot(closingSlots[1], closingCopy || brand.tagline || "", "reference-closing-copy", rtl)}</section>`
      : `<section class="designer-page closing-page generic-closing-page"><p class="eyebrow">${rtl ? "پایان پیشنهاد" : "THE END"}</p><h2>${escapeHtml(closingHeading)}</h2>${closingCopy ? `<p>${escapeHtml(closingCopy)}</p>` : ""}<strong>${pageLogo}${brandName}</strong></section>`;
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
  const pageOrientations = referencePageOrientations(project);
  const orientationCounts = Object.values(pageOrientations).reduce(
    (counts, value) => ({ ...counts, [value]: (counts[value] || 0) + 1 }),
    {},
  );
  const inferredOrientation = Object.entries(orientationCounts).sort(
    (a, b) => b[1] - a[1],
  )[0]?.[0];
  const orientation = option(
    "pageOrientation",
    ["portrait", "landscape", "square"],
    inferredOrientation || "landscape",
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
  const artBackground = option(
    "backgroundTreatment",
    ["layered", "gradient", "editorial-grid", "minimal"],
    "layered",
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
  const dimensionsFor = (pageOrientation) =>
    pageOrientation === "square"
      ? {
          width: "210mm",
          height: "210mm",
          maxWidth: "794px",
          maxHeight: "794px",
          pageSize: "210mm 210mm",
        }
      : pageOrientation === "portrait"
        ? {
            width: "210mm",
            height: "297mm",
            maxWidth: "794px",
            maxHeight: "1123px",
            pageSize: "A4 portrait",
          }
        : {
            width: "297mm",
            height: "210mm",
            maxWidth: "1123px",
            maxHeight: "794px",
            pageSize: "A4 landscape",
          };
  const referenceOrientations = referencePageOrientations(project);
  const referencePageMap = templateProfile.referencePages || {};
  const orientationForReferencePage = (pageNumber, fallback) =>
    referenceOrientations[Number(pageNumber)] || fallback;
  const coverDimensions = dimensionsFor(
    orientationForReferencePage(referencePageMap.coverPage || 1, orientation),
  );
  const contentsDimensions = dimensionsFor(
    orientationForReferencePage(
      referencePageMap.contentsPage || 2,
      orientation,
    ),
  );
  const spreadDimensions = dimensionsFor(
    orientationForReferencePage(referencePageMap.bodyPage || 3, orientation),
  );
  const closingDimensions = dimensionsFor(
    orientationForReferencePage(
      referencePageMap.closingPage || Object.keys(referenceOrientations).length,
      orientationForReferencePage(referencePageMap.bodyPage || 3, orientation),
    ),
  );
  const css = `@page cover{size:${coverDimensions.pageSize};margin:0}@page contents{size:${contentsDimensions.pageSize};margin:0}@page spread{size:${spreadDimensions.pageSize};margin:0}@page closing{size:${closingDimensions.pageSize};margin:0}:root{--brand-primary:${tokens.primary};--brand-accent:${tokens.accent};--brand-secondary:${tokens.secondary};--brand-surface:${tokens.surface};--brand-font:${htmlFont};--ink:${theme.titleInk};--dark:${theme.dark};--blue:${theme.blue};--pink:${theme.pink};--red:${theme.red};--aqua:${theme.aqua};--paper:${theme.paper};--accent:${tokens.accent};--font:${htmlFont},Arial,sans-serif;--direction:${direction}}*{box-sizing:border-box}html{direction:${direction};font-family:var(--font)}body{margin:0;background:#e8e9ed;color:var(--ink);font-family:var(--font);direction:${direction}}main{display:block}.designer-page{position:relative;margin:24px auto 40px;overflow:hidden;box-shadow:0 20px 60px #20253030;break-after:page;page-break-after:always;-webkit-print-color-adjust:exact;print-color-adjust:exact}.designer-page:last-child{break-after:auto;page-break-after:auto}.cover-page{page:cover;width:210mm;height:297mm;background:var(--blue);color:#fff;padding:15mm;display:flex;flex-direction:column;justify-content:space-between}.cover-shapes{position:absolute;inset:0;overflow:hidden;pointer-events:none}.shape{position:absolute;display:block;border-radius:50%}.shape-red{width:92mm;height:92mm;background:var(--red);left:4%;top:-14%;opacity:.98}.shape-pink{width:112mm;height:112mm;background:var(--pink);right:-9%;top:-19%}.shape-aqua{width:106mm;height:106mm;background:var(--aqua);right:-28%;top:29%}.shape-orbit{width:130mm;height:130mm;border:24mm solid var(--dark);left:11%;bottom:-27%;opacity:.96}.cover-top,.cover-title,.cover-meta{position:relative;z-index:1}.cover-top{display:flex;justify-content:space-between;align-items:center;font-size:10pt;letter-spacing:.1em}.brand-lockup{display:flex;align-items:center;gap:10px;font-weight:800}.brand-lockup img{max-width:30mm;max-height:16mm;object-fit:contain}.brand-lockup small{display:block;font-size:7pt;font-weight:500;opacity:.8;letter-spacing:0}.cover-mark{font-size:8pt;opacity:.9}.cover-title{align-self:stretch;max-width:88%;background:var(--dark);margin-inline-start:-15mm;padding:13mm 12mm 16mm;position:relative}.cover-title:after{content:"";position:absolute;right:-22mm;top:0;width:22mm;height:100%;background:var(--blue);clip-path:polygon(0 0,100% 0,100% 100%,0 100%)}.eyebrow{font-size:8pt;letter-spacing:.17em;font-weight:800;text-transform:uppercase;margin:0 0 6mm;opacity:.9}.cover-title h1{font-size:38pt;line-height:1.03;max-width:95%;margin:0;overflow-wrap:anywhere}.cover-subtitle{font-size:15pt;line-height:1.45;margin:7mm 0 0;color:var(--aqua)}.cover-meta{display:grid;grid-template-columns:1fr 1fr;gap:10mm 6mm;border-top:1px solid #ffffff80;padding-top:7mm}.cover-meta div{display:grid;gap:2mm}.cover-meta span{font-size:7pt;letter-spacing:.13em;opacity:.8}.cover-meta strong{font-size:10pt}.contents-page{page:contents;width:297mm;height:210mm;background:#fff;display:grid;grid-template-columns:1fr 1fr;direction:ltr}.contents-dark{position:relative;background:var(--dark);color:#fff;padding:15mm 16mm;overflow:hidden}.contents-dark h2{max-width:92%;font-size:38pt;line-height:1.02;margin:0;position:relative;z-index:1}.contents-dark sup{color:var(--blue);font-size:.6em}.contents-note{position:absolute;z-index:1;left:16mm;bottom:16mm;max-width:65%;font-size:10pt;line-height:1.6;color:#fff}.contents-orbit{position:absolute;width:94mm;height:94mm;border:18mm solid var(--blue);border-radius:50%;right:-35mm;bottom:-30mm;opacity:.8}.contents-list{padding:14mm 16mm;display:flex;flex-direction:column}.contents-heading{display:flex;justify-content:space-between;align-items:center;color:var(--dark);font-weight:800;text-transform:uppercase;letter-spacing:.06em;font-size:11pt}.contents-heading b{font-size:8pt;color:var(--blue)}.contents-list ol{list-style:none;padding:0;margin:auto 0;display:grid;gap:0}.contents-list li{display:grid;grid-template-columns:16mm 1fr 12mm;align-items:center;border-bottom:1px solid var(--dark);padding:4mm 0;font-size:12pt;font-weight:700}.toc-number{color:var(--blue);font-size:9pt}.contents-list li b{text-align:end;color:var(--dark);font-size:9pt}.contents-foot{font-size:7pt;letter-spacing:.12em;color:#697078}.spread-page{page:spread;width:297mm;height:auto;min-height:210mm;overflow:visible;background:#fff;display:grid;grid-template-columns:1fr 1fr;direction:ltr}.spread-art{position:relative;background:var(--dark);color:#fff;overflow:hidden;padding:14mm;display:flex;flex-direction:column;justify-content:space-between}.spread-art:before{content:"";position:absolute;inset:0 auto 0 50%;width:50%;background:var(--spread-accent);opacity:.96}.spread-circle{position:absolute;border-radius:50%;pointer-events:none}.spread-circle-a{width:105mm;height:105mm;right:-45mm;top:-30mm;background:var(--pink)}.spread-circle-b{width:86mm;height:86mm;left:-35mm;bottom:-37mm;border:17mm solid var(--aqua);opacity:.8}.spread-overline,.spread-number,.spread-label,.spread-foot{z-index:1;position:relative}.spread-overline{font-size:8pt;letter-spacing:.1em;font-weight:800;max-width:75%}.spread-overline span{color:var(--pink)}.spread-number{font-size:100pt;line-height:.8;font-weight:900;letter-spacing:-.08em;margin:auto 0;color:#fff}.spread-number sup{font-size:30pt;color:var(--pink);vertical-align:top}.spread-label{max-width:90%;font-size:26pt;line-height:1.05;font-weight:800}.spread-foot{font-size:8pt;letter-spacing:.12em}.spread-content{padding:12mm 15mm;overflow:visible;display:flex;flex-direction:column;gap:3mm}.running-head{display:flex;justify-content:space-between;color:#404850;font-size:7pt;letter-spacing:.12em;font-weight:800;border-bottom:1px solid #d7d9dc;padding-bottom:3mm}.running-head b{color:var(--spread-accent)}.spread-content blockquote{font-size:19pt;line-height:1.23;font-weight:800;color:var(--dark);margin:4mm 0 2mm;padding-inline-start:8mm;border-inline-start:3mm solid var(--spread-accent)}.proposal-section{margin:2mm 0 4mm}.section-kicker{display:flex;align-items:center;gap:3mm;color:var(--spread-accent);font-size:8pt;font-weight:900;letter-spacing:.08em}.section-kicker i{height:1px;flex:1;background:#d7d9dc}.proposal-section h2,.proposal-section h3,.proposal-section h4{margin:1mm 0 2mm;color:var(--dark);line-height:1.2}.proposal-section h2{font-size:20pt}.proposal-section h3{font-size:15pt}.proposal-section h4{font-size:12pt}.section-copy{font-size:8.5pt;line-height:1.55;color:#3f454a}.section-copy p{margin:0 0 2.2mm}.section-copy ul,.section-copy ol{margin:1mm 0 2mm;padding-inline-start:5mm}.section-copy ol{list-style-type:decimal}.section-copy blockquote{margin:2mm 0;padding-inline-start:4mm;border-inline-start:1mm solid var(--spread-accent);font-weight:700;color:var(--dark)}.section-copy code{font-family:monospace;background:var(--brand-surface);padding:.2em .4em}.section-copy li{padding-inline-start:1mm;margin:.5mm 0}.section-copy li::marker{color:var(--spread-accent)}.section-copy table{width:100%;border-collapse:collapse;font-size:8pt;margin:2mm 0}.section-copy th,.section-copy td{padding:1.7mm 2mm;border-bottom:1px solid #d8dade;text-align:start}.section-copy th{background:var(--aqua);color:var(--dark)}.spread-rule{height:2mm;width:18mm;background:var(--spread-accent);margin-top:auto}@media screen{.cover-page{max-width:794px;max-height:1123px}.contents-page{max-width:1123px;max-height:794px}.spread-page{max-width:1123px}}@media print{body{background:#fff}.designer-page{margin:0;box-shadow:none;width:auto;height:auto;break-after:page;page-break-after:always}.designer-page:last-child{break-after:auto;page-break-after:auto}.cover-page{width:210mm;height:297mm}.contents-page{width:297mm;height:210mm}.spread-page{width:297mm;height:auto;min-height:210mm;overflow:visible}.spread-content{overflow:visible}.section-copy{font-size:9pt}}`;
  const panelPlacement =
    composition === "single-column"
      ? ".spread-art,.spread-content{grid-column:1}"
      : sidebarSide === "left"
        ? ".spread-art{grid-column:1}.spread-content{grid-column:2}"
        : ".spread-art{grid-column:2}.spread-content{grid-column:1}";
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
  const creativeBackgroundCss = {
    layered:
      ".cover-page.cover-bg-layered{background-image:radial-gradient(ellipse at 84% 12%,color-mix(in srgb,var(--pink) 75%,transparent) 0 18%,transparent 42%),radial-gradient(ellipse at 8% 92%,color-mix(in srgb,var(--aqua) 35%,transparent) 0 22%,transparent 48%),linear-gradient(132deg,var(--blue),var(--dark) 78%)}",
    gradient:
      ".cover-page.cover-bg-gradient{background-image:linear-gradient(132deg,var(--blue) 0%,var(--dark) 68%,var(--red) 145%)}",
    "editorial-grid":
      ".cover-page.cover-bg-editorial-grid{background-image:linear-gradient(115deg,var(--dark) 0 62%,var(--blue) 62% 100%),repeating-linear-gradient(0deg,transparent 0 17mm,#ffffff14 17mm 17.3mm)}",
    minimal:
      ".cover-page.cover-bg-minimal{background-image:linear-gradient(145deg,var(--blue),var(--dark));}",
  }[artBackground];
  const creativeMotifCss = {
    none: ".cover-motif-none .cover-shapes{display:none}",
    geometric:
      '.cover-motif-geometric .cover-shapes:before{content:"";position:absolute;inset:0 0 0 45%;background:repeating-linear-gradient(135deg,transparent 0 17px,#ffffff13 18px 19px);clip-path:polygon(18% 0,100% 0,100% 100%,0 100%)}.cover-motif-geometric .shape-orbit{transform:rotate(-18deg)}',
    editorial:
      '.cover-motif-editorial .cover-shapes:before{content:"";position:absolute;inset:8% 7%;border:1px solid #ffffff70;border-inline-start:0;border-bottom:0}.cover-motif-editorial .shape-orbit{border-radius:0;width:84mm;height:84mm;border-width:1px 0 0 1px}',
    organic:
      '.cover-motif-organic .cover-shapes:before{content:"";position:absolute;width:68%;height:35%;right:-8%;top:24%;background:radial-gradient(ellipse,var(--pink),transparent 70%);filter:blur(2px)}.cover-motif-organic .shape-orbit{transform:rotate(24deg)}',
  }[decorativeMotif];
  const innerPageBackgroundCss = {
    layered:
      ".spread-page.bg-layered:not(.reference-body-page) .spread-content{background-image:radial-gradient(ellipse at 92% 0%,var(--brand-surface) 0,transparent 42%),linear-gradient(145deg,#fff,var(--paper))}",
    gradient:
      ".spread-page.bg-gradient:not(.reference-body-page) .spread-content{background-image:linear-gradient(145deg,#fff,var(--brand-surface))}",
    "editorial-grid":
      ".spread-page.bg-editorial-grid:not(.reference-body-page) .spread-content{background-image:linear-gradient(90deg,transparent 0 94%,var(--brand-surface) 94% 100%),repeating-linear-gradient(0deg,transparent 0 24mm,#2739750a 24mm 24.2mm)}",
    minimal: "",
  }[artBackground];
  const innerPageMotifCss = {
    none: "",
    geometric:
      '.spread-page.motif-geometric .spread-art:after{content:"";position:absolute;inset:12% 8% 12% 54%;border:1px solid #ffffff66;clip-path:polygon(18% 0,100% 0,82% 100%,0 100%)}',
    editorial:
      '.spread-page.motif-editorial .spread-art:after{content:"";position:absolute;inset:8% 10%;border-top:1px solid #ffffff70;border-bottom:1px solid #ffffff70;opacity:.85}',
    organic:
      '.spread-page.motif-organic .spread-art:after{content:"";position:absolute;width:72%;height:44%;right:-22%;top:28%;border:1px solid #ffffff55;border-radius:48% 52% 62% 38% / 55% 35% 65% 45%;transform:rotate(-18deg)}',
  }[decorativeMotif];
  const profileCss = [
    `@page cover{size:${coverDimensions.pageSize};margin:0}@page contents{size:${contentsDimensions.pageSize};margin:0}@page spread{size:${spreadDimensions.pageSize};margin:0}@page closing{size:${closingDimensions.pageSize};margin:0}.closing-page{page:closing}.section-divider{page:spread}`,
    `:root{--profile-sidebar-ratio:${sidebarRatio};--profile-whitespace:${whitespaceScale}}`,
    creativeBackgroundCss,
    creativeMotifCss,
    `.spread-page.spread-variant-1 .spread-art:before{inset:0 0 0 48%;width:52%;clip-path:polygon(28% 0,100% 0,100% 100%,0 100%)}.spread-page.spread-variant-1 .spread-circle-a{width:122mm;height:122mm;right:-54mm;top:-40mm}.spread-page.spread-variant-2 .spread-art:before{inset:0 0 0 66%;width:34%;clip-path:polygon(0 0,100% 0,100% 100%,42% 100%)}.spread-page.spread-variant-2 .spread-circle-b{width:112mm;height:112mm;left:-52mm;bottom:-43mm;border-width:12mm}.spread-page.spread-variant-3 .spread-art:before{inset:0 0 0 42%;width:58%;clip-path:polygon(40% 0,100% 0,100% 100%,0 100%)}.spread-page.spread-variant-3 .spread-art:after{content:"";position:absolute;inset:9%;border:1px solid #ffffff80;background:repeating-linear-gradient(135deg,transparent 0 12px,#ffffff12 13px 14px);clip-path:polygon(16% 0,100% 0,84% 100%,0 100%)}.spread-page.spread-variant-3 .spread-number{align-self:flex-start;font-size:clamp(64pt,10vw,112pt)}`,
    `.cover-page{isolation:isolate;background-color:var(--blue)}.cover-page:before{content:"";position:absolute;inset:0 auto 0 0;width:3mm;background:var(--pink);z-index:0}.cover-title{max-width:92%;padding:16mm 13mm 17mm;border-inline-start:2mm solid var(--pink);background:linear-gradient(118deg,var(--dark),color-mix(in srgb,var(--dark) 88%,var(--blue)));box-shadow:0 10mm 24mm #10131b38}.cover-title h1{font-size:clamp(34pt,5vw,48pt);line-height:.98;letter-spacing:-.035em;text-wrap:balance}.cover-meta{align-self:stretch;grid-template-columns:repeat(auto-fit,minmax(34mm,1fr));gap:3mm;border:0;border-radius:2mm;background:#ffffffed;color:var(--dark);padding:5mm;max-width:92%;box-shadow:0 4mm 14mm #15192222}.cover-meta div{padding:2mm 3mm;border-inline-start:1px solid color-mix(in srgb,var(--dark) 18%,transparent)}.cover-meta span{font-size:6.5pt;color:var(--dark);font-weight:800;opacity:.65}.cover-meta strong{font-size:9pt;line-height:1.35}.cover-mark{border:1px solid #ffffff70;border-radius:99px;padding:2.5mm 4mm;letter-spacing:.15em}.contents-dark{background:linear-gradient(145deg,var(--dark),color-mix(in srgb,var(--dark) 76%,var(--blue)))}.contents-list{background:linear-gradient(150deg,#fff 68%,color-mix(in srgb,var(--aqua) 28%,#fff))}.contents-list li{grid-template-columns:14mm 1fr 14mm;min-height:13mm;border-bottom:1px solid color-mix(in srgb,var(--dark) 24%,transparent);transition:background .2s ease}.contents-list li:nth-child(odd){background:linear-gradient(90deg,transparent 0 96%,var(--blue) 96% 100%)}.contents-list li b{font-variant-numeric:tabular-nums}.spread-art{isolation:isolate;background:linear-gradient(155deg,var(--dark),color-mix(in srgb,var(--dark) 74%,#111))}.spread-art:before{inset:0 0 0 56%;width:44%;background:linear-gradient(160deg,var(--spread-accent),color-mix(in srgb,var(--spread-accent) 72%,var(--pink)));clip-path:polygon(16% 0,100% 0,100% 100%,0 100%)}.spread-number{font-size:clamp(72pt,12vw,136pt);font-variant-numeric:tabular-nums;text-shadow:0 4mm 16mm #1118}.spread-label{font-size:clamp(26pt,4vw,38pt);letter-spacing:-.025em;text-wrap:balance}.spread-content{position:relative;background:linear-gradient(145deg,#fff 70%,color-mix(in srgb,var(--aqua) 18%,#fff));padding-top:16mm}.spread-content:before{content:"";position:absolute;top:0;inset-inline-start:15mm;width:22mm;height:2mm;background:var(--spread-accent)}.running-head{font-size:8pt;letter-spacing:.08em;padding-bottom:4mm}.section-kicker{font-variant-numeric:tabular-nums;letter-spacing:.12em;padding-bottom:1.5mm}.proposal-section h2,.proposal-section h3,.proposal-section h4{letter-spacing:-.015em}.proposal-section h2{font-size:22pt}.section-copy{font-size:9.5pt;line-height:1.62}.section-copy p{max-width:92%;line-height:1.62}.section-copy th{border-bottom:2px solid var(--spread-accent)}`,
    innerPageBackgroundCss,
    innerPageMotifCss,
    ".reference-brand-logo{position:absolute;z-index:5;max-height:14%;object-fit:contain}.page-brand-logo{max-width:14mm;max-height:8mm;object-fit:contain;vertical-align:middle;margin-inline-end:2mm}.spread-overline{display:flex;align-items:center;gap:2mm}.generic-closing-page strong{display:flex;align-items:center;gap:3mm}.generic-closing-page .page-brand-logo{max-width:28mm;max-height:14mm}",
    `.cover-page{width:${coverDimensions.width};height:${coverDimensions.height};${coverStyle === "minimal" ? "background:var(--paper);color:var(--dark);" : ""}${coverStyle === "full-bleed" ? "padding:0;" : ""}${coverStyle === "none" ? "display:none;" : ""}}.closing-page{width:${closingDimensions.width};height:${closingDimensions.height}}.section-divider{width:${spreadDimensions.width};height:${spreadDimensions.height}}.reference-art-page{background-size:100% 100%;background-repeat:no-repeat;padding:0}.reference-art-page>div{position:absolute;z-index:2;line-height:1.35;overflow-wrap:anywhere}.generic-closing-page{display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;background:var(--brand-primary);color:#fff;padding:14mm}.generic-closing-page h2{font-size:30pt;max-width:80%;margin:0 0 8mm}.generic-closing-page p:not(.eyebrow){max-width:75%;font-size:13pt;line-height:1.7}.generic-closing-page strong{position:absolute;bottom:12mm;font-size:11pt}`,
    `.cover-title{text-align:${titleAlignment === "start" ? "start" : titleAlignment === "end" ? "end" : "center"}}.cover-title h1{max-width:100%}`,
    `.contents-page{width:${contentsDimensions.width};height:${contentsDimensions.height}}.spread-page{width:${spreadDimensions.width};height:auto;min-height:${spreadDimensions.height};overflow:visible;grid-template-columns:${columns}}`,
    panelPlacement,
    `.spread-content{padding:calc(12mm * var(--profile-whitespace)) calc(15mm * var(--profile-whitespace));gap:calc(3mm * var(--profile-whitespace))}.proposal-section{margin:calc(2mm * var(--profile-whitespace)) 0 calc(4mm * var(--profile-whitespace))}`,
    `.spread-page .spread-art{${composition === "single-column" ? "min-height:32mm" : ""}}.reference-body-page{background-size:100% 100%;background-repeat:no-repeat}.reference-body-page .spread-art{display:none}.reference-body-page .spread-content{grid-column:1/-1;background:#ffffffde;margin:14mm 12mm;padding:10mm 12mm;border-radius:2mm}.reference-contents-page{background-size:100% 100%;background-repeat:no-repeat}.reference-contents-page .contents-dark{background:#262a32d9}.reference-contents-page .contents-list{background:#ffffffdf}`,
    `.running-head{${headerStyle === "plain" ? "border:0" : headerStyle === "band" ? "background:var(--brand-surface);padding:3mm" : ""}${headerStyle === "running" ? "position:sticky;top:0;" : ""}}`,
    `.proposal-section h2,.proposal-section h3,.proposal-section h4{${sectionTreatment === "panel" ? "background:var(--brand-surface);padding:2mm 3mm" : sectionTreatment === "rule" ? "border-bottom:1px solid var(--spread-accent);padding-bottom:2mm" : ""}}`,
    `.section-kicker{${sectionTreatment === "plain" ? "display:none" : ""}}`,
    `.cover-shapes{${decorativeMotif === "none" ? "display:none" : ""}}.shape{${decorativeMotif === "organic" ? "border-radius:42% 58% 61% 39% / 53% 37% 63% 47%" : decorativeMotif === "editorial" ? "border-radius:0" : ""}}`,
    `.density-${density} .section-copy{line-height:${densityLineHeight}}`,
    `@media screen{.cover-page{max-width:${coverDimensions.maxWidth};max-height:${coverDimensions.maxHeight}}.contents-page{max-width:${contentsDimensions.maxWidth};max-height:${contentsDimensions.maxHeight}}.closing-page{max-width:${closingDimensions.maxWidth};max-height:${closingDimensions.maxHeight}}.section-divider,.spread-page{max-width:${spreadDimensions.maxWidth};max-height:${spreadDimensions.maxHeight}}`,
  ].join("");
  const includeCover = coverStyle !== "none";
  return `<!doctype html><html lang="${language}" dir="${direction}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>${allFonts}${css}${profileCss}</style></head><body class="profile-${composition} density-${density}"><main>${includeCover ? cover : ""}${contents}${spreads}${closing}</main></body></html>`;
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
