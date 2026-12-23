import assert from "node:assert/strict";
import test from "node:test";
import JSZip from "jszip";
import { Packer } from "docx";
import { createWordDocument } from "../src/wordExport.js";
import { buildBrandedHtml } from "../src/documentExport.js";

test("creative art direction selects layered backgrounds and keeps the brand logo visible", () => {
  const logo = "data:image/png;base64,aGVsbG8=";
  const designed = buildBrandedHtml(
    { docTitle: "گزارش", content: "# تحلیل\\nمتن", references: [] },
    {
      name: "استودیو",
      templateProfile: {
        coverStyle: "split",
        backgroundTreatment: "editorial-grid",
        decorativeMotif: "geometric",
        includeContents: false,
        includeClosingPage: false,
      },
    },
    logo,
  );
  assert.match(designed, /cover-bg-editorial-grid cover-motif-geometric/);
  assert.match(
    designed,
    /cover-page\.cover-bg-editorial-grid\{background-image:/,
  );
  assert.match(designed, /class="brand-lockup"/);
  assert.match(designed, /src="data:image\/png;base64,aGVsbG8="/);
  assert.match(designed, /\.cover-meta\{[^}]*background:#ffffffed/);
  assert.match(designed, /\.spread-label\{font-size:clamp\(/);
  assert.match(designed, /\.section-copy\{font-size:9\.5pt;line-height:1\.62/);

  const reference = buildBrandedHtml(
    {
      docTitle: "گزارش",
      content: "# تحلیل\\nمتن",
      references: [],
    },
    {
      templateProfile: {
        coverStyle: "split",
        includeContents: false,
        templateArtwork: undefined,
      },
      templateArtwork: {
        cover: {
          dataUrl: logo,
          textSlots: [{ x: 20, y: 40, width: 60, fontSizePt: 20 }],
        },
      },
    },
    logo,
  );
  assert.match(reference, /class="reference-brand-logo"/);
});

test("HTML design preserves empty parent headings and the source heading hierarchy", () => {
  const html = buildBrandedHtml(
    {
      docTitle: "راهنما",
      content: "# عنوان اصلی\n## زیرعنوان\nتوضیح دقیق\n### جزئیات\nمقدار ۱۲۳",
      references: [],
    },
    { templateProfile: { includeContents: false } },
  );
  assert.ok(html.includes("<h2>عنوان اصلی</h2>"));
  assert.ok(html.includes("<h3>زیرعنوان</h3>"));
  assert.ok(html.includes("<h4>جزئیات</h4>"));
  assert.ok(html.includes("مقدار ۱۲۳"));
  assert.match(html, /\.spread-page\{[^}]*overflow:visible/);
  assert.match(html, /\.spread-content\{[^}]*overflow:visible/);
});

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

test("reference role map drives actual cover, body, and closing artwork instead of a forced generic cover", () => {
  const image =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/7Z0AAAAASUVORK5CYII=";
  const html = buildBrandedHtml(
    {
      docTitle: "گزارش",
      subtitle: "خلاصه",
      content: "# راهکار\nمتن\n# گام بعدی\nپیشنهاد جلسه",
    },
    {
      templateProfile: {
        composition: "single-column",
        pageOrientation: "square",
        density: "balanced",
        coverStyle: "full-bleed",
        includeContents: false,
        includeClosingPage: true,
      },
      templateArtwork: {
        cover: {
          dataUrl: image,
          textSlots: [
            { x: 15, y: 40, width: 70, fontSizePt: 18, color: "#FFFFFF" },
          ],
        },
        body: { dataUrl: image },
        closing: {
          dataUrl: image,
          textSlots: [
            { x: 20, y: 45, width: 60, fontSizePt: 16, color: "#FFFFFF" },
          ],
        },
      },
    },
  );
  assert.ok(html.includes("reference-art-page"));
  assert.ok(html.includes("reference-body-page"));
  assert.ok(html.includes("reference-closing-title"));
  assert.doesNotMatch(html, /<section class="designer-page contents-page/);
  assert.doesNotMatch(html, /<div class="cover-shapes/);
});

test("DOCX uses supplied reference art as full-page opening and closing artwork", async () => {
  const image =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/7Z0AAAAASUVORK5CYII=";
  const document = await createWordDocument(
    { docTitle: "گزارش", content: "# بخش\nمتن" },
    "",
    "",
    {
      font: "Vazirmatn",
      colors: [],
      templateProfile: { pageOrientation: "square", includeClosingPage: true },
      templateArtwork: {
        cover: { dataUrl: image, composedDataUrl: image },
        closing: { dataUrl: image, composedDataUrl: image },
      },
    },
  );
  const archive = await JSZip.loadAsync(await Packer.toBuffer(document));
  const xml = await archive.file("word/document.xml").async("string");
  assert.equal((xml.match(/<wp:anchor/g) || []).length, 2);
  assert.equal((xml.match(/behindDoc="1"/g) || []).length, 2);
  assert.ok(archive.file("word/media/image1.png"));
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
