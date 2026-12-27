import {
  Document,
  Paragraph,
  TextRun,
  ImageRun,
  Table,
  TableRow,
  TableCell,
  HeadingLevel,
  AlignmentType,
  WidthType,
  BorderStyle,
  VerticalAlign,
  TableLayoutType,
  HeightRule,
  PageOrientation,
  HorizontalPositionAlign,
  HorizontalPositionRelativeFrom,
  VerticalPositionAlign,
  VerticalPositionRelativeFrom,
  TextWrappingType,
} from "docx";

const RESUME_SECTIONS =
  /^(?:خلاصه(?: اجرایی)?|سوابق شغلی|تجربه(?:ٔ|‌)?\s*(?:نمونه|(?:های|‌های)?(?: کاری| حرفه‌ای| شغلی))?|تحصیلات|سوابق تحصیلی|پروژه‌ها|دستاوردها|گواهینامه‌ها|افتخارات|مهارت(?:‌های)?(?: تخصصی| نرم)?|توانمندی‌ها|زبان‌ها|اطلاعات تماس|اطلاعات تکمیلی|دوره‌ها)(?:\s*[:：])?$/i;
const SIDEBAR_SECTIONS = /^(?:مهارت|توانمندی|زبان|اطلاعات تماس)/i;
const SVG_FALLBACK_PNG = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/7Z0AAAAASUVORK5CYII=",
  ),
  (character) => character.charCodeAt(0),
);
const NO_TABLE_BORDERS = Object.fromEntries(
  ["top", "bottom", "left", "right", "insideHorizontal", "insideVertical"].map(
    (edge) => [edge, { style: BorderStyle.NIL, size: 0, color: "FFFFFF" }],
  ),
);

function parseResumeContent(content) {
  const data = { name: "", role: "", contact: [], sections: [] };
  let current = null;
  for (const rawLine of String(content || "").split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    const heading = line.match(/^#{1,3}\s+(.+)$/)?.[1]?.trim();
    const keyValue = line.match(/^([^:：]{2,24})\s*[:：]\s*(.+)$/);
    const label = keyValue?.[1].replace(/\s/g, "");
    const value = keyValue?.[2].trim();
    if (keyValue && /^(?:نام|نام‌و‌نام‌خانوادگی|نام‌کامل)$/.test(label)) {
      data.name = value;
      continue;
    }
    if (
      keyValue &&
      /^(?:عنوانشغلی|عنوان‌شغلی|عنوانتخصصی|عنوان‌تخصصی|سمت|عنوان)$/.test(label)
    ) {
      if (/^رزومه|^نمونه/i.test(value)) continue;
      data.role = value;
      continue;
    }
    if (
      keyValue &&
      /^(?:شهر|محل‌سکونت|آدرس|تلفن|موبایل|تماس|ایمیل|پست‌الکترونیک|وب‌سایت|لینکدین)$/.test(
        label,
      )
    ) {
      data.contact.push({ label: keyValue[1].trim(), value });
      continue;
    }
    if (/^نمونه(?:ٔ|‌)?\s*(?:آزمایشی|ساختگی)/.test(line)) continue;
    const candidateHeading = heading || line.replace(/^[-•*]\s*/, "");
    if (RESUME_SECTIONS.test(candidateHeading)) {
      current = { title: candidateHeading.replace(/[:：]$/, ""), lines: [] };
      data.sections.push(current);
      continue;
    }
    if (!heading && keyValue && /^(?:نمونهٔ آزمایشی|نمونه|رزومه)$/.test(label))
      continue;
    if (!current) {
      current = { title: "اطلاعات تکمیلی", lines: [] };
      data.sections.push(current);
    }
    current.lines.push(line.replace(/^[-*]\s+/, "• "));
  }
  if (!data.name) data.name = "[نام و نام‌خانوادگی]";
  if (!data.role) data.role = "[عنوان تخصصی]";
  return data;
}

function markdownTextRuns(
  input,
  { font, size, color, bold = false, italics = false, rightToLeft = true } = {},
) {
  const tokens = String(input || "")
    .split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g)
    .filter(Boolean);
  return tokens.map((token) => {
    const isBold = token.startsWith("**") && token.endsWith("**");
    const isItalic = !isBold && token.startsWith("*") && token.endsWith("*");
    const isCode = token.startsWith("`") && token.endsWith("`");
    const display =
      isBold || isItalic || isCode
        ? token.slice(isBold ? 2 : 1, -(isBold ? 2 : 1))
        : token;
    return new TextRun({
      text: display,
      rightToLeft,
      font: isCode ? "Consolas" : font,
      size,
      bold: bold || isBold,
      italics: italics || isItalic,
      color,
    });
  });
}

