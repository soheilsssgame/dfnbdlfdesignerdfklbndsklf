import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Packer } from "docx";
import { buildBrandedHtml } from "../src/documentExport.js";
import { createWordDocument } from "../src/wordExport.js";
import { closeLocalOcrWorkers } from "../server/local-ocr.mjs";
import { extractAsset } from "../server/file-extract.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sourcePath = process.argv[2];
if (!sourcePath) {
  throw new Error(
    "Pass the professional proposal reference PDF: node scripts/sample-proposal-workflow.mjs <reference.pdf>",
  );
}
const source = await readFile(resolve(sourcePath));
assert.ok(source.subarray(0, 4).toString() === "%PDF", "Input must be a PDF");

let extracted;
try {
  extracted = await extractAsset(source, {
    original_name: sourcePath.split(/[\\/]/).at(-1),
    media_type: "application/pdf",
    role: "template",
  });
} finally {
  await closeLocalOcrWorkers();
}
assert.equal(extracted.status, "template-ready");
const profileMatch = extracted.text.match(
  /\[rolenegar-template-style:(\{.*\})\]/,
);
assert.ok(profileMatch, "Reference design profile was not extracted");
const profile = {
  ...JSON.parse(profileMatch[1]),
  templateText: extracted.text,
};
assert.ok(Array.isArray(profile.palette) && profile.palette.length >= 4);
const layoutMatch = extracted.text.match(
  /\[rolenegar-template-layout:([A-Za-z0-9+/=]+)\]/,
);
assert.ok(layoutMatch, "Reference text geometry was not extracted");
const layout = JSON.parse(
  Buffer.from(layoutMatch[1], "base64").toString("utf8"),
);
assert.ok(layout.pages.length >= 2 && layout.pages[0].blocks.length > 0);

const content = `# Project overview
A fictional test proposal for a brand refresh and accessible digital experience. This sample is for layout testing only; it is not a real client offer or a commercial commitment.

# Goals and success measures
- Build a clear, consistent identity across the website and sales materials.
- Improve the mobile path from discovery to enquiry.
- Review completion and accessibility with the client before handoff.

# Scope of work
Discovery, visual direction, interface design, responsive implementation, and a handoff package. Existing systems, integrations, copywriting, hosting, and ongoing support are out of scope unless approved separately.

# Proposed approach
1. Align on audiences, business goals, and constraints.
2. Explore a visual direction and validate it with stakeholders.
3. Design key screens, test the responsive journey, and revise.
4. Deliver source files and an implementation handoff.

# Deliverables
| Workstream | Test deliverable | Review gate |
|---|---|---|
| Discovery | Brief and success criteria | Client approval |
| Design | Visual direction and key screens | Design review |
| Handoff | Annotated assets and implementation notes | Acceptance review |

# Timeline and milestones
| Phase | Duration | Checkpoint |
|---|---|---|
| Discovery | To be agreed | Brief approved |
| Design | To be agreed | Direction selected |
| Handoff | To be agreed | Deliverables accepted |

# Investment and assumptions
Pricing, dates, and delivery capacity are intentionally left for a real estimate. Any scope, schedule, or budget becomes binding only after written approval.

# Next steps
Confirm the target audience, current analytics, technical constraints, decision-makers, and success measures; then prepare a scoped estimate for review.`;
const project = {
  docTitle: "Brand Identity & Digital Experience",
  title: "Brand Identity & Digital Experience",
  subtitle: "Project proposal · illustrative design test",
  content,
  references: [
    {
      role: "template",
      originalName: sourcePath.split(/[\\/]/).at(-1),
      type: "application/pdf",
      extractedText: extracted.text,
    },
  ],
};
const brand = {
  name: "Northstar Studio",
  tagline: "Designing a clearer digital experience",
  font: "Arial",
  colors: [
    { id: "primary", value: profile.primary },
    { id: "accent", value: profile.accent },
    { id: "surface", value: profile.background },
  ],
};
const html = buildBrandedHtml(project, brand, "", {});
const pageCount = (html.match(/class="designer-page/g) || []).length;
assert.equal(
  pageCount,
  6,
  "The proposal should have six designed, populated pages",
);
assert.ok(
  !html.includes("reference-cover"),
  "No flattened cover image should be used",
);
for (const color of [profile.primary, profile.accent, profile.background]) {
  assert.ok(
    html.includes(color),
    `The design should apply extracted color ${color}`,
  );
}
assert.ok(html.includes("Project overview") && html.includes("Next steps"));
const contentsStart = html.indexOf('<div class="contents-list">');
const contentsEnd = html.indexOf("</ol>", contentsStart);
const contentsHtml = html.slice(contentsStart, contentsEnd);
assert.ok(contentsHtml.includes("<span>Project overview</span><b>03</b>"));
assert.ok(
  contentsHtml.includes("<span>Goals and success measures</span><b>03</b>"),
);
assert.ok(contentsHtml.includes("<span>Scope of work</span><b>04</b>"));
assert.doesNotMatch(
  html,
  /Project stakeholders|DESIGN EDITION|REVIEW DRAFT|A PROPOSAL FOR YOUR NEXT PROJECT/,
);
assert.equal(
  (html.match(/class="designer-page spread-page spread-variant-/g) || [])
    .length,
  4,
);

const word = await createWordDocument(project, "", "", brand, profile);
const docx = await Packer.toBuffer(word);
assert.equal(docx.subarray(0, 2).toString(), "PK");
const fontRoot = resolve(
  root,
  "node_modules/@fontsource-variable/vazirmatn/files",
);
const fontData = await Promise.all(
  [
    "vazirmatn-arabic-wght-normal.woff2",
    "vazirmatn-latin-wght-normal.woff2",
    "vazirmatn-latin-ext-wght-normal.woff2",
  ].map(
    async (name) =>
      `data:font/woff2;base64,${(await readFile(resolve(fontRoot, name))).toString("base64")}`,
  ),
);
const standaloneHtml = buildBrandedHtml(project, brand, "", {
  arabic: fontData[0],
  latin: fontData[1],
  latinExt: fontData[2],
});
const outputDirectory = resolve(root, "samples/output");
await mkdir(outputDirectory, { recursive: true });
await writeFile(
  resolve(outputDirectory, "professional-proposal-demo.docx"),
  docx,
);
await writeFile(
  resolve(outputDirectory, "professional-proposal-demo.html"),
  standaloneHtml,
);

console.log(
  JSON.stringify({
    source: sourcePath,
    extractedStatus: extracted.status,
    sourcePages: profile.pageRatio,
    detectedPalette: profile.palette,
    detectedGeometryPages: layout.pages.length,
    detectedTextBlocks: layout.pages.reduce(
      (count, page) => count + page.blocks.length,
      0,
    ),
    designedPages: pageCount,
    docxBytes: docx.length,
    htmlBytes: Buffer.byteLength(standaloneHtml),
    outputs: [
      "samples/output/professional-proposal-demo.docx",
      "samples/output/professional-proposal-demo.html",
    ],
  }),
);
