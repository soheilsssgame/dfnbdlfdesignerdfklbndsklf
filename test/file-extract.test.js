import assert from "node:assert/strict";
import test from "node:test";
import { Document, ImageRun, Packer, Paragraph } from "docx";
import { createWordDocument } from "../src/wordExport.js";
import { extractAsset, extractDocxImages } from "../server/file-extract.mjs";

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

test("scanned PDFs and images report when the OCR sidecar is not configured", async () => {
  const textPdf = await extractAsset(makeTextPdf(), {
    original_name: "text.pdf",
    media_type: "application/pdf",
    role: "reference",
  });
  assert.equal(textPdf.status, "text-ready");
  assert.match(textPdf.text, /Template Heading/);
  const scannedPdf = await extractAsset(makeTextPdf(""), {
    original_name: "scan.pdf",
    media_type: "application/pdf",
    role: "reference",
  });
  assert.equal(scannedPdf.status, "ocr-unavailable");

  const image = await extractAsset(Buffer.from("image"), {
    original_name: "scan.png",
    media_type: "image/png",
    role: "reference",
  });
  assert.equal(image.status, "ocr-unavailable");
  assert.equal(image.text, "");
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
    assert.match(result.text, /خطای بازشناسی ممکن است وجود داشته باشد/);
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