function makeResumeParagraph(
  text,
  {
    size = 20,
    color = "343A36",
    bold = false,
    before = 0,
    after = 85,
    center = false,
    left = false,
    borderColor,
  } = {},
) {
  const value = String(text || "");
  return new Paragraph({
    alignment: center
      ? AlignmentType.CENTER
      : left
        ? AlignmentType.LEFT
        : AlignmentType.RIGHT,
    bidirectional: !left,
    keepLines: true,
    spacing: { before, after, line: 280 },
    ...(borderColor
      ? {
          border: {
            bottom: {
              style: BorderStyle.SINGLE,
              size: 5,
              color: borderColor,
              space: 7,
            },
          },
        }
      : {}),
    children: [
      new TextRun({
        text: value,
        rightToLeft: !left,
        size,
        color: color.replace(/^#/, "").toUpperCase(),
        bold,
      }),
    ],
  });
}

function makeResumeTimelineRow(line, profile) {
  const date = line.match(
    /((?:(?:13|14|19|20|۱۳|۱۴|۱۹|۲۰)[\d۰-۹]{2})\s*(?:تا|[-–—])\s*(?:(?:13|14|19|20|۱۳|۱۴|۱۹|۲۰)[\d۰-۹]{2}|تاکنون|اکنون|حال))/,
  )?.[1];
  if (!date) return null;
  const details = line
    .replace(date, "")
    .replace(/[—–|·]\s*$/, "")
    .trim();
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    columnWidths: [5600, 2000],
    layout: TableLayoutType.FIXED,
    visuallyRightToLeft: true,
    borders: NO_TABLE_BORDERS,
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: 5600, type: WidthType.DXA },
            margins: { top: 30, bottom: 30, left: 60, right: 60 },
            children: [
              makeResumeParagraph(details, {
                size: 19,
                color: profile.primary,
                bold: true,
                after: 35,
              }),
            ],
          }),
          new TableCell({
            width: { size: 2000, type: WidthType.DXA },
            margins: { top: 30, bottom: 30, left: 40, right: 40 },
            children: [
              makeResumeParagraph(date, {
                size: 16,
                color: profile.accent,
                bold: true,
                left: true,
                after: 35,
              }),
            ],
          }),
        ],
      }),
    ],
  });
}

function buildResumeSection(section, profile) {
  const accent = profile.accent;
  const primary = profile.primary;
  const children = [
    makeResumeParagraph(section.title, {
      size: 29,
      color: primary,
      bold: true,
      before: 180,
      after: 130,
      borderColor: "D4DDD7",
    }),
  ];
  for (const line of section.lines) {
    const bullet = /^[•*-]\s*/.test(line);
    if (!bullet) {
      const timeline = makeResumeTimelineRow(line, profile);
      if (timeline) {
        children.push(timeline);
        continue;
      }
    }
    children.push(
      makeResumeParagraph(bullet ? line.replace(/^[•*-]\s*/, "") : line, {
        size: 20,
        color: "343A36",
        before: bullet ? 10 : 25,
        after: 75,
      }),
    );
    if (bullet) {
      children.push(
        makeResumeParagraph("●", {
          size: 10,
          color: accent,
          after: 0,
        }),
      );
    }
  }
  return children;
}

