import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import mammoth from "mammoth";
import { Packer } from "docx";
import { buildBrandedHtml } from "../src/documentExport.js";
import { createWordDocument } from "../src/wordExport.js";
import { extractAsset } from "../server/file-extract.mjs";
import { closeLocalOcrWorkers } from "../server/local-ocr.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const referencePath = resolve(
  process.argv[2] || "artifacts/reference-test/reference.pdf",
);
const contentPath = resolve(
  process.argv[3] || "artifacts/reference-test/content.docx",
);
const outputDirectory = resolve(
  process.argv[4] || "artifacts/reference-test/output",
);
const [referenceBytes, contentBytes] = await Promise.all([
  readFile(referencePath),
  readFile(contentPath),
]);
assert.equal(referenceBytes.subarray(0, 4).toString(), "%PDF");
assert.equal(contentBytes.subarray(0, 2).toString(), "PK");

let reference;
let contentExtraction;
try {
  [reference, contentExtraction] = await Promise.all([
    extractAsset(referenceBytes, {
      original_name: referencePath.split(/[\\/]/).at(-1),
      media_type: "application/pdf",
      role: "template",
    }),
    extractAsset(contentBytes, {
      original_name: contentPath.split(/[\\/]/).at(-1),
      media_type:
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      role: "content",
    }),
  ]);
} finally {
  await closeLocalOcrWorkers();
}
assert.equal(reference.status, "template-ready");
assert.equal(contentExtraction.status, "text-ready");
const styleMatch = reference.text.match(
  /\[rolenegar-template-style:(\{.*\})\]/,
);
assert.ok(styleMatch, "The reference PDF must yield a visual style profile");
const profile = JSON.parse(styleMatch[1]);
const layoutMatch = reference.text.match(
  /\[rolenegar-template-layout:([A-Za-z0-9+/=]+)\]/,
);
assert.ok(layoutMatch, "The reference PDF must yield page geometry");
const layout = JSON.parse(
  Buffer.from(layoutMatch[1], "base64").toString("utf8"),
);

const converted = await mammoth.convertToMarkdown({ buffer: contentBytes });
const sourceLines = converted.value
  .replace(/\\([\\`*_{}\[\]()#+.!|>~-])/g, "$1")
  .split(/\r?\n/)
  .map((line) => line.trim())
  .filter(Boolean);
const title = sourceLines.shift() || "پیشنهاد همکاری";
const subtitle = sourceLines.shift() || "";
const content = sourceLines
  .map((line) => {
    const boldParagraph = line.match(/^__(.+)__$/);
    return boldParagraph ? `## ${boldParagraph[1]}` : line;
  })
  .join("\n\n");
assert.ok(content.length > 5000, "Real source content should be retained");
assert.match(content, /پارس‌آریان/);

const pageOrientation =
  profile.pageRatio === "square"
    ? "square"
    : profile.pageRatio === "portrait"
      ? "portrait"
      : "landscape";
const brand = {
  name: "آرون",
  tagline: "همراه تخصصی روابط عمومی و ساخت اعتبار برند",
  clientName: "شرکت سرمایه‌گذاری پارس‌آریان",
  font: "Vazirmatn",
  colors: [
    { id: "primary", value: profile.primary },
    { id: "secondary", value: profile.palette[3] || "#F07078" },
    { id: "accent", value: profile.palette[2] || "#FFD008" },
    { id: "surface", value: "#FFFFFF" },
    { id: "ink", value: profile.primary },
  ],
  templateProfile: {
    composition: "single-column",
    pageOrientation,
    density: "balanced",
    coverStyle: "full-bleed",
    headerStyle: "rule",
    titleAlignment: "start",
    sectionTreatment: "numbered",
    decorativeMotif: "geometric",
    sidebarSide: "right",
    sidebarRatio: 0.36,
    whitespaceScale: 1,
  },
};
const project = {
  docTitle: title,
  title,
  subtitle,
  content,
  references: [
    {
      role: "template",
      originalName: referencePath.split(/[\\/]/).at(-1),
      type: "application/pdf",
      extractedText: reference.text,
    },
  ],
};
const fontRoot = resolve(
  root,
  "node_modules/@fontsource-variable/vazirmatn/files",
);
const fontData = await Promise.all(
  [
    "vazirmatn-arabic-wght-normal.woff2",
    "vazirmatn-latin-wght-normal.woff2",
    "vazirmatn-latin-ext-wght-normal.woff2",
  ].map(
    async (name) =>
      `data:font/woff2;base64,${(
        await readFile(resolve(fontRoot, name))
      ).toString("base64")}`,
  ),
);
const html = buildBrandedHtml(project, brand, "", {
  arabic: fontData[0],
  latin: fontData[1],
  latinExt: fontData[2],
});
const word = await createWordDocument(project, "", "", brand, profile);
const docx = await Packer.toBuffer(word);
assert.ok(html.includes("210mm 210mm"), "HTML should retain square page size");
assert.ok(html.includes("پارس‌آریان"), "HTML should contain the real proposal");
assert.ok(docx.subarray(0, 2).toString() === "PK");
await mkdir(outputDirectory, { recursive: true });
const htmlPath = resolve(outputDirectory, "pasargad-parsarian-proposal.html");
const docxPath = resolve(outputDirectory, "pasargad-parsarian-proposal.docx");
await Promise.all([
  writeFile(htmlPath, html),
  writeFile(docxPath, docx),
  writeFile(
    resolve(outputDirectory, "source-content.md"),
    `# ${title}\n\n${subtitle}\n\n${content}\n`,
  ),
]);
console.log(
  JSON.stringify(
    {
      reference: referencePath,
      content: contentPath,
      templateStatus: reference.status,
      contentStatus: contentExtraction.status,
      templateProfile: {
        palette: profile.palette,
        pageRatio: profile.pageRatio,
        layoutType: profile.layoutType,
        referencePages: layout.pages.length,
      },
      contentCharacters: content.length,
      sectionHeadings: (content.match(/^#{1,3} /gm) || []).length,
      designedPages: (html.match(/class="designer-page/g) || []).length,
      htmlBytes: Buffer.byteLength(html),
      docxBytes: docx.length,
      outputs: [htmlPath, docxPath],
      mammothMessages: converted.messages.length,
    },
    null,
    2,
  ),
);
