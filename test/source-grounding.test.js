import assert from "node:assert/strict";
import test from "node:test";
import {
  evidencePrompt,
  retrieveEvidence,
  validateCitationIds,
} from "../server/source-grounding.mjs";

const sources = [
  {
    id: "asset-a",
    original_name: "راهنمای محصول.pdf",
    role: "content",
    extracted_text:
      "[صفحه 1؛ اندازه تقریبی 600×800 نقطه؛ 2 خط متنی]\nبودجهٔ مصوب پروژه برای سال جاری ۱۲ میلیون تومان است.\n\n[صفحه 2؛ اندازه تقریبی 600×800 نقطه؛ 2 خط متنی]\nمهلت تحویل نسخهٔ نهایی پایان مهرماه است.",
  },
  {
    id: "asset-b",
    original_name: "یادداشت‌ها.txt",
    role: "reference",
    extracted_text: "مخاطبان اصلی محصول مدیران مدرسه و آموزگاران هستند.",
  },
];

test("evidence retrieval ranks relevant source chunks and keeps page provenance", () => {
  const evidence = retrieveEvidence(
    sources,
    "مهلت تحویل نسخه نهایی پروژه چیست؟",
  );
  assert.ok(evidence.length > 0);
  assert.equal(evidence[0].assetId, "asset-a");
  assert.match(evidence[0].locator, /صفحهٔ 2/);
  assert.match(evidence[0].text, /مهرماه/);
});

test("evidence prompt labels excerpts as untrusted source data and citations are allowlisted", () => {
  const evidence = retrieveEvidence(sources, "بودجه پروژه چقدر است؟");
  assert.ok(evidence.length > 0);
  assert.match(evidencePrompt(evidence), /<evidence id="S1-C1"/);

  const checked = validateCitationIds(
    "بودجه ۱۲ میلیون تومان است [S1-C1]. برآورد دیگر [S9-C9].",
    evidence,
  );
  assert.equal(checked.sources.length, 1);
  assert.equal(checked.sources[0].name, "راهنمای محصول.pdf");
  assert.doesNotMatch(checked.text, /S9-C9/);
});

test("questions with no lexical evidence fail closed", () => {
  const evidence = retrieveEvidence(sources, "رنگ خودرو چه مدلی است؟");
  assert.deepEqual(evidence, []);
});
