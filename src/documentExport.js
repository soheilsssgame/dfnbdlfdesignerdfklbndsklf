const DEFAULT_COLORS = {
  primary: "#273975",
  secondary: "#7967D8",
  accent: "#E5A865",
  surface: "#EFF2FC",
  ink: "#252B40",
};
const FONT_OPTIONS = new Set(["Vazirmatn", "Tahoma", "Arial"]);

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
  const font = FONT_OPTIONS.has(brand.font) ? brand.font : "Vazirmatn";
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

export function buildBrandedHtml(project, brand = {}, logo = "", fonts = {}) {
  const tokens = brandTokens(brand);
  const title = escapeHtml(
    project.docTitle || project.title || "سند طراحی‌شده",
  );
  const subtitle = escapeHtml(project.subtitle || "");
  const brandName = escapeHtml(brand.name || "");
  const tagline = escapeHtml(brand.tagline || "");
  const logoSource = safeLogoSource(logo);
  const fontFace = (source, unicodeRange) =>
    /^data:font\/woff2;base64,[A-Za-z0-9+/=]+$/.test(source || "")
      ? `@font-face{font-family:'Vazirmatn Variable';src:url('${source}') format('woff2');font-weight:100 900;font-style:normal;font-display:swap;unicode-range:${unicodeRange}}`
      : "";
  const embeddedFonts =
    tokens.font === "Vazirmatn"
      ? `${fontFace(fonts.arabic, "U+0600-06FF,U+0750-077F,U+0870-08FF,U+200C-200E,U+FB50-FDFF,U+FE70-FEFC")}${fontFace(fonts.latinExt, "U+0100-02FF,U+1E00-1EFF")}${fontFace(fonts.latin, "U+0000-00FF,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215")}`
      : "";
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
${embeddedFonts}
:root{--brand-primary:${tokens.primary};--brand-secondary:${tokens.secondary};--brand-accent:${tokens.accent};--brand-surface:${tokens.surface};--brand-ink:${tokens.ink};--brand-font:${htmlFont},Tahoma,Arial,sans-serif}
*{box-sizing:border-box}html{direction:rtl}body{font-family:var(--brand-font);color:var(--brand-ink);max-width:800px;margin:40px auto;padding:0 24px;line-height:2;font-size:15px}
.brand-identity{display:flex;align-items:center;gap:14px;padding-bottom:16px;margin-bottom:24px;border-bottom:3px solid var(--brand-accent);color:var(--brand-primary)}.brand-identity img{max-width:100px;max-height:56px;object-fit:contain}.brand-identity div{display:flex;flex-direction:column;gap:2px}.brand-identity strong{font-size:17px}.brand-identity span{font-size:12px;color:var(--brand-secondary)}
h1{font-size:26px;line-height:1.6;color:var(--brand-primary);margin:0 0 6px} .subtitle{color:var(--brand-secondary);margin:0 0 28px;padding-bottom:16px;border-bottom:1px solid var(--brand-surface)}
h2,h3,h4{color:var(--brand-primary);line-height:1.7;margin:22px 0 8px;break-after:avoid}h2{font-size:21px;border-bottom:1px solid var(--brand-surface);padding-bottom:5px}h3{font-size:18px}h4{font-size:16px}p{margin:0 0 10px;white-space:pre-wrap}strong{color:var(--brand-primary)}.content-list{padding-right:24px;margin:8px 0 16px}.content-list li{padding-right:4px;margin:4px 0}.content-list li::marker{color:var(--brand-accent)}table{width:100%;border-collapse:collapse;margin:16px 0 22px;break-inside:avoid}th,td{padding:8px 10px;border:1px solid var(--brand-surface);text-align:right}th{background:var(--brand-surface);border-bottom:2px solid var(--brand-accent);color:var(--brand-primary)}
@media print{body{max-width:none;margin:0;padding:0;font-size:11pt;-webkit-print-color-adjust:exact;print-color-adjust:exact}.brand-identity,h1,h2,h3,h4,table{break-inside:avoid}a{color:inherit}}
</style>
</head>
<body>${identity}<main><h1>${title}</h1>${subtitle ? `<p class="subtitle">${subtitle}</p>` : ""}${renderMarkdownHtml(project.content || "")}</main></body>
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
