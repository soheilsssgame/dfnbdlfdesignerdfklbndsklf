import assert from "node:assert/strict";
import test from "node:test";
import { registerFont, setDefaultFont } from "@antv/infographic";
import { renderToString } from "@antv/infographic/ssr";
import {
  createInfographicSpec,
  infographicFilename,
} from "../src/infographicSpec.js";
import {
  buildMermaidFlowchart,
  buildNumericChartOption,
} from "../src/visualRenderers.js";

registerFont({
  fontFamily: "Vazirmatn Variable",
  name: "Vazirmatn",
  baseUrl: "",
  fontWeight: {
    regular: "/infographic-fonts/result.css",
    bold: "/infographic-fonts/result.css",
  },
});
setDefaultFont("Vazirmatn Variable");

test("infographic planning preserves list content and generates a curated visual spec", () => {
  const spec = createInfographicSpec({
    title: "نقشهٔ راه دسترس‌پذیری",
    subtitle: "گام‌های اصلی",
    content:
      "# مراحل\n1. ارزیابی اولیه. ثبت وضعیت موجود\n2. اولویت‌بندی. انتخاب اصلاح‌ها\n3. بازبینی نهایی. تأیید انتشار",
    layout: "timeline",
  });

  assert.equal(spec.version, 1);
  assert.equal(spec.template, "sequence-timeline-simple");
  assert.equal(spec.data.title, "نقشهٔ راه دسترس‌پذیری");
  assert.equal(spec.itemCount, 3);
  assert.equal(spec.data.sequences[0].label, "ارزیابی اولیه");
  assert.equal(spec.warnings.length, 0);
});

test("automatic layout selects steps for ordered content and cards for notes", () => {
  const ordered = createInfographicSpec({
    content: "1. بررسی\n2. طراحی\n3. اجرا",
    layout: "auto",
  });
  assert.equal(ordered.layout, "steps");
  assert.equal(ordered.template, "list-row-simple-horizontal-arrow");
  assert.deepEqual(
    ordered.data.items.map((item) => item.index),
    [1, 2, 3],
  );

  const notes = createInfographicSpec({
    content: "- نکته اول\n- نکته دوم",
    layout: "auto",
  });
  assert.equal(notes.layout, "cards");
});

test("relationship diagrams are built only from explicit source and destination table columns", () => {
  const spec = createInfographicSpec({
    content:
      "| از | به | رابطه |\n| --- | --- | --- |\n| ثبت درخواست | بررسی | پیش‌نیاز |\n| بررسی | تأیید | پس از بررسی |",
    layout: "auto",
  });
  assert.equal(spec.layout, "diagram");
  assert.equal(spec.template, "mermaid-flowchart");
  assert.equal(spec.data.relations.length, 2);
  assert.equal(spec.data.relations[0].from, "ثبت درخواست");
  assert.equal(spec.data.relations[0].to, "بررسی");

  const unsupported = createInfographicSpec({
    content: "1. آغاز\n2. پایان",
    layout: "diagram",
  });
  assert.equal(unsupported.layout, "cards");
  assert.match(unsupported.warnings.join(" "), /ستون‌های صریح/);
});

test("Mermaid graph syntax is derived from explicit relations and strips syntax injection", () => {
  const source = buildMermaidFlowchart([
    { from: "ثبت درخواست", to: "بررسی", label: "مرحله ۱" },
    { from: "بررسی", to: "تأیید" },
    { from: "<script>", to: "مرحله]۲" },
  ]);
  assert.match(source, /flowchart TD/);
  assert.match(source, /ثبت درخواست/);
  assert.match(source, /node2/);
  assert.doesNotMatch(source, /<script|\]\]/);
});

test("ECharts option contains only source-table values and rejects invented empty charts", () => {
  const option = buildNumericChartOption({
    desc: "درخواست‌ها",
    values: [
      { label: "بهار", value: 12 },
      { label: "تابستان", value: 18 },
    ],
  });
  assert.deepEqual(option.series[0].data, [12, 18]);
  assert.deepEqual(option.xAxis.data, ["بهار", "تابستان"]);
  assert.throws(() => buildNumericChartOption({ values: [] }), /دست‌کم دو مقدار/);
});

