import assert from "node:assert/strict";
import test from "node:test";
import { prepareReferenceEvidence } from "../server/reference-analysis.mjs";

test("PDF reference evidence decodes measured style and normalizes page layout coordinates", () => {
  const marker = Buffer.from(
    JSON.stringify({
      pages: [
        {
          page: 2,
          width: 600,
          height: 800,
          blocks: [
            { text: "عنوان اصلی", x: 60, y: 80, width: 300, height: 32, fontSize: 24 },
            { text: "متن بدنه", x: 60, y: 140, width: 480, height: 18, fontSize: 12 },
          ],
        },
      ],
    }),
  ).toString("base64");
  const text = `[rolenegar-template-style:{"primary":"#123456","sidebarSide":"right","sidebarRatio":0.34}]\n[rolenegar-template-layout:${marker}]\n## عنوان اصلی`;
  const result = prepareReferenceEvidence(text);
  assert.equal(result.measuredVisualStyle.primary, "#123456");
  assert.equal(result.layout[0].page, 2);
  assert.equal(result.layout[0].aspect, 0.75);
  assert.deepEqual(result.layout[0].blocks[0].slice(0, 5), [10, 10, 50, 4, 24]);
  assert.match(result.text, /چیدمان هندسی/);
  assert.doesNotMatch(result.text, /rolenegar-template-layout:/);
});
