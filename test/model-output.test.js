import assert from "node:assert/strict";
import test from "node:test";
import { parseModelResponse } from "../server/model-output.mjs";

test("model output keeps content separate and proposes only safe brand fields", () => {
  const current = {
    name: "Brand",
    font: "Tahoma",
    colors: [{ id: "primary", name: "Current", value: "#112233" }],
  };
  const result = parseModelResponse(
    JSON.stringify({
      content: "# عنوان\nمتن",
      design: {
        name: "Brand",
        font: "Arial",
        colors: [
          { id: "primary", name: "اصلی", value: "#aabbcc" },
          {
            id: "secondary",
            name: "نامعتبر",
            value: "url(javascript:alert(1))",
          },
        ],
      },
    }),
    current,
  );
  assert.equal(result.content, "# عنوان\nمتن");
  assert.equal(result.design.font, "Arial");
  assert.equal(
    result.design.colors.find((color) => color.id === "primary").value,
    "#AABBCC",
  );
  assert.equal(
    result.design.colors.some((color) => color.id === "secondary"),
    false,
  );
});

test("reference design profile accepts only bounded layout tokens from visible source pages", () => {
  const result = parseModelResponse(
    JSON.stringify({
      content: "# سند جدید",
      design: {
        templateProfile: {
          composition: "sidebar",
          pageOrientation: "square",
          density: "balanced",
          coverStyle: "split",
          headerStyle: "rule",
          titleAlignment: "start",
          sectionTreatment: "numbered",
          decorativeMotif: "geometric",
          backgroundTreatment: "editorial-grid",
          logoPosition: "bottom-left",
          logoScale: 0.18,
          imageTreatment: "cropped-panel",
          sidebarSide: "right",
          sidebarRatio: 0.37,
          whitespaceScale: 2.5,
          includeContents: true,
          includeClosingPage: true,
          referencePages: {
            coverPage: 1,
            contentsPage: 5,
            sectionDividerPage: 10,
            bodyPage: 7,
            closingPage: 33,
            uncheckedPage: 999,
          },
          executable: "alert(1)",
        },
      },
    }),
    {},
  );
  assert.equal(result.design.templateProfile.composition, "sidebar");
  assert.equal(result.design.templateProfile.pageOrientation, "square");
  assert.equal(result.design.templateProfile.sidebarRatio, 0.37);
  assert.equal(result.design.templateProfile.whitespaceScale, 1.25);
  assert.equal(
    result.design.templateProfile.backgroundTreatment,
    "editorial-grid",
  );
  assert.equal(result.design.templateProfile.logoPosition, "bottom-left");
  assert.equal(result.design.templateProfile.logoScale, 0.18);
  assert.equal(result.design.templateProfile.includeContents, true);
  assert.equal(result.design.templateProfile.referencePages.coverPage, 1);
  assert.equal(result.design.templateProfile.referencePages.closingPage, 33);
  assert.equal(
    "uncheckedPage" in result.design.templateProfile.referencePages,
    false,
  );
  assert.equal("executable" in result.design.templateProfile, false);
});

test("legacy Markdown responses remain accepted without inventing a design", () => {
  assert.deepEqual(parseModelResponse("# عنوان\nمتن", {}), {
    content: "# عنوان\nمتن",
    design: null,
  });
});

test("model can ask bounded clarifying questions before changing a document", () => {
  const result = parseModelResponse(
    JSON.stringify({
      content: "",
      design: null,
      questions: [
        "مخاطب اصلی کیست؟",
        "اندازهٔ صفحه چه باشد؟",
        "سؤال سوم؟",
        "سؤال چهارم",
      ],
    }),
    {},
  );
  assert.equal(result.content, "");
  assert.equal(result.design, null);
  assert.deepEqual(result.questions, [
    "مخاطب اصلی کیست؟",
    "اندازهٔ صفحه چه باشد؟",
    "سؤال سوم؟",
  ]);
});

test("fenced JSON response can be parsed", () => {
  const result = parseModelResponse(
    '```json\n{"content":"متن","design":null}\n```',
  );
  assert.equal(result.content, "متن");
  assert.equal(result.design, null);
});
