import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createWordDocument } from "../src/wordExport.js";
import { Packer } from "docx";
import JSZip from "jszip";

test("builds a valid editable DOCX package from Persian structured content", async () => {
  const project = {
    docTitle: "گزارش فارسی",
    subtitle: "نمونهٔ خروجی قابل ویرایش",
    content:
      "# خلاصه\n\nمتن فارسی با نیم‌فاصله و RTL.\n\n| مرحله | خروجی |\n|---|---|\n| تحلیل | گزارش |\n\n## گام بعدی\n\n1. **بررسی نهایی**\n> نکتهٔ مهم",
  };
  const doc = await createWordDocument(project, "", "", {
    font: "Tahoma",
    colors: [
      { id: "primary", value: "#273975" },
      { id: "surface", value: "#EFF2FC" },
    ],
  });
  const buffer = await Packer.toBuffer(doc);
  assert.equal(
    buffer.subarray(0, 2).toString(),
    "PK",
    "DOCX is a ZIP/OOXML package",
  );
  assert.ok(
    buffer.length > 1500,
    "document contains content and package parts",
  );
  const archive = await JSZip.loadAsync(buffer);
  const xml = await archive.file("word/document.xml").async("string");
  assert.match(xml, /بررسی نهایی/);
  assert.match(xml, /نکتهٔ مهم/);
  assert.match(xml, /<w:i\/>/);
  assert.match(xml, /<w:b\/>/);
  assert.match(xml, /Tahoma/);
});

test("Word keeps the font requested for the project and does not embed the app font", async () => {
  const document = await createWordDocument(
    { docTitle: "سند فارسی", content: "# عنوان\nمتن" },
    "",
    "",
    { font: "Tahoma" },
  );
  const archive = await JSZip.loadAsync(await Packer.toBuffer(document));
  const names = Object.keys(archive.files);
  const xml = await archive.file("word/document.xml").async("string");
  assert.match(xml, /Tahoma/);
  assert.equal(
    names.some((name) => /^word\/fonts\/font\d+\.odttf$/.test(name)),
    false,
  );
});

test("Word cover omits invented proposal, client, date, and review-status claims", async () => {
  const document = await createWordDocument(
    {
      docTitle: "Operational plan",
      content: "# Scope\\nApproved work only.",
    },
    "",
    "",
    { name: "آرون", clientName: "رایتل" },
  );
  const archive = await JSZip.loadAsync(await Packer.toBuffer(document));
  const xml = await archive.file("word/document.xml").async("string");
  assert.match(xml, /Operational plan/);
  assert.match(xml, /آرون/);
  assert.match(xml, /رایتل/);
  assert.doesNotMatch(
    xml,
    /Project stakeholders|PREPARED FOR|REVIEW DRAFT|PROJECT PROPOSAL|EDITION/,
  );
});

test("Word cover embeds separate agency and client logos in the co-brand header", async () => {
  const logo =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/7Z0AAAAASUVORK5CYII=";
  const document = await createWordDocument(
    { docTitle: "پیشنهاد هم‌مسیری", content: "# طرح\nمحتوا" },
    logo,
    "aron.png",
    { name: "آرون", clientName: "رایتل", clientLogoDataUrl: logo },
  );
  const archive = await JSZip.loadAsync(await Packer.toBuffer(document));
  const media = Object.keys(archive.files).filter((name) =>
    name.startsWith("word/media/"),
  );
  const xml = await archive.file("word/document.xml").async("string");
  assert.equal(
    media.length,
    1,
    "identical test logo bytes should be deduplicated",
  );
  assert.equal((xml.match(/<w:drawing>/g) || []).length, 2);
  assert.match(xml, /آرون/);
  assert.match(xml, /رایتل/);
});

test("Word designer places the uploaded brand logo on the cover, not as a loose body attachment", async () => {
  const logo =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/7Z0AAAAASUVORK5CYII=";
  const document = await createWordDocument(
    { docTitle: "پیشنهاد طراحی", content: "# راهکار\nمتن دقیق" },
    logo,
    "brand.png",
    { name: "استودیو", colors: [] },
  );
  const archive = await JSZip.loadAsync(await Packer.toBuffer(document));
  const xml = await archive.file("word/document.xml").async("string");
  assert.ok(archive.file("word/media/image1.png"));
  const drawing = xml.indexOf("<w:drawing>");
  const bodyHeading = xml.indexOf("راهکار");
  assert.ok(drawing >= 0 && drawing < bodyHeading);
});
