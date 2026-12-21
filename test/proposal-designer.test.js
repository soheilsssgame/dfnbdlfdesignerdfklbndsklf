import assert from "node:assert/strict";
import test from "node:test";
import JSZip from "jszip";
import { Packer } from "docx";
import { createWordDocument } from "../src/wordExport.js";
import { buildBrandedHtml } from "../src/documentExport.js";

test("HTML export applies bounded template profile to composition, orientation, spacing, and treatment", () => {
  const html = buildBrandedHtml(
    {
      docTitle: "گزارش",
      content: "# خلاصه\nمتن",
      references: [],
    },
    {
      templateProfile: {
        composition: "sidebar",
        pageOrientation: "portrait",
        density: "airy",
        coverStyle: "minimal",
        headerStyle: "band",
        titleAlignment: "center",
        sectionTreatment: "panel",
        decorativeMotif: "none",
        sidebarSide: "left",
        sidebarRatio: 0.4,
        whitespaceScale: 1.2,
      },
    },
  );
  assert.ok(html.includes("@page cover{size:A4 portrait"));
  assert.ok(html.includes("grid-template-columns:0.4fr 0.6fr"));
  assert.ok(html.includes("grid-column:1"));
  assert.ok(html.includes("background:var(--brand-surface);padding:2mm 3mm"));
  assert.ok(html.includes('class="profile-sidebar density-airy"'));
});

test("DOCX export honors the persisted orientation and spacing profile", async () => {
  const document = await createWordDocument(
    { docTitle: "گزارش", content: "# خلاصه\nمتن" },
    "",
    "",
    {
      font: "Vazirmatn",
      colors: [],
      templateProfile: {
        pageOrientation: "landscape",
        density: "compact",
        whitespaceScale: 0.8,
      },
    },
  );
  const archive = await JSZip.loadAsync(await Packer.toBuffer(document));
  const xml = await archive.file("word/document.xml").async("string");
  assert.match(xml, /w:orient="landscape"/);
  assert.match(xml, /w:w="11906" w:h="16838" w:orient="landscape"/);
});

test("square reference geometry is preserved in HTML and Word exports", async () => {
  const project = { docTitle: "گزارش", content: "# خلاصه\nمتن" };
  const brand = {
    font: "Vazirmatn",
    colors: [],
    templateProfile: {
      composition: "single-column",
      pageOrientation: "square",
      density: "airy",
      sectionTreatment: "rule",
    },
  };
  const html = buildBrandedHtml(project, brand);
  assert.ok(html.includes("@page cover{size:210mm 210mm"));
  assert.ok(html.includes("width:210mm;height:210mm"));
  const document = await createWordDocument(project, "", "", brand);
  const archive = await JSZip.loadAsync(await Packer.toBuffer(document));
  const xml = await archive.file("word/document.xml").async("string");
  assert.match(xml, /w:w="11906" w:h="11906"/);
});

test("proposal DOCX uses editable branded color-block cover instead of a pasted reference image", async () => {
  const profile = {
    background: "#30A8E0",
    primary: "#F03018",
    accent: "#30A8E0",
    palette: ["#30A8E0", "#404848", "#F8B0D8", "#B0E8E8", "#F8F8F8", "#F03018"],
  };
  const document = await createWordDocument(
    {
      docTitle: "Brand Identity & Digital Experience",
      subtitle: "Illustrative test proposal",
      content:
        "# Overview\nA real project summary.\n# Scope\n- Discovery\n- Design",
    },
    "",
    "",
    { name: "Northstar Studio", colors: [] },
    profile,
  );
  const buffer = await Packer.toBuffer(document);
  assert.equal(buffer.subarray(0, 2).toString(), "PK");
  const archive = await JSZip.loadAsync(buffer);
  const xml = await archive.file("word/document.xml").async("string");
  assert.match(xml, /Brand Identity &amp; Digital Experience/);
  assert.match(xml, /Northstar Studio/);
  assert.match(xml, /w:fill="404848"/);
  assert.match(xml, /w:fill="30A8E0"/);
  assert.match(xml, /w:fill="F8B0D8"/);
  assert.match(xml, /<w:tbl>/);
  assert.match(xml, /<w:pageBreakBefore/);
  assert.doesNotMatch(xml, /<w:drawing>/);
});
