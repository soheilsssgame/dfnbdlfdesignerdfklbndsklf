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

test("resume PDF profile drives the screen, print, and HTML document layout", () => {
  const profile = {
    background: "#C8D8D0",
    primary: "#104818",
    accent: "#00A038",
    sidebarSide: "right",
    sidebarRatio: 0.36,
  };
  const html = buildBrandedHtml(
    {
      docTitle: "رزومه نمونه",
      content:
        "نام: سارا نمونه\nعنوان شغلی: طراح محصول\n# خلاصه اجرایی\nمتن معرفی\n# توانمندی‌ها\n- طراحی تجربه کاربر",
      references: [
        {
          role: "template",
          extractedText: `[rolenegar-template-style:${JSON.stringify(profile)}]\nرزومه سوابق شغلی مهارتهای تخصصی`,
        },
      ],
    },
    {},
    "",
    { yekanBakh: "data:font/woff2;base64,YWJj" },
  );
  assert.match(html, /grid-template-columns:36% 64%/);
  assert.match(html, /background:#C8D8D0/);
  assert.match(html, /color:#104818/);
  assert.match(html, /background:#00A038/);
  assert.match(html, /<aside class="resume-sidebar">/);
  assert.match(html, /<main class="resume-main">/);
  assert.match(html, /سارا نمونه/);
  assert.match(html, /طراحی تجربه کاربر/);
  assert.match(html, /@media print/);
  assert.match(html, /font-family:sans-serif/);
  assert.doesNotMatch(html, /@font-face/);
});

test("standalone HTML follows the font requested for this project, not the app font", () => {
  const profile = {
    background: "#C8D8D0",
    primary: "#104818",
    accent: "#00A038",
  };
  const font = "data:font/woff2;base64,d29mZg==";
  const html = buildBrandedHtml(
    {
      docTitle: "گزارش فصلی",
      content: "# جمع‌بندی\nگزارش آزمایشی",
      references: [
        {
          role: "template",
          extractedText: `[rolenegar-template-style:${JSON.stringify(profile)}]`,
        },
      ],
    },
    {
      font: "فونت آزمایشی",
      customFontName: "فونت آزمایشی",
      customFontData: font,
      customFontFormat: "woff2",
    },
    "",
    { yekanBakh: font },
  );
  assert.match(html, /--brand-primary:#104818/);
  assert.match(html, /--brand-accent:#00A038/);
  assert.match(html, /--brand-surface:#C8D8D0/);
  assert.match(html, /--brand-font:"فونت آزمایشی"/);
  assert.doesNotMatch(html, /@font-face/);
  assert.match(html, /فونت آزمایشی/);
});

test("proposal exports use a multi-page vector design with editable sections and no raster cover", () => {
  const sourceStyle = {
    palette: ["#30A8E0", "#404848", "#F8B0D8", "#B0E8E8", "#F8F8F8", "#F03018"],
  };
  const content =
    "# Overview\nA real project summary.\n# Scope\n- Research\n- Design\n# Timeline\nFour clear weeks.";
  const html = buildBrandedHtml(
    {
      docTitle: "Project Proposal",
      subtitle: "Reference-inspired and editable",
      content,
      references: [
        {
          role: "template",
          extractedText: `[rolenegar-template-style:${JSON.stringify(sourceStyle)}]`,
        },
      ],
    },
    { name: "Northstar Studio" },
  );
  assert.match(html, /class="designer-page cover-page cover-bg-/);
  assert.match(html, /class="designer-page contents-page/);
  assert.match(html, /class="designer-page spread-page/);
  assert.match(html, /#30A8E0/);
  assert.match(html, /#F8B0D8/);
  assert.match(html, /Overview/);
  assert.match(html, /Research/);
  assert.match(html, /Project Proposal/);
  assert.doesNotMatch(html, /class="reference-cover"/);
  assert.equal((html.match(/class="designer-page/g) || []).length, 4);
  assert.match(html, /@page spread\{size:A4 landscape/);
});

test("proposal pages inherit distinct portrait and landscape sizes from the PDF reference", () => {
  const pageLayout = {
    pages: [
      { page: 1, width: 612, height: 792, blocks: [] },
      { page: 2, width: 1224, height: 792, blocks: [] },
      { page: 3, width: 1224, height: 792, blocks: [] },
      { page: 4, width: 612, height: 792, blocks: [] },
    ],
  };
  const layoutMarker = Buffer.from(JSON.stringify(pageLayout)).toString(
    "base64",
  );
  const html = buildBrandedHtml(
    {
      docTitle: "Mixed-orientation proposal",
      content: "# Overview\nA short proposal.",
      references: [
        {
          role: "template",
          extractedText: `[rolenegar-template-layout:${layoutMarker}]`,
        },
      ],
    },
    {
      templateProfile: {
        referencePages: {
          coverPage: 1,
          contentsPage: 2,
          bodyPage: 3,
          closingPage: 4,
        },
      },
    },
  );
  assert.ok(html.includes("@page cover{size:A4 portrait"));
  assert.ok(html.includes("@page contents{size:A4 landscape"));
  assert.ok(html.includes("@page spread{size:A4 landscape"));
  assert.ok(html.includes("@page closing{size:A4 portrait"));
  assert.ok(html.includes(".cover-page{width:210mm;height:297mm"));
  assert.ok(html.includes(".contents-page{width:297mm;height:210mm"));
  assert.ok(html.includes(".closing-page{width:210mm;height:297mm"));
});

test("proposal design avoids invented cover copy and maps contents to actual output pages", () => {
  const html = buildBrandedHtml(
    {
      docTitle: "Operational plan",
      subtitle: "Prepared for review",
      content: `# Discovery
Understand current needs.
# Direction
Choose a path.
# Delivery
Build the agreed work.
# Handoff
Transfer source files.`,
      references: [],
    },
    { name: "Northstar Studio" },
  );
  const contentsStart = html.indexOf('<div class="contents-list">');
  const contentsEnd = html.indexOf("</ol>", contentsStart);
  const contents = html.slice(contentsStart, contentsEnd);
  assert.match(contents, /Discovery/);
  assert.ok(contents.includes("<span>Discovery</span><b>03</b>"));
  assert.ok(contents.includes("<span>Direction</span><b>03</b>"));
  assert.ok(contents.includes("<span>Delivery</span><b>04</b>"));
  assert.ok(contents.includes("<span>Handoff</span><b>04</b>"));
  assert.doesNotMatch(
    html,
    /Project stakeholders|DESIGN EDITION|APPROVED CONTENT|A PROPOSAL FOR YOUR NEXT PROJECT/,
  );
  assert.doesNotMatch(html, /PREPARED BY|PREPARED FOR/);
  assert.doesNotMatch(html, /class="cover-meta"/);
});

test("cover co-brand lockup keeps both organizations visible at the top", () => {
  const html = buildBrandedHtml(
    { docTitle: "پیشنهاد هم‌مسیری", content: "# بررسی\nگزارش", references: [] },
    {
      name: "آرون",
      clientName: "رایتل",
      tagline: "همراه تخصصی روابط عمومی",
    },
  );
  assert.ok(html.includes('class="cover-brand-pair"'));
  assert.ok(html.includes('<strong class="brand-wordmark">آرون</strong>'));
  assert.ok(html.includes('<strong class="client-wordmark">رایتل</strong>'));
  assert.ok(html.includes('class="brand-pair-inline"'));
  assert.ok(
    html.includes('<strong class="inline-client-wordmark">رایتل</strong>'),
  );
});

test("unsafe identity values fall back and TXT retains brand text", () => {
  const tokens = brandTokens({
    font: "<script>",
    colors: [{ id: "primary", value: "red;background:url(x)" }],
  });
  assert.equal(tokens.primary, "#273975");
  assert.equal(tokens.font, "");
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
    "<p>&lt;img src=x&gt;</p>\n<ul>\n<li>مورد</li>\n</ul>\n<table><thead><tr><th>عنوان</th><th>مقدار</th></tr></thead><tbody><tr><td>رنگ</td><td>آبی</td></tr></tbody></table>",
  );
});

test("Markdown semantics keep numbered steps, quotations, code, and safe links distinct", () => {
  const html = renderMarkdownHtml(
    "1. مرحلهٔ اول\n3) مرحلهٔ سوم\n> نقل‌قول مستند\nکد `x = 2` و [منبع](https://example.com)",
  );
  assert.match(html, /<ol start="1">/);
  assert.match(html, /<li value="3">مرحلهٔ سوم<\/li>/);
  assert.match(html, /<blockquote>نقل‌قول مستند<\/blockquote>/);
  assert.match(html, /<code>x = 2<\/code>/);
  assert.match(html, /href="https:\/\/example\.com" rel="noopener noreferrer"/);
});

test("standalone HTML keeps a specifically requested font name without overriding it", () => {
  const font = "data:font/woff2;base64,d29mZg==";
  const html = buildBrandedHtml(
    { docTitle: "سند", content: "متن" },
    { font: "Vazirmatn" },
    "",
    { yekanBakh: font },
  );
  assert.match(html, /--brand-font:"Vazirmatn"/);
  assert.doesNotMatch(html, /@font-face/);
});