test("numeric chart layout requires at least two values from a source table", () => {
  const spec = createInfographicSpec({
    content:
      "| فصل | درخواست‌ها |\n| --- | ---: |\n| بهار | ۱۲۵ |\n| تابستان | ۱۸۰ |\n| پاییز | ۹۰ |",
    layout: "chart",
  });

  assert.equal(spec.template, "chart-column-simple");
  assert.match(spec.data.desc, /درخواست‌ها/);
  assert.deepEqual(spec.data.values, [
    { label: "بهار", value: 125 },
    { label: "تابستان", value: 180 },
    { label: "پاییز", value: 90 },
  ]);

  const decimalSpec = createInfographicSpec({
    content: "| دوره | نرخ |\n| --- | ---: |\n| یک | ۱۲٫۵٪ |\n| دو | ۸٫۲۵٪ |",
    layout: "chart",
  });
  assert.deepEqual(decimalSpec.data.values, [
    { label: "یک", value: 12.5 },
    { label: "دو", value: 8.25 },
  ]);

  const unsupported = createInfographicSpec({
    content: "# نکته‌ها\n- کیفیت مهم است\n- مرور لازم است",
    layout: "chart",
  });
  assert.equal(unsupported.layout, "cards");
  assert.equal(unsupported.template, "list-grid-candy-card-lite");
  assert.match(unsupported.warnings.join(" "), /دادهٔ عددی کافی/);
});

test("empty and oversized content is disclosed instead of silently invented", () => {
  const empty = createInfographicSpec({ content: "", layout: "steps" });
  assert.equal(empty.itemCount, 0);
  assert.match(empty.warnings.join(" "), /محتوا یا فهرستی/);

  const longList = Array.from(
    { length: 10 },
    (_, index) => `- نکته ${index + 1}`,
  ).join("\n");
  const many = createInfographicSpec({ content: longList });
  assert.equal(many.itemCount, 8);
  assert.match(many.warnings.join(" "), /۸ مورد اول/);
});

test("infographic filenames are safe and unicode friendly", () => {
  assert.equal(infographicFilename("گزارش/۱۴۰۵؟"), "گزارش۱۴۰۵");
  assert.equal(infographicFilename("   "), "infographic");
});

test("AntV SVG renderer produces local RTL-compatible infographic markup for each MVP archetype", async () => {
  const fixtures = [
    {
      layout: "cards",
      content: "- دسترسی روشن. مسیر ورودی\n- خوانایی بهتر. وضوح بیشتر",
    },
    { layout: "steps", content: "1. تحلیل\n2. طراحی\n3. بازبینی" },
    {
      layout: "timeline",
      content: "1. شروع. آماده‌سازی\n2. اجرا. انجام\n3. پایان. تحویل",
    },
    {
      layout: "chart",
      content:
        "| ماه | تعداد |\n| --- | ---: |\n| فروردین | ۱۲۵ |\n| اردیبهشت | ۱۸۰ |",
    },
  ];

  for (const [index, fixture] of fixtures.entries()) {
    const spec = createInfographicSpec({
      title: `نمونهٔ فارسی ${index + 1}`,
      content: fixture.content,
      layout: fixture.layout,
    });
    const svg = await renderToString({
      template: spec.template,
      data: spec.data,
      width: 1000,
      height: 520,
      theme: "light",
      svg: { style: { direction: "rtl" } },
      themeConfig: {
        colorBg: "#FFFFFF",
        colorPrimary: "#273975",
        base: {
          text: { "font-family": "Vazirmatn Variable" },
        },
      },
    });
    assert.match(svg, /<svg[\s>]/);
    assert.match(svg, /foreignObject/);
    assert.match(svg, /direction:rtl/);
    assert.match(svg, /نمونهٔ فارسی/);
    assert.doesNotMatch(
      svg,
      /href=["']https?:\/\//,
      "SVG should not depend on remote font or image URLs",
    );
  }

  const hostileText = await renderToString({
    template: "list-grid-candy-card-lite",
    data: {
      title: "متن آزمون",
      items: [
        {
          label: "<img src=x onerror=alert(1)>",
          desc: "<script>alert(1)</script>",
        },
      ],
    },
  });
  assert.doesNotMatch(hostileText, /<(?:img|script)\b/i);
  assert.match(hostileText, /&lt;img/);
});
