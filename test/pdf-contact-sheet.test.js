import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import test from "node:test";
import { renderPdfTemplateContactSheet } from "../server/pdf-contact-sheet.mjs";

test("reference contact sheet renders actual requested pages and keeps page provenance", async () => {
  const document = await PDFDocument.create();
  for (let index = 0; index < 8; index++) {
    const page = document.addPage([420, 594]);
    page.drawText(`Reference page ${index + 1}`, { x: 36, y: 530, size: 18 });
  }
  const bytes = await document.save();
  const sheet = await renderPdfTemplateContactSheet(Buffer.from(bytes), 4, 4, 1000);
  assert.deepEqual(sheet.pages, [4, 5, 6, 7]);
  assert.equal(sheet.totalPages, 8);
  assert.ok(sheet.width >= 600);
  assert.ok(sheet.height > 0);
  assert.deepEqual([...sheet.buffer.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
});
