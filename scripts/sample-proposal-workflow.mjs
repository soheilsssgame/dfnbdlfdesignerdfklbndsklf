import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { PDFDocument } from "pdf-lib";
import { Packer } from "docx";
import { composeTemplateCover } from "../src/templateCover.js";
import { buildBrandedHtml } from "../src/documentExport.js";
import { createWordDocument } from "../src/wordExport.js";
import { closeLocalOcrWorkers } from "../server/local-ocr.mjs";
import { extractAsset } from "../server/file-extract.mjs";
import { renderPdfTemplatePage } from "../server/pdf-style.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sourcePath = process.argv[2];
if (!sourcePath) {
  throw new Error(
    "Pass a PDF template or a PNG/JPEG preview image: node scripts/sample-proposal-workflow.mjs <template-file>",
  );
}

const source = await readFile(resolve(sourcePath));
let pdfBytes = source;
let mediaType = "application/pdf";
if (!sourcePath.toLowerCase().endsWith(".pdf")) {
  const imageType = sourcePath.toLowerCase().endsWith(".png")
    ? "png"
    : sourcePath.toLowerCase().match(/\.jpe?g$/)
      ? "jpg"
      : null;
  assert.ok(imageType, "Input must be a PDF, PNG, or JPEG file");
  const document = await PDFDocument.create();
  const image =
    imageType === "png"
      ? await document.embedPng(source)
      : await document.embedJpg(source);
  const page = document.addPage([image.width, image.height]);
  page.drawImage(image, {
    x: 0,
    y: 0,
    width: image.width,
    height: image.height,
  });
  pdfBytes = Buffer.from(await document.save());
  mediaType = "application/pdf";
}

let extracted;
try {
  extracted = await extractAsset(pdfBytes, {
    original_name: sourcePath.split(/[\\/]/).at(-1),
    media_type: mediaType,
    role: "template",
  });
} finally {
  await closeLocalOcrWorkers();
}
assert.equal(extracted.status, "template-ready");
const profileMatch = extracted.text.match(
  /\[rolenegar-template-style:(\{[^\]]+\})\]/,
);
assert.ok(profileMatch, "Template colors/layout were not measured");
const profile = {
  ...JSON.parse(profileMatch[1]),
  templateText: extracted.text,
};
const layoutMatch = extracted.text.match(
  /\[rolenegar-template-layout:([A-Za-z0-9+/=]+)\]/,
);
const layout = layoutMatch
  ? JSON.parse(Buffer.from(layoutMatch[1], "base64").toString("utf8"))
  : null;

const content = `# خلاصهٔ اجرایی
این پیشنهاد، نمونه‌ای آزمایشی برای معرفی «سفارش‌یار» است؛ سامانه‌ای فرضی برای ثبت و پیگیری سفارش‌های فروشگاه. این سند فقط ساختار پیشنهادی و محدودهٔ اولیه را نشان می‌دهد و قیمت یا تعهد اجرایی واقعی ندارد.

# مسئله و فرصت
سفارش‌های پراکنده و پیگیری دستی می‌توانند مشاهدهٔ وضعیت هر درخواست را دشوار کنند. پیش از اجرا، فرایند واقعی [نام مشتری] و ابزارهای موجود باید بررسی شوند.

# راهکار پیشنهادی
سفارش‌یار به‌عنوان نقطه‌ای واحد برای ثبت درخواست، مشاهدهٔ وضعیت و نگهداری یادداشت‌های مرتبط تعریف می‌شود. دامنهٔ نهایی پس از جلسهٔ نیازسنجی و تأیید ذی‌نفعان تثبیت خواهد شد.

# قابلیت‌های کلیدی
- ثبت و دسته‌بندی سفارش‌ها با فیلدهای مورد توافق
- نمایش مرحلهٔ رسیدگی و تاریخچهٔ تغییرات
- جست‌وجو و فیلتر بر اساس وضعیت یا مسئول
- گزارش پایه برای مرور حجم و وضعیت درخواست‌ها
- رابط واکنش‌گرا برای استفادهٔ رومیزی و همراه

# مخاطبان و ارزش مورد انتظار
کاربران هدف در این نمونه، تیم فروش و مسئولان رسیدگی به سفارش هستند. ارزش مورد انتظار شامل دید بهتر نسبت به وضعیت کار و کاهش پیگیری‌های تکراری است؛ سنجش آن باید با شاخص‌های مورد توافق مشتری انجام شود.

# محدوده و تحویل‌دادنی‌ها
| مرحله | خروجی پیشنهادی | تأیید لازم |
|---|---|---|
| کشف نیاز | نقشهٔ فرایند و اولویت‌ها | نمایندهٔ مشتری |
| طراحی | نمونهٔ تعاملی و بازبینی تجربه | ذی‌نفعان محصول |
| پیاده‌سازی | نسخهٔ آزمایشی بر اساس دامنهٔ مصوب | مالک محصول |
| ارزیابی | گزارش بازخورد و فهرست اصلاحات | تیم کاربران |

# برنامهٔ آغاز
۱. معرفی نماینده‌ها و تعیین هدف‌های قابل سنجش
۲. برگزاری جلسهٔ نیازسنجی و بررسی داده‌های نمونه
۳. تصویب دامنه، زمان‌بندی و معیار پذیرش
۴. آغاز طراحی و ارائهٔ نسخهٔ بازبینی

# برآورد و شرایط
بودجه، زمان‌بندی، زیرساخت، اتصال به سامانه‌های موجود و پشتیبانی در این نمونه عمداً به‌صورت [نیازمند برآورد] باقی مانده‌اند. هرگونه تعهد اجرایی پس از تأیید محدوده و برآورد رسمی ثبت می‌شود.

# گام بعدی
برای تهیهٔ نسخهٔ اجرایی، نام سازمان، فرایند فعلی، نقش‌های کاربری، نیازهای اتصال و معیارهای موفقیت را تکمیل و در جلسهٔ آغاز تأیید کنید.`;