function createReferenceStyledResume(project, profile) {
  const parsed = parseResumeContent(project.content);
  const sideSections = parsed.sections.filter((section) =>
    SIDEBAR_SECTIONS.test(section.title),
  );
  const mainSections = parsed.sections.filter(
    (section) => !SIDEBAR_SECTIONS.test(section.title),
  );
  const sidebarChildren = [];
  const portraitSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180" viewBox="0 0 180 180"><circle cx="90" cy="90" r="86" fill="#E8F0E8"/><circle cx="90" cy="90" r="84" fill="none" stroke="#FFFFFF" stroke-width="4"/><text x="90" y="99" text-anchor="middle" ${profile.font ? `font-family="${profile.font}"` : ""} font-size="22" fill="${profile.primary}">عکس</text></svg>`;
  sidebarChildren.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 180 },
      children: [
        new ImageRun({
          data: new TextEncoder().encode(portraitSvg),
          transformation: { width: 102, height: 102 },
          type: "svg",
          fallback: { data: SVG_FALLBACK_PNG, type: "png" },
          altText: {
            title: "جایگاه تصویر",
            description: "تصویر کاربر در قالب مرجع",
          },
        }),
      ],
    }),
    makeResumeParagraph(parsed.name, {
      size: 34,
      color: profile.primary,
      bold: true,
      center: true,
      after: 70,
    }),
    makeResumeParagraph(parsed.role, {
      size: 20,
      color: profile.accent,
      center: true,
      after: 260,
    }),
    makeResumeParagraph("اطلاعات تماس", {
      size: 24,
      color: profile.primary,
      bold: true,
      after: 100,
      borderColor: "A8BFB0",
    }),
  );
  const contactRows = parsed.contact.length
    ? parsed.contact
    : [
        { label: "شهر", value: "[شهر]" },
        { label: "تلفن", value: "[تلفن]" },
        { label: "ایمیل", value: "[ایمیل]" },
      ];
  for (const item of contactRows) {
    sidebarChildren.push(
      makeResumeParagraph(`${item.label}: ${item.value}`, {
        size: 17,
        color: profile.primary,
        after: 95,
      }),
    );
  }
  for (const section of sideSections) {
    sidebarChildren.push(
      makeResumeParagraph(section.title, {
        size: 24,
        color: profile.primary,
        bold: true,
        before: 250,
        after: 100,
        borderColor: "A8BFB0",
      }),
    );
    for (const line of section.lines) {
      sidebarChildren.push(
        makeResumeParagraph(`●  ${line.replace(/^[•*-]\s*/, "")}`, {
          size: 18,
          color: profile.primary,
          after: 120,
        }),
        makeResumeParagraph("━━━━━━━━", {
          size: 11,
          color: profile.accent,
          after: 90,
        }),
      );
    }
  }
  if (!sideSections.some((section) => /مهارت|توانمندی/.test(section.title))) {
    sidebarChildren.push(
      makeResumeParagraph("مهارت‌های تخصصی", {
        size: 24,
        color: profile.primary,
        bold: true,
        before: 250,
        after: 100,
        borderColor: "A8BFB0",
      }),
      makeResumeParagraph("[مهارت‌ها از متن سند استخراج نشد]", {
        size: 17,
        color: profile.primary,
        after: 120,
      }),
    );
  }

  const mainChildren = mainSections.flatMap((section) =>
    buildResumeSection(section, profile),
  );
  if (!mainChildren.length) {
    mainChildren.push(
      makeResumeParagraph(project.docTitle || "رزومه", {
        size: 34,
        color: profile.primary,
        bold: true,
      }),
      makeResumeParagraph(project.content, { size: 20 }),
    );
  }

  const sidebarWidth = Math.round(11906 * profile.sidebarRatio);
  const mainWidth = 11906 - sidebarWidth;
  const cellMargins = { top: 440, bottom: 420, left: 280, right: 280 };
  const sidebarCell = new TableCell({
    width: { size: sidebarWidth, type: WidthType.DXA },
    verticalAlign: VerticalAlign.TOP,
    margins: cellMargins,
    shading: { fill: profile.background.replace(/^#/, "").toUpperCase() },
    children: sidebarChildren,
  });
  const mainCell = new TableCell({
    width: { size: mainWidth, type: WidthType.DXA },
    verticalAlign: VerticalAlign.TOP,
    margins: { top: 440, bottom: 420, left: 440, right: 440 },
    children: mainChildren,
  });
  const row = new TableRow({
    cantSplit: false,
    children: [sidebarCell, mainCell],
  });
  const table = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    columnWidths: [sidebarWidth, mainWidth],
    layout: TableLayoutType.FIXED,
    visuallyRightToLeft: profile.sidebarSide !== "left",
    borders: NO_TABLE_BORDERS,
    rows: [row],
  });
  return new Document({
    creator: "نقش‌نگار",
    title: project.docTitle || parsed.name,
    description: "رزومهٔ قابل‌ویرایش با برداشت رنگ و ستون‌بندی از قالب مرجع",
    styles: {
      default: {
        document: {
          run: { font: profile.font, size: 20, rightToLeft: true },
          paragraph: { bidirectional: true },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 },
            margin: { top: 0, right: 0, bottom: 0, left: 0 },
          },
        },
        children: [table],
      },
    ],
  });
}

