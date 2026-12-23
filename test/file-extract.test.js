import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, test } from "node:test";
import { createCanvas } from "@napi-rs/canvas";
import { PDFDocument, rgb } from "pdf-lib";
import mammoth from "mammoth";
import JSZip from "jszip";
import { Document, ImageRun, Packer, Paragraph } from "docx";
import { createWordDocument } from "../src/wordExport.js";
import { closeLocalOcrWorkers } from "../server/local-ocr.mjs";
import {
  extractAsset,
  extractDocxImages,
  extractOfficeImages,
} from "../server/file-extract.mjs";
import { exportSpreadsheetXlsx } from "../src/spreadsheetExport.js";

after(async () => closeLocalOcrWorkers());

function makePrintedImage() {
  const canvas = createCanvas(1200, 420);
  const context = canvas.getContext("2d");
  context.fillStyle = "white";
  context.fillRect(0, 0, 1200, 420);
  context.fillStyle = "black";
  context.font = "bold 100px Arial";
  context.fillText("CANVA SAMPLE", 50, 160);
  context.font = "bold 75px Arial";
  context.fillText("PROFILE CONTACT", 50, 300);
  return canvas.toBuffer("image/png");
}

async function makeScannedPdf(imageBytes) {
  const document = await PDFDocument.create();
  const page = document.addPage([612, 792]);
  const image = await document.embedPng(imageBytes);
  page.drawImage(image, { x: 20, y: 300, width: 572, height: 200 });
  return Buffer.from(await document.save());
}

async function makeMixedPdf(imageBytes) {
  const document = await PDFDocument.create();
  const scannedPage = document.addPage([612, 792]);
  const image = await document.embedPng(imageBytes);
  scannedPage.drawImage(image, { x: 20, y: 300, width: 572, height: 200 });
  const textPage = document.addPage([612, 792]);
  textPage.drawText("TEXT LAYER PRESERVED", { x: 40, y: 700, size: 24 });
  return Buffer.from(await document.save());
}

function makeTextPdf(
  stream = "BT /F1 20 Tf 72 720 Td (Template Heading) Tj 0 -32 Td /F1 11 Tf (Paragraph text) Tj ET",
) {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xrefOffset = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1))
    pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(pdf);
}

test("common presentation and spreadsheet formats yield editable source content", async () => {
  const workbookZip = new JSZip();
  workbookZip.file(
    "xl/workbook.xml",
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheets><sheet name="مالی" sheetId="1" r:id="rId1"/></sheets></workbook>',
  );
  workbookZip.file(
    "xl/worksheets/sheet1.xml",
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>موضوع</t></is></c><c r="B1" t="inlineStr"><is><t>مقدار</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>درآمد</t></is></c><c r="B2"><v>120</v></c></row></sheetData></worksheet>',
  );
  const xlsxBytes = await workbookZip.generateAsync({ type: "nodebuffer" });
  const spreadsheet = await extractAsset(xlsxBytes, {
    original_name: "report.xlsx",
    media_type:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    role: "content",
  });
  assert.equal(spreadsheet.status, "text-ready");
  assert.match(spreadsheet.text, /درآمد/);
  assert.match(spreadsheet.text, /120/);

  const exportedXlsx = await exportSpreadsheetXlsx(
    "جدول نمونه",
    "| عنوان | مقدار |\n| --- | --- |\n| فروش | 250 |",
    "nodebuffer",
  );
  const exportedSpreadsheet = await extractAsset(exportedXlsx, {
    original_name: "exported.xlsx",
    media_type:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    role: "content",
  });
  assert.equal(exportedSpreadsheet.status, "text-ready");
  assert.match(exportedSpreadsheet.text, /فروش/);
  assert.match(exportedSpreadsheet.text, /250/);

  const presentationZip = new JSZip();
  presentationZip.file(
    "ppt/slides/slide1.xml",
    '<p:sld xmlns:p="p" xmlns:a="a"><a:p><a:r><a:t>هدف ارائه</a:t></a:r></a:p><a:p><a:r><a:t>نکتهٔ مهم</a:t></a:r></a:p></p:sld>',
  );
  presentationZip.file(
    "ppt/media/image1.png",
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/7Z0AAAAASUVORK5CYII=",
      "base64",
    ),
    { base64: false },
  );
  const pptxBytes = await presentationZip.generateAsync({ type: "nodebuffer" });
  const embeddedImages = await extractOfficeImages(pptxBytes, "pptx");
  assert.equal(embeddedImages.length, 1);
  assert.equal(embeddedImages[0].mediaType, "image/png");
  const presentation = await extractAsset(pptxBytes, {
    original_name: "deck.pptx",
    media_type:
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    role: "content",
  });
  assert.equal(presentation.status, "text-ready");
  assert.match(presentation.text, /اسلاید 1/);
  assert.match(presentation.text, /نکتهٔ مهم/);

  const email = await extractAsset(
    Buffer.from(
      "Subject: Hello\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nMeeting notes",
    ),
    {
      original_name: "notes.eml",
      media_type: "message/rfc822",
      role: "content",
    },
  );
  assert.equal(email.status, "text-ready");
  assert.match(email.text, /Meeting notes/);
  const richText = await extractAsset(
    Buffer.from("{\\rtf1\\ansi Budget\\par Approved}"),
    {
      original_name: "brief.rtf",
      media_type: "application/rtf",
      role: "content",
    },
  );
  assert.equal(richText.status, "text-ready");
  assert.match(richText.text, /Approved/);
  const legacyMessage = await extractAsset(
    Buffer.from("unparsed binary message"),
    {
      original_name: "legacy.msg",
      media_type: "application/octet-stream",
      role: "content",
    },
  );
  assert.equal(legacyMessage.status, "unsupported");
});

