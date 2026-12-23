import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_DESIGN_INSTRUCTION } from "../shared/design-brief.mjs";
import {
  DESIGN_SYSTEM_PROMPT,
  buildDesignRequest,
} from "../server/design-prompt.mjs";

test("default design brief is reference-led and lets the model ask material questions", () => {
  assert.match(DEFAULT_DESIGN_INSTRUCTION, /همهٔ صفحات/);
  assert.match(DEFAULT_DESIGN_INSTRUCTION, /حداکثر سه سؤال/);
  assert.match(DESIGN_SYSTEM_PROMPT, /page-family sequence/);
  assert.match(DESIGN_SYSTEM_PROMPT, /Do not default coverPage to 1/);
  assert.match(DESIGN_SYSTEM_PROMPT, /genuinely designed/);
  assert.match(
    DESIGN_SYSTEM_PROMPT,
    /You are the designer of the complete artifact/,
  );
  assert.match(
    DESIGN_SYSTEM_PROMPT,
    /preserve the source wording, order, facts/,
  );
  assert.match(DESIGN_SYSTEM_PROMPT, /Never hide content/);
  assert.match(
    DESIGN_SYSTEM_PROMPT,
    /Treat art direction as a first-class design decision/,
  );
  assert.match(
    DESIGN_SYSTEM_PROMPT,
    /Treat an uploaded logo as a protected identity asset/,
  );
  assert.match(DESIGN_SYSTEM_PROMPT, /avoid creating a duplicate/);
  assert.match(DEFAULT_DESIGN_INSTRUCTION, /عبارت‌بندی، ترتیب، نام‌ها، عددها/);
});

test("design request includes the selected output target and user request", () => {
  const request = buildDesignRequest({
    instruction: "قالب مرجع را دقیق دنبال کن",
    project: { output_format: "presentation", doc_title: "گزارش سالانه" },
    referenceSummary: "PDF has 33 measured pages",
  });
  assert.match(request, /OUTPUT TARGET: presentation/);
  assert.match(request, /DOCUMENT TITLE: گزارش سالانه/);
  assert.match(request, /PDF has 33 measured pages/);
  assert.match(request, /قالب مرجع را دقیق دنبال کن/);
  assert.match(request, /DESIGN-ONLY TASK/);
});

test("copy changes are allowed only when explicitly requested and still protect facts", () => {
  const request = buildDesignRequest({
    instruction: "متن را خلاصه و بازنویسی کن",
    project: { output_format: "docx" },
  });
  assert.match(request, /explicitly requested a content edit/);
  assert.match(request, /every material fact, named entity, number, unit/);
});
