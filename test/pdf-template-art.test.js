import assert from "node:assert/strict";
import test from "node:test";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { PDFDocument, rgb } from "pdf-lib";
import { renderPdfTemplateArtwork } from "../server/pdf-template-art.mjs";

test("PDF artwork renderer resolves explicit last-page roles and masks editable text", async () => {
  const pdf = await PDFDocument.create();
  const first = pdf.addPage([600, 600]);
  first.drawRectangle({
    x: 0,
    y: 0,
    width: 600,
    height: 600,
    color: rgb(0.94, 0.25, 0.31),
  });
  first.drawText("COVER TITLE", {
    x: 160,
    y: 300,
    size: 20,
    color: rgb(1, 1, 1),
  });
  const last = pdf.addPage([600, 600]);
  last.drawRectangle({
    x: 0,
    y: 0,
    width: 600,
    height: 600,
    color: rgb(0.94, 0.25, 0.31),
  });
  last.drawText("CLOSING MESSAGE", {
    x: 150,
    y: 300,
    size: 18,
    color: rgb(1, 1, 1),
  });
  const bytes = Buffer.from(await pdf.save());
  const art = await renderPdfTemplateArtwork(bytes, "last", 1200);
  assert.equal(art.page, 2);
  assert.equal(art.totalPages, 2);
  assert.equal(art.width, art.height);
  assert.ok(art.textSlots.some((slot) => /CLOSING MESSAGE/.test(slot.text)));
  const image = await loadImage(art.buffer);
  const canvas = createCanvas(image.width, image.height);
  const context = canvas.getContext("2d");
  context.drawImage(image, 0, 0);
  const slot = art.textSlots.find((item) => /CLOSING MESSAGE/.test(item.text));
  const x = Math.round(((slot.x + slot.width / 2) * image.width) / 100);
  const y = Math.round(((slot.y + slot.height / 2) * image.height) / 100);
  const pixel = context.getImageData(x, y, 1, 1).data;
  assert.ok(pixel[0] > 200 && pixel[1] < 130 && pixel[2] < 150);
});

test("PDF artwork text cleanup follows smooth backgrounds instead of painting flat rectangles", async () => {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([600, 600]);
  for (let index = 0; index < 60; index++) {
    const progress = index / 59;
    page.drawRectangle({
      x: index * 10,
      y: 0,
      width: 10.2,
      height: 600,
      color: rgb(0.08 + progress * 0.78, 0.2, 0.88 - progress * 0.7),
    });
  }
  page.drawText("GRADIENT TITLE", {
    x: 190,
    y: 290,
    size: 28,
    color: rgb(1, 1, 1),
  });
  const artwork = await renderPdfTemplateArtwork(
    Buffer.from(await pdf.save()),
    1,
    1200,
  );
  const slot = artwork.textSlots.find((item) =>
    item.text.includes("GRADIENT TITLE"),
  );
  assert.ok(slot);
  const image = await loadImage(artwork.buffer);
  const canvas = createCanvas(image.width, image.height);
  const context = canvas.getContext("2d");
  context.drawImage(image, 0, 0);
  const x = Math.round(((slot.x + slot.width / 2) * image.width) / 100);
  const y = Math.round(((slot.y + slot.height / 2) * image.height) / 100);
  const pixel = context.getImageData(x, y, 1, 1).data;
  const progress = x / image.width;
  const expectedRed = (0.08 + progress * 0.78) * 255;
  const expectedBlue = (0.88 - progress * 0.7) * 255;
  assert.ok(
    Math.abs(pixel[0] - expectedRed) < 35,
    `red channel was ${pixel[0]}, expected about ${expectedRed}`,
  );
  assert.ok(
    Math.abs(pixel[2] - expectedBlue) < 35,
    `blue channel was ${pixel[2]}, expected about ${expectedBlue}`,
  );
});