test("DOCX template extraction retains semantic headings and tables", async () => {
  const doc = await createWordDocument({
    docTitle: "نمونه",
    subtitle: "",
    content:
      "# عنوان اصلی\n\nمتن نمونه\n\n| بخش | متن |\n|---|---|\n| اول | جزئیات |",
  });
  const buffer = await Packer.toBuffer(doc);
  const result = await extractAsset(buffer, {
    original_name: "template.docx",
    media_type:
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    role: "template",
  });
  assert.equal(result.status, "template-ready");
  assert.match(result.text, /عنوان اصلی/);
  assert.match(result.text, /متن نمونه/);
  assert.match(result.text, /جزئیات/);
});

test("embedded images in DOCX templates can be forwarded for opt-in vision analysis", async () => {
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/7Z0AAAAASUVORK5CYII=",
    "base64",
  );
  const document = new Document({
    sections: [
      {
        children: [
          new Paragraph({
            children: [
              new ImageRun({
                data: png,
                transformation: { width: 1, height: 1 },
                type: "png",
              }),
            ],
          }),
        ],
      },
    ],
  });
  const images = await extractDocxImages(await Packer.toBuffer(document));
  assert.equal(images.length, 1);
  assert.equal(images[0].mediaType, "image/png");
  assert.deepEqual(images[0].data, png);
});

test("text PDF template extraction records page structure and heading hierarchy", async () => {
  const result = await extractAsset(makeTextPdf(), {
    original_name: "template.pdf",
    media_type: "application/pdf",
    role: "template",
  });
  assert.equal(result.status, "template-ready");
  assert.match(result.text, /صفحه 1/);
  assert.match(result.text, /Template Heading/);
  assert.match(result.text, /Paragraph text/);
  assert.doesNotMatch(result.text, /rolenegar-template-style/);
});