const project = {
  docTitle: "پروپوزال معرفی محصول | سفارش‌یار",
  title: "پروپوزال معرفی محصول",
  subtitle: "نمونهٔ آزمایشی · دامنه و قیمت نیازمند تأیید",
  content,
  references: [
    {
      role: "template",
      originalName: sourcePath.split(/[\\/]/).at(-1),
      extractedText: extracted.text,
    },
  ],
};
const brand = {
  name: "پروپوزال نمونه",
  tagline: "پیشنهاد اولیه برای بررسی",
  font: "Vazirmatn",
  colors: [
    { id: "primary", value: profile.primary },
    { id: "accent", value: profile.accent },
    { id: "surface", value: profile.background },
  ],
};
const preview = layout?.pages?.[0]?.blocks?.length
  ? await renderPdfTemplatePage(pdfBytes, 1)
  : null;
assert.ok(
  layout?.pages?.[0]?.blocks?.length,
  "Template OCR layout blocks were not extracted",
);
const templateCover = preview
  ? await composeTemplateCover({
      imageDataUrl: `data:image/png;base64,${preview.buffer.toString("base64")}`,
      layout,
      title: project.docTitle,
      subtitle: brand.tagline,
      summary: content
        .split(/\r?\n/)
        .map((line) => line.trim())
        .find((line) => line && !/^(?:#{1,6}\s|[-*]\s|\|)/.test(line))
        ?.slice(0, 220),
      brand: {
        primary: profile.primary,
        accent: profile.accent,
        surface: profile.background,
      },
      createCanvas,
      loadImage,
    })
  : "";
assert.ok(templateCover, "A reference-based cover was not composed");
const word = await createWordDocument(
  project,
  "",
  "",
  brand,
  profile,
  templateCover,
);
const docx = await Packer.toBuffer(word);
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
      `data:font/woff2;base64,${(await readFile(resolve(fontRoot, name))).toString("base64")}`,
  ),
);
const html = buildBrandedHtml(
  project,
  brand,
  "",
  {
    arabic: fontData[0],
    latin: fontData[1],
    latinExt: fontData[2],
  },
  templateCover,
);
const outputDirectory = resolve(root, "samples/output");
await mkdir(outputDirectory, { recursive: true });
await writeFile(resolve(outputDirectory, "canva-proposal-demo.docx"), docx);
await writeFile(resolve(outputDirectory, "canva-proposal-demo.html"), html);
await writeFile(
  resolve(outputDirectory, "canva-proposal-demo-cover.png"),
  Buffer.from(templateCover.split(",")[1], "base64"),
);
assert.ok(html.includes(profile.primary) && html.includes(profile.accent));

console.log(
  JSON.stringify({
    source: sourcePath,
    extractedStatus: extracted.status,
    measuredProfile: {
      background: profile.background,
      primary: profile.primary,
      accent: profile.accent,
      layoutType: profile.layoutType,
      sidebarSide: profile.sidebarSide,
      sidebarRatio: profile.sidebarRatio,
    },
    extractedTextCharacters: extracted.text.length,
    templateLayoutBlocks: layout.pages[0].blocks.length,
    docxBytes: docx.length,
    htmlBytes: Buffer.byteLength(html),
    templateCoverCreated: Boolean(templateCover),
    outputs: [
      "samples/output/canva-proposal-demo-cover.png",
      "samples/output/canva-proposal-demo.docx",
      "samples/output/canva-proposal-demo.html",
    ],
  }),
);
