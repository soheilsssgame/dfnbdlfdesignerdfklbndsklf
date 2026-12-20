import assert from "node:assert/strict";
import test from "node:test";
import {
  brandTokens,
  buildBrandedHtml,
  buildBrandedText,
  renderMarkdownHtml,
} from "../src/documentExport.js";

test("branded HTML uses the selected identity and keeps text safely escaped", () => {
  const brand = {
    name: "نشان <شرکت>",
    tagline: "لحن & معنا",
    font: "Tahoma",
    colors: [
      { id: "primary", value: "#123456" },
      { id: "accent", value: "#ABCDEF" },
      { id: "surface", value: "#F0F0F0" },
    ],
  };
  const html = buildBrandedHtml(
    {
      docTitle: "عنوان",
      subtitle: "زیرعنوان",
      content: "# تیتر\nمتن **مهم** <script>alert(1)</script>",
    },
    brand,
    "data:image/png;base64,aGVsbG8=",
  );
  assert.match(html, /--brand-primary:#123456/);
  assert.match(html, /--brand-accent:#ABCDEF/);
  assert.match(html, /--brand-font:"Tahoma"/);
  assert.match(html, /نشان &lt;شرکت&gt;/);
  assert.match(html, /لحن &amp; معنا/);
  assert.match(html, /<strong>مهم<\/strong>/);
  assert.doesNotMatch(html, /<script>alert/);
  assert.match(html, /data:image\/png;base64,aGVsbG8=/);
});

test("unsafe identity values fall back and TXT retains brand text", () => {
  const tokens = brandTokens({
    font: "<script>",
    colors: [{ id: "primary", value: "red;background:url(x)" }],
  });
  assert.equal(tokens.primary, "#273975");
  assert.equal(tokens.font, "Vazirmatn");
  assert.equal(
    buildBrandedText(
      { docTitle: "سند", subtitle: "شرح", content: "متن" },
      { name: "نام", tagline: "شعار" },
    ),
    "نام\nشعار\n────────────\nسند\nشرح\n\nمتن",
  );
});

test("markdown rendering escapes raw HTML and converts tables", () => {
  assert.equal(
    renderMarkdownHtml(
      "<img src=x>\n- مورد\n\n| عنوان | مقدار |\n|---|---|\n| رنگ | آبی |",
    ),
    '<p>&lt;img src=x&gt;</p>\n<ul class="content-list">\n<li>مورد</li>\n</ul>\n<table><thead><tr><th>عنوان</th><th>مقدار</th></tr></thead><tbody><tr><td>رنگ</td><td>آبی</td></tr></tbody></table>',
  );
});

test("standalone HTML embeds Vazirmatn font files when selected", () => {
  const font = "data:font/woff2;base64,d29mZg==";
  const html = buildBrandedHtml(
    { docTitle: "سند", content: "متن" },
    { font: "Vazirmatn" },
    "",
    { arabic: font, latin: font, latinExt: font },
  );
  assert.match(html, /font-family:'Vazirmatn Variable'/);
  assert.match(html, /@font-face/);
  assert.match(html, /--brand-font:"Vazirmatn Variable"/);
});