test("white-background Canva-style proposals retain their measured palette", async () => {
  const source = await PDFDocument.create();
  const page = source.addPage([612, 792]);
  page.drawRectangle({
    x: 0,
    y: 0,
    width: 612,
    height: 792,
    color: rgb(1, 1, 1),
  });
  page.drawRectangle({
    x: 0,
    y: 730,
    width: 612,
    height: 62,
    color: rgb(0.02, 0.08, 0.28),
  });
  page.drawRectangle({
    x: 42,
    y: 658,
    width: 220,
    height: 14,
    color: rgb(0.02, 0.32, 0.94),
  });
  page.drawRectangle({
    x: 0,
    y: 0,
    width: 612,
    height: 92,
    color: rgb(0.02, 0.08, 0.28),
  });
  page.drawText("Project Proposal", {
    x: 42,
    y: 680,
    size: 28,
    color: rgb(0.02, 0.08, 0.28),
  });
  const extracted = await extractAsset(Buffer.from(await source.save()), {
    original_name: "project-proposal.pdf",
    media_type: "application/pdf",
    role: "template",
  });
  const profile = extracted.text.match(/\[rolenegar-template-style:(\{.*\})\]/);
  assert.ok(profile, "a visual profile should be present even on white pages");
  const measured = JSON.parse(profile[1]);
  assert.equal(measured.background, "#FFFFFF");
  assert.equal(measured.layoutType, "single-column");
  assert.equal(measured.source, "measured");
  assert.match(measured.primary, /^#[\da-f]{6}$/i);
  assert.match(measured.accent, /^#[\da-f]{6}$/i);
});

test("square proposal references are measured as square rather than landscape", async () => {
  const source = await PDFDocument.create();
  const page = source.addPage([595.32, 595.32]);
  page.drawRectangle({
    x: 0,
    y: 0,
    width: 595.32,
    height: 595.32,
    color: rgb(0.94, 0.25, 0.31),
  });
  page.drawText("Square reference cover", {
    x: 80,
    y: 280,
    size: 22,
    color: rgb(1, 1, 1),
  });
  const extracted = await extractAsset(Buffer.from(await source.save()), {
    original_name: "square-reference.pdf",
    media_type: "application/pdf",
    role: "template",
  });
  const profile = extracted.text.match(/\[rolenegar-template-style:(\{.*\})\]/);
  assert.ok(profile);
  assert.equal(JSON.parse(profile[1]).pageRatio, "square");
});

test("HTML templates retain visible structure but discard active script/style contents", async () => {
  const result = await extractAsset(
    Buffer.from("<h1>Style</h1><script>secret()</script><p>Content</p>"),
    {
      original_name: "template.html",
      media_type: "text/html",
      role: "template",
    },
  );
  assert.equal(result.status, "template-ready");
  assert.match(result.text, /Style/);
  assert.match(result.text, /Content/);
  assert.doesNotMatch(result.text, /secret/);
});

test("scanned images and PDF pages use bundled English and Persian OCR without a sidecar", async () => {
  const imageBytes = makePrintedImage();
  const imageResult = await extractAsset(imageBytes, {
    original_name: "canva-sample.png",
    media_type: "image/png",
    role: "template",
  });
  assert.equal(imageResult.status, "template-ready");
  const imageLayoutMatch = imageResult.text.match(
    /\[rolenegar-template-layout:([A-Za-z0-9+/=]+)\]/,
  );
  assert.ok(
    imageLayoutMatch,
    "Image OCR should preserve recognized word geometry",
  );
  const imageLayout = JSON.parse(
    Buffer.from(imageLayoutMatch[1], "base64").toString(),
  );
  assert.ok(imageLayout.pages[0].blocks.length > 0);
  assert.match(imageResult.text, /CANVA SAMPLE/);
  assert.match(imageResult.text, /PROFILE CONTACT/);
  assert.match(imageResult.text, /بازبینی انسانی/);

  const scannedPdf = await extractAsset(await makeScannedPdf(imageBytes), {
    original_name: "scanned-sample.pdf",
    media_type: "application/pdf",
    role: "content",
  });
  assert.equal(scannedPdf.status, "text-ready");
  assert.match(scannedPdf.text, /CANVA SAMPLE/);
  assert.match(scannedPdf.text, /صفحه 1/);

  const mixedPdf = await extractAsset(await makeMixedPdf(imageBytes), {
    original_name: "mixed-sample.pdf",
    media_type: "application/pdf",
    role: "reference",
  });
  assert.equal(mixedPdf.status, "text-ready");
  assert.match(mixedPdf.text, /TEXT LAYER PRESERVED/);
  assert.match(mixedPdf.text, /CANVA SAMPLE/);
  assert.match(mixedPdf.text, /متن تکمیلی OCR برای 1 صفحه/);

  const persianPdf = await extractAsset(
    await readFile(
      new URL(
        "../samples/internet-template/Resume_Template.pdf",
        import.meta.url,
      ),
    ),
    {
      original_name: "persian-resume.pdf",
      media_type: "application/pdf",
      role: "reference",
    },
  );
  assert.equal(persianPdf.status, "text-ready");
  assert.match(persianPdf.text, /خلاصه اجرایی/);
  assert.match(persianPdf.text, /بازبینی انسانی/);
});

test("PDF reference palette and columns reach the actual editable Word exporter", async () => {
  const template = await extractAsset(
    await readFile(
      new URL(
        "../samples/internet-template/Resume_Template.pdf",
        import.meta.url,
      ),
    ),
    {
      original_name: "Resume_Template.pdf",
      media_type: "application/pdf",
      role: "template",
    },
  );
  const match = template.text.match(/\[rolenegar-template-style:(\{.*\})\]/);
  assert.ok(match, "PDF extraction should persist the measured visual profile");
  const profile = { ...JSON.parse(match[1]), templateText: template.text };
  assert.equal(profile.background, "#C8D8D0");
  assert.equal(profile.primary, "#104818");
  assert.equal(profile.accent, "#00A038");
  assert.equal(profile.sidebarSide, "right");
  assert.equal(profile.sidebarRatio, 0.36);
  const layoutMatch = template.text.match(
    /\[rolenegar-template-layout:([A-Za-z0-9+/=]+)\]/,
  );
  assert.ok(
    layoutMatch,
    "Template extraction should retain page text geometry",
  );
  const layout = JSON.parse(Buffer.from(layoutMatch[1], "base64").toString());
  assert.ok(layout.pages[0].blocks.length > 0);
  assert.ok(layout.pages[0].blocks[0].width > 0);

  const document = await createWordDocument(
    {
      docTitle: "رزومهٔ نمونه",
      subtitle: "",
      content: await readFile(
        new URL("../samples/sample-copy-fa.txt", import.meta.url),
        "utf8",
      ),
    },
    "",
    "",
    {},
    profile,
  );
  const table = document.documentWrapper.document.body.root.find(
    (element) => element.rootKey === "w:tbl",
  );
  assert.ok(table, "resume should use a two-column layout table");
  assert.equal(table.columnWidths[0], Math.round(11906 * 0.36));
  assert.ok(
    table.root[0].root.some((element) => element.rootKey === "w:bidiVisual"),
  );
  const [sidebar, main] = table.rows[0].options.children;
  assert.equal(sidebar.options.shading.fill, "C8D8D0");
  assert.equal(main.options.shading, undefined);

  const buffer = await Packer.toBuffer(document);
  assert.ok(buffer.length > 8_000);
  const extracted = await mammoth.extractRawText({ buffer });
  assert.match(extracted.value, /سارا نمونه/);
  assert.match(extracted.value, /طراح محصول دیجیتال/);
  assert.match(extracted.value, /طراحی جریان کار و وایرفریم/);
  assert.doesNotMatch(extracted.value, /اطلاعات کاملاً ساختگی/);
});

test("OCR sidecar output is saved with an explicit accuracy caveat", async () => {
  const previousUrl = process.env.OCR_SERVICE_URL;
  const previousToken = process.env.OCR_SHARED_TOKEN;
  const previousFetch = globalThis.fetch;
  process.env.OCR_SERVICE_URL = "http://ocr.internal/";
  process.env.OCR_SHARED_TOKEN = "test-secret";
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url, options };
    return new Response(
      JSON.stringify({ text: "متن فارسی آزمایشی", pages: 2, truncated: false }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };
  try {
    const result = await extractAsset(Buffer.from("image bytes"), {
      original_name: "scan.png",
      media_type: "image/png",
      role: "content",
    });
    assert.equal(result.status, "text-ready");
    assert.match(result.text, /متن فارسی آزمایشی/);
    assert.match(result.text, /نتیجه ممکن است خطا داشته باشد/);
    assert.equal(request.url, "http://ocr.internal/v1/ocr");
    assert.equal(request.options.headers.authorization, "Bearer test-secret");
    assert.ok(request.options.body instanceof FormData);
    const scannedPdf = await extractAsset(makeTextPdf(""), {
      original_name: "scan.pdf",
      media_type: "application/pdf",
      role: "content",
    });
    assert.equal(scannedPdf.status, "text-ready");
    assert.match(scannedPdf.text, /متن فارسی آزمایشی/);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousUrl === undefined) delete process.env.OCR_SERVICE_URL;
    else process.env.OCR_SERVICE_URL = previousUrl;
    if (previousToken === undefined) delete process.env.OCR_SHARED_TOKEN;
    else process.env.OCR_SHARED_TOKEN = previousToken;
  }
});
