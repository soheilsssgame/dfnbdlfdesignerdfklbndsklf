import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Packer } from "docx";
import { createWordDocument } from "../src/wordExport.js";
import { closeLocalOcrWorkers } from "../server/local-ocr.mjs";
import { extractAsset } from "../server/file-extract.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const templatePath = resolve(
  root,
  "samples/internet-template/Resume_Template.pdf",
);
const sourcePath = resolve(root, "samples/sample-copy-fa.txt");
const outputPath = resolve(root, "samples/output/نمونه-رزومه.docx");
let template;
try {
  template = await extractAsset(await readFile(templatePath), {
    original_name: "Resume_Template.pdf",
    media_type: "application/pdf",
    role: "template",
  });
} finally {
  await closeLocalOcrWorkers();
}
assert.equal(template.status, "template-ready");
assert.match(template.text, /خلاصه اجرایی/);
assert.match(template.text, /سوابق شغلی/);
assert.match(template.text, /مهارتهای تخصصی/);
const profileMatch = template.text.match(
  /\[rolenegar-template-style:(\{[^\]]+\})\]/,
);
assert.ok(profileMatch, "PDF design palette/layout profile was not extracted");
const templateProfile = {
  ...JSON.parse(profileMatch[1]),
  templateText: template.text,
};

const sampleText = await readFile(sourcePath, "utf8");
const document = await createWordDocument(
  {
    docTitle: "رزومهٔ آزمون فارسی",
    subtitle: "نمونه ساختگی — خروجی آزمایشی نقش‌نگار",
    content: sampleText,
  },
  "",
  "",
  {},
  templateProfile,
);
const docx = await Packer.toBuffer(document);
assert.ok(docx.length > 2_000);
await mkdir(dirname(outputPath), { recursive: true });
await writeFile(outputPath, docx);
console.log(
  JSON.stringify({
    importedTemplate: "samples/internet-template/Resume_Template.pdf",
    extractedCharacters: template.text.length,
    generatedDocument: "samples/output/نمونه-رزومه.docx",
    generatedBytes: docx.length,
    visualProfile: {
      background: templateProfile.background,
      primary: templateProfile.primary,
      accent: templateProfile.accent,
      sidebarSide: templateProfile.sidebarSide,
      sidebarRatio: templateProfile.sidebarRatio,
    },
    notice:
      "Styled two-column DOCX rendered by the same app exporter used in the UI; sample text is not AI-generated and the output is not pixel-identical to the PDF.",
  }),
);
