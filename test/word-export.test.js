import test from "node:test";
import assert from "node:assert/strict";
import { createWordDocument } from "../src/wordExport.js";
import { Packer } from "docx";

test("builds a valid editable DOCX package from Persian structured content", async () => {
  const project = {
    docTitle: "گزارش فارسی",
    subtitle: "نمونهٔ خروجی قابل ویرایش",
    content:
      "# خلاصه\n\nمتن فارسی با نیم‌فاصله و RTL.\n\n| مرحله | خروجی |\n|---|---|\n| تحلیل | گزارش |\n\n## گام بعدی\n\n- بررسی نهایی",
  };
  const doc = await createWordDocument(project, "", "", {
    font: "Tahoma",
    colors: [
      { id: "primary", value: "#273975" },
      { id: "surface", value: "#EFF2FC" },
    ],
  });
  const buffer = await Packer.toBuffer(doc);
  assert.equal(
    buffer.subarray(0, 2).toString(),
    "PK",
    "DOCX is a ZIP/OOXML package",
  );
  assert.ok(
    buffer.length > 1500,
    "document contains content and package parts",
  );
});
