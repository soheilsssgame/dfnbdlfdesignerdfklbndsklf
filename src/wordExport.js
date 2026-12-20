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
} from "docx";

/** Build a native OOXML Word document from the lightweight markdown-like content model. */
export async function createWordDocument(
  project,
  logo = "",
  logoName = "",
  brand = {},
) {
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
  const requestedFont = ["Vazirmatn", "Tahoma", "Arial"].includes(brand.font)
    ? brand.font
    : "Vazirmatn";
  const docFont =
    requestedFont === "Vazirmatn" ? "Vazirmatn Variable" : requestedFont;
  const children = [];
  if (logo) {
    const [meta, b64] = logo.split(",");
    const mime = meta.match(/data:(.*?);/)?.[1] || "image/png";
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const imageType = mime.includes("jpeg")
      ? "jpg"
      : mime.includes("svg")
        ? "svg"
        : mime.includes("gif")
          ? "gif"
          : mime.includes("bmp")
            ? "bmp"
            : "png";
    const imageSize = await new Promise((resolve) => {
      const image = new globalThis.Image();
      image.onload = () => {
        const scale = Math.min(
          130 / image.naturalWidth,
          55 / image.naturalHeight,
          1,
        );
        resolve({
          width: Math.max(1, Math.round(image.naturalWidth * scale)),
          height: Math.max(1, Math.round(image.naturalHeight * scale)),
        });
      };
      image.onerror = () => resolve({ width: 100, height: 42 });
      image.src = logo;
    });
    children.push(
      new Paragraph({
        alignment: AlignmentType.RIGHT,
        bidirectional: true,
        spacing: { after: 180 },
        children: [
          new ImageRun({
            data: bytes,
            transformation: imageSize,
            type: imageType,
            altText: { title: "لوگوی برند", description: logoName || "لوگو" },
          }),
        ],
      }),
    );
  }
  if (brand.name || brand.tagline) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.RIGHT,
        bidirectional: true,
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
        ],
      }),
    );
  }
  children.push(
    new Paragraph({
      alignment: AlignmentType.RIGHT,
      bidirectional: true,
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
                            children: [
                              new TextRun({
                                text: (cells[cellIndex] || "").replace(
                                  /\*\*/g,
                                  "",
                                ),
                                rightToLeft: true,
                                font: docFont,
                                size: 18,
                                bold: rowIndex === 0,
                                color: rowIndex === 0 ? primary : ink,
                              }),
                            ],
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
    const text = line
      .replace(/^#{1,3}\s/, "")
      .replace(/\*\*/g, "")
      .replace(/^-\s/, "•  ");
    children.push(
      new Paragraph({
        alignment: AlignmentType.RIGHT,
        bidirectional: true,
        heading: isHeading
          ? [
              HeadingLevel.HEADING_1,
              HeadingLevel.HEADING_2,
              HeadingLevel.HEADING_3,
            ][Math.min(level - 1, 2)]
          : undefined,
        spacing: { before: isHeading ? 220 : 30, after: isHeading ? 120 : 100 },
        children: [
          new TextRun({
            text,
            rightToLeft: true,
            font: docFont,
            size: isHeading ? (level === 1 ? 28 : 24) : 22,
            bold: isHeading || /^\*\*/.test(line),
            color: isHeading ? primary : ink,
          }),
        ],
      }),
    );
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
            margin: { top: 1080, right: 1134, bottom: 1080, left: 1134 },
          },
        },
        children,
      },
    ],
  });
}