/** Build a native OOXML Word document from the lightweight markdown-like content model. */
export async function createWordDocument(
  project,
  logo = "",
  logoName = "",
  brand = {},
  templateProfile = null,
) {
  if (
    templateProfile &&
    [
      templateProfile.primary,
      templateProfile.accent,
      templateProfile.background,
    ].every((color) => /^#[\da-f]{6}$/i.test(color || ""))
  ) {
    const visualColors = {
      primary: templateProfile.primary,
      accent: templateProfile.accent,
      surface: templateProfile.background,
    };
    const mergedColors = new Map(
      (brand.colors || []).map((item) => [item.id, item]),
    );
    for (const [id, value] of Object.entries(visualColors)) {
      mergedColors.set(id, { ...(mergedColors.get(id) || {}), id, value });
    }
    brand = { ...brand, colors: [...mergedColors.values()] };
  }
  const isResumeTemplate = /رزومه|سوابق شغلی|مهارت(?:های|‌های) تخصصی/i.test(
    templateProfile?.templateText || "",
  );
  const isResumeContent = /رزومه|نام\s*[:：]|خلاصه|سوابق شغلی|تجربه/i.test(
    `${project.docTitle || ""}\n${project.content || ""}`,
  );
  if (templateProfile && isResumeTemplate && isResumeContent) {
    const colors = {
      background: /^#[\da-f]{6}$/i.test(templateProfile.background || "")
        ? templateProfile.background.toUpperCase()
        : "#E6F0E9",
      primary: /^#[\da-f]{6}$/i.test(templateProfile.primary || "")
        ? templateProfile.primary.toUpperCase()
        : "#214B32",
      accent: /^#[\da-f]{6}$/i.test(templateProfile.accent || "")
        ? templateProfile.accent.toUpperCase()
        : "#168A4A",
      sidebarSide: templateProfile.sidebarSide === "left" ? "left" : "right",
      font: /^[\p{L}\p{N} _-]{1,48}$/u.test(brand.font || "")
        ? brand.font
        : undefined,
      sidebarRatio: Math.max(
        0.24,
        Math.min(0.46, Number(templateProfile.sidebarRatio) || 0.36),
      ),
    };
    return createReferenceStyledResume(project, colors);
  }
  const brandColor = (id, fallback) => {
    const value = brand.colors?.find((color) => color.id === id)?.value;
    return /^#[0-9A-F]{6}$/i.test(value || "")
      ? value.slice(1).toUpperCase()
      : fallback;
  };
  const primary = brandColor("primary", "273975");
  const secondary = brandColor("secondary", "7967D8");
  const accent = brandColor("accent", "E5A865");
  const surface = brandColor("surface", "EFF2FC");
  const ink = brandColor("ink", "252B40");
  const docFont = /^[\p{L}\p{N} _-]{1,48}$/u.test(brand.font || "")
    ? brand.font
    : undefined;
  const children = [];
  const hasDesignerCover = !isResumeContent;
  let contentPageStarted = false;
  const layoutProfile = brand.templateProfile || {};
  const layoutOrientation =
    layoutProfile.pageOrientation === "landscape"
      ? PageOrientation.LANDSCAPE
      : PageOrientation.PORTRAIT;
  const densityScale =
    layoutProfile.density === "compact"
      ? 0.82
      : layoutProfile.density === "airy"
        ? 1.18
        : 1;
  const whitespaceScale = Math.max(
    0.8,
    Math.min(1.25, Number(layoutProfile.whitespaceScale) || 1),
  );
  const pageWidth =
    layoutProfile.pageOrientation === "square"
      ? 11906
      : layoutOrientation === PageOrientation.LANDSCAPE
        ? 16838
        : 11906;
  const pageHeight =
    layoutProfile.pageOrientation === "square"
      ? 11906
      : layoutOrientation === PageOrientation.LANDSCAPE
        ? 11906
        : 16838;
  const palette = (templateProfile?.palette || []).filter((color) =>
    /^#[0-9a-f]{6}$/i.test(color || ""),
  );
  const rgb = (color) =>
    color
      .slice(1)
      .match(/.{2}/g)
      .map((part) => parseInt(part, 16));
  const lum = (color) => {
    const [red, green, blue] = rgb(color).map((value) => value / 255);
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const pickPalette = (predicate, fallback) =>
    palette.find(predicate) || fallback;
  const coverDark = pickPalette((color) => lum(color) < 0.32, primary);
  const coverBlue = pickPalette((color) => {
    const [red, green, blue] = rgb(color);
    return blue > red * 1.2 && blue > green * 0.9 && lum(color) > 0.12;
  }, accent);
  const coverPink = pickPalette((color) => {
    const [red, green, blue] = rgb(color);
    return red > 170 && blue > 150 && green > 90 && lum(color) > 0.3;
  }, secondary);
  const coverPaper = pickPalette(
    (color) => lum(color) > 0.88,
    "F8F8F8",
  ).replace("#", "");
  const rtlCover = /[\u0600-\u08FF]/.test(
    `${project.docTitle || ""} ${project.content || ""}`,
  );
  const coverParagraph = (text, options = {}) =>
    new Paragraph({
      alignment:
        options.alignment ||
        (rtlCover ? AlignmentType.RIGHT : AlignmentType.LEFT),
      bidirectional: rtlCover,
      spacing: { before: options.before || 0, after: options.after ?? 100 },
      children: [
        new TextRun({
          text: String(text || ""),
          rightToLeft: rtlCover,
          font: docFont,
          size: options.size || 20,
          bold: Boolean(options.bold),
          color: options.color || "FFFFFF",
        }),
      ],
    });
  const templateArtwork = brand.templateArtwork || {};
  const artworkImageParagraph = (artwork, pageBreakBefore = false) => {
    const dataUrl = artwork?.composedDataUrl || artwork?.dataUrl || "";
    const encoded = dataUrl.match(
      /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/,
    )?.[1];
    if (!encoded) return null;
    const bytes = Uint8Array.from(atob(encoded), (character) =>
      character.charCodeAt(0),
    );
    return new Paragraph({
      alignment: AlignmentType.CENTER,
      pageBreakBefore,
      spacing: { before: 0, after: 0 },
      children: [
        new ImageRun({
          data: bytes,
          transformation: {
            width: Math.round(pageWidth / 15),
            height: Math.round(pageHeight / 15),
          },
          floating: {
            allowOverlap: true,
            behindDocument: true,
            horizontalPosition: {
              relative: HorizontalPositionRelativeFrom.PAGE,
              align: HorizontalPositionAlign.LEFT,
            },
            verticalPosition: {
              relative: VerticalPositionRelativeFrom.PAGE,
              align: VerticalPositionAlign.TOP,
            },
            wrap: { type: TextWrappingType.NONE },
          },
          altText: {
            title: "Artwork from the selected reference template",
            description: "Background design of a selected reference page",
          },
        }),
      ],
    });
  };
  const makeLogoRun = async (
    maxWidth = 130,
    maxHeight = 55,
    source = logo,
    imageTitle = "لوگوی برند",
  ) => {
    const match = String(source || "").match(
      /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/,
    );
    if (!match) return null;
    const imageType = match[1] === "jpeg" ? "jpg" : "png";
    const bytes = Uint8Array.from(atob(match[2]), (character) =>
      character.charCodeAt(0),
    );
    const dimensions = await new Promise((resolve) => {
      if (typeof globalThis.Image !== "function") {
        resolve({ width: maxWidth, height: maxHeight });
        return;
      }
      const image = new globalThis.Image();
      image.onload = () => {
        const scale = Math.min(
          maxWidth / image.naturalWidth,
          maxHeight / image.naturalHeight,
          1,
        );
        resolve({
          width: Math.max(1, Math.round(image.naturalWidth * scale)),
          height: Math.max(1, Math.round(image.naturalHeight * scale)),
        });
      };
      image.onerror = () => resolve({ width: maxWidth, height: maxHeight });
      image.src = source;
    });
    return new ImageRun({
      data: bytes,
      transformation: dimensions,
      type: imageType,
      altText: { title: imageTitle, description: logoName || "لوگو" },
    });
  };
  const coverCell = (fill, width, paragraphs, options = {}) =>
    new TableCell({
      width: { size: width, type: WidthType.DXA },
      columnSpan: options.columnSpan,
      verticalAlign: VerticalAlign.CENTER,
      margins: { top: 260, bottom: 260, left: 280, right: 280 },
      shading: { fill: fill.replace("#", "") },
      borders: NO_TABLE_BORDERS,
      children: paragraphs,
    });
  if (hasDesignerCover) {
    const referenceCover = artworkImageParagraph(templateArtwork.cover);
    if (referenceCover) {
      children.push(referenceCover);
      children.push(
        new Paragraph({
          pageBreakBefore: true,
          spacing: { before: 0, after: 0 },
          children: [new TextRun({ text: "" })],
        }),
      );
      contentPageStarted = true;
    } else {
      const title = project.docTitle || project.title || "Project Proposal";
      const coverLogoRun = logo ? await makeLogoRun() : null;
      const coverClientLogoRun = brand.clientLogoDataUrl
        ? await makeLogoRun(250, 110, brand.clientLogoDataUrl, "لوگوی مشتری")
        : null;
      const coverIdentity = new Paragraph({
        alignment: rtlCover ? AlignmentType.RIGHT : AlignmentType.LEFT,
        bidirectional: rtlCover,
        spacing: { after: 700 },
        children: [
          ...(coverLogoRun ? [coverLogoRun, new TextRun({ text: "  " })] : []),
          ...(brand.name
            ? [
                new TextRun({
                  text: brand.name,
                  rightToLeft: rtlCover,
                  font: docFont,
                  size: 22,
                  bold: true,
                  color: "FFFFFF",
                }),
              ]
            : []),
        ],
      });
      const projectType = String(brand.documentType || "").trim();
      const projectSubtitle = String(
        project.subtitle || brand.tagline || "",
      ).trim();
      const coverHeroHeight =
        layoutOrientation === PageOrientation.LANDSCAPE ? 5600 : 8000;
      const coverFields = [
        {
          label: rtlCover ? "مشتری" : "PREPARED FOR",
          value: brand.preparedFor,
        },
        {
          label: rtlCover ? "تهیه‌کننده" : "PREPARED BY",
          value: brand.preparedBy,
        },
        { label: rtlCover ? "تاریخ" : "DATE", value: brand.projectDate },
        {
          label: rtlCover ? "شناسهٔ پروژه" : "PROJECT ID",
          value: brand.projectCode,
        },
      ].filter((field) => String(field.value || "").trim());
      const coverRows = [
        new TableRow({
          height: { value: coverHeroHeight, rule: HeightRule.ATLEAST },
          children: [
            coverCell(coverDark, 6800, [
              coverIdentity,
              ...(projectType
                ? [
                    coverParagraph(projectType.toUpperCase(), {
                      size: 13,
                      bold: true,
                      color: coverPink.replace("#", ""),
                      after: 520,
                    }),
                  ]
                : []),
              coverParagraph(title, {
                size: 48,
                bold: true,
                color: "FFFFFF",
                after: projectSubtitle ? 320 : 0,
              }),
              ...(projectSubtitle
                ? [
                    coverParagraph(projectSubtitle, {
                      size: 20,
                      color: coverPaper,
                      after: 0,
                    }),
                  ]
                : []),
            ]),
            coverCell(coverBlue, 2800, [
              ...(coverClientLogoRun
                ? [
                    new Paragraph({
                      alignment: AlignmentType.CENTER,
                      bidirectional: rtlCover,
                      children: [coverClientLogoRun],
                    }),
                  ]
                : []),
              coverParagraph(
                brand.clientName ||
                  (brand.name || title).trim().slice(0, 1).toUpperCase(),
                {
                  size: brand.clientName ? 30 : 112,
                  bold: true,
                  color: "FFFFFF",
                  after: 0,
                  alignment: AlignmentType.CENTER,
                },
              ),
              coverParagraph("●", {
                size: 26,
                bold: true,
                color: coverPink.replace("#", ""),
                after: 0,
                alignment: AlignmentType.CENTER,
              }),
            ]),
          ],
        }),
        ...(coverFields.length
          ? [
              new TableRow({
                height: { value: 1900, rule: HeightRule.ATLEAST },
                children: [
                  coverCell(coverBlue, 6800, [
                    coverParagraph(
                      `${coverFields[0].label}  /  ${coverFields[0].value}`,
                      {
                        size: 18,
                        bold: true,
                        color: "FFFFFF",
                        after: 0,
                      },
                    ),
                  ]),
                  coverCell(
                    coverPink,
                    2800,
                    coverFields.length > 1
                      ? coverFields.slice(1).map((field) =>
                          coverParagraph(`${field.label}  /  ${field.value}`, {
                            size: 12,
                            bold: true,
                            color: coverDark.replace("#", ""),
                            after: 100,
                          }),
                        )
                      : [coverParagraph("", { size: 1, after: 0 })],
                  ),
                ],
              }),
            ]
          : []),
        new TableRow({
          height: { value: 520, rule: HeightRule.ATLEAST },
          children: [
            coverCell(coverBlue, 6800, [
              coverParagraph("", { size: 1, after: 0 }),
            ]),
            coverCell(coverPink, 2800, [
              coverParagraph("", { size: 1, after: 0 }),
            ]),
          ],
        }),
      ];
      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          columnWidths: [6800, 2800],
          layout: TableLayoutType.FIXED,
          visuallyRightToLeft: rtlCover,
          borders: NO_TABLE_BORDERS,
          rows: coverRows,
        }),
      );
      children.push(new Paragraph({ text: "", spacing: { after: 360 } }));
    }
  }
  if (logo && !templateArtwork.cover && !hasDesignerCover) {
    const imageRun = await makeLogoRun(130, 55);
    if (imageRun)
      children.push(
        new Paragraph({
          alignment: AlignmentType.RIGHT,
          bidirectional: true,
          spacing: { after: 180 },
          children: [imageRun],
        }),
      );
  }
  if (brand.name || brand.tagline || brand.clientName) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.RIGHT,
        bidirectional: true,
        pageBreakBefore: hasDesignerCover && !contentPageStarted,
        spacing: { after: 180 },
        children: [
          ...(brand.name
            ? [
                new TextRun({
                  text: brand.name,
                  bold: true,
                  rightToLeft: true,
                  font: docFont,
                  size: 24,
                  color: primary,
                }),
              ]
            : []),
          ...(brand.name && brand.tagline
            ? [
                new TextRun({
                  text: "  ·  ",
                  rightToLeft: true,
                  font: docFont,
                  size: 18,
                  color: accent,
                }),
              ]
            : []),
          ...(brand.tagline
            ? [
                new TextRun({
                  text: brand.tagline,
                  rightToLeft: true,
                  font: docFont,
                  size: 18,
                  color: secondary,
                }),
              ]
            : []),
          ...(brand.clientName
            ? [
                new TextRun({
                  text: "  ×  ",
                  rightToLeft: true,
                  font: docFont,
                  size: 22,
                  bold: true,
                  color: accent,
                }),
                new TextRun({
                  text: brand.clientName,
                  rightToLeft: true,
                  font: docFont,
                  size: 22,
                  bold: true,
                  color: primary,
                }),
              ]
            : []),
        ],
      }),
    );
  }
  if (hasDesignerCover && (brand.name || brand.tagline || brand.clientName))
    contentPageStarted = true;
  children.push(
    new Paragraph({
      alignment: AlignmentType.RIGHT,
      bidirectional: true,
      pageBreakBefore: hasDesignerCover && !contentPageStarted,
      spacing: { after: 140 },
      children: [
        new TextRun({
          text: project.docTitle,
          bold: true,
          rightToLeft: true,
          font: docFont,
          size: 36,
          color: primary,
        }),
      ],
    }),
  );
  children.push(
    new Paragraph({
      alignment: AlignmentType.RIGHT,
      bidirectional: true,
      spacing: { after: 360 },
      children: [
        new TextRun({
          text: project.subtitle || "",
          rightToLeft: true,
          font: docFont,
          size: 22,
          color: secondary,
        }),
      ],
    }),
  );
  const lines = project.content.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim().startsWith("|")) {
      const tableLines = [];
      while (i < lines.length && lines[i].trim().startsWith("|"))
        tableLines.push(lines[i++]);
      i--;
      const rows = tableLines
        .map((row) =>
          row
            .split("|")
            .slice(1, -1)
            .map((cell) => cell.trim()),
        )
        .filter((cells) => cells.some((cell) => !/^:?-{2,}:?$/.test(cell)));
      if (rows.length) {
        const colCount = Math.max(...rows.map((row) => row.length));
        children.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            visuallyRightToLeft: true,
            borders: {
              top: { style: BorderStyle.SINGLE, size: 2, color: "E7E5F0" },
              bottom: { style: BorderStyle.SINGLE, size: 2, color: "E7E5F0" },
              insideHorizontal: {
                style: BorderStyle.SINGLE,
                size: 1,
                color: "ECEBF3",
              },
              insideVertical: {
                style: BorderStyle.SINGLE,
                size: 1,
                color: "ECEBF3",
              },
              left: { style: BorderStyle.SINGLE, size: 2, color: "E7E5F0" },
              right: { style: BorderStyle.SINGLE, size: 2, color: "E7E5F0" },
            },
            rows: rows.map(
              (cells, rowIndex) =>
                new TableRow({
                  children: Array.from(
                    { length: colCount },
                    (_, cellIndex) =>
                      new TableCell({
                        verticalAlign: VerticalAlign.CENTER,
                        margins: { top: 70, bottom: 70, left: 80, right: 80 },
                        shading: { fill: rowIndex === 0 ? surface : "FFFFFF" },
                        children: [
                          new Paragraph({
                            alignment: AlignmentType.RIGHT,
                            bidirectional: true,
                            children: markdownTextRuns(cells[cellIndex] || "", {
                              font: docFont,
                              size: 18,
                              bold: rowIndex === 0,
                              color: rowIndex === 0 ? primary : ink,
                            }),
                          }),
                        ],
                      }),
                  ),
                }),
            ),
          }),
        );
        children.push(new Paragraph({ text: "", spacing: { after: 100 } }));
      }
      continue;
    }
    if (!line.trim()) {
      children.push(
        new Paragraph({
          text: "",
          bidirectional: true,
          spacing: { after: 100 },
        }),
      );
      continue;
    }
    const isHeading = /^(#{1,3})\s/.test(line);
    const level = line.match(/^#+/)?.[0].length || 0;
    const quote = line.match(/^\s*>\s?(.*)$/);
    const ordered = line.match(/^\s*(\d+)[.)]\s+(.+)$/);
    const unordered = line.match(/^\s*[-*+]\s+(.+)$/);
    const text = quote
      ? quote[1]
      : ordered
        ? `${ordered[1]}. ${ordered[2]}`
        : unordered
          ? `•  ${unordered[1]}`
          : line.replace(/^#{1,3}\s/, "");
    const isList = Boolean(ordered || unordered);
    children.push(
      new Paragraph({
        alignment:
          isHeading && layoutProfile.titleAlignment === "center"
            ? AlignmentType.CENTER
            : AlignmentType.RIGHT,
        bidirectional: true,
        heading: isHeading
          ? [
              HeadingLevel.HEADING_1,
              HeadingLevel.HEADING_2,
              HeadingLevel.HEADING_3,
            ][Math.min(level - 1, 2)]
          : undefined,
        indent:
          isList || quote ? { right: quote ? 360 : 300, left: 80 } : undefined,
        border: quote
          ? {
              right: {
                style: BorderStyle.SINGLE,
                size: 10,
                color: accent,
                space: 6,
              },
            }
          : undefined,
        spacing: {
          before: Math.round(
            (isHeading ? 220 : quote ? 100 : 30) * densityScale,
          ),
          after: Math.round((isHeading ? 120 : 100) * densityScale),
        },
        children: markdownTextRuns(text, {
          font: docFont,
          size: isHeading ? (level === 1 ? 28 : 24) : quote ? 22 : 22,
          bold: isHeading,
          italics: Boolean(quote),
          color: isHeading ? primary : ink,
        }),
      }),
    );
  }
  if (layoutProfile.includeClosingPage !== false && templateArtwork.closing) {
    const closingArtwork = artworkImageParagraph(templateArtwork.closing, true);
    if (closingArtwork) children.push(closingArtwork);
  }
  return new Document({
    creator: "نقش‌نگار",
    title: project.docTitle,
    description: "سند فارسی قابل ویرایش ساخته‌شده با نقش‌نگار",
    styles: {
      default: {
        document: {
          run: { font: docFont, size: 22, rightToLeft: true },
          paragraph: { bidirectional: true },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            size: {
              orientation: layoutOrientation,
              width: pageWidth,
              height: pageHeight,
            },
            margin: {
              top: Math.round(1080 * whitespaceScale),
              right: Math.round(1134 * whitespaceScale),
              bottom: Math.round(1080 * whitespaceScale),
              left: Math.round(1134 * whitespaceScale),
            },
          },
        },
        children,
      },
    ],
  });
}
