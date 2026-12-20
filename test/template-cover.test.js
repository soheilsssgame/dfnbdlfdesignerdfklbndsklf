import assert from "node:assert/strict";
import test from "node:test";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { Packer } from "docx";
import { composeTemplateCover } from "../src/templateCover.js";
import { createWordDocument } from "../src/wordExport.js";

test("template cover keeps reference artwork and produces a valid designed DOCX cover", async () => {
  const source = createCanvas(360, 520);
  const context = source.getContext("2d");
  context.fillStyle = "#FFFFFF";
  context.fillRect(0, 0, 360, 520);
  context.fillStyle = "#09265C";
  context.fillRect(0, 0, 360, 36);
  context.fillRect(0, 440, 360, 80);
  context.fillStyle = "#0862F7";
  context.fillRect(24, 300, 150, 120);
  context.fillStyle = "#111111";
  context.font = "bold 32px Arial";
  context.fillText("OLD TEMPLATE TITLE", 28, 118);
  const imageDataUrl = source.toDataURL("image/png");
  const templateCover = await composeTemplateCover({
    imageDataUrl,
    layout: {
      pages: [
        {
          page: 1,
          width: 360,
          height: 520,
          blocks: [
            {
              text: "OLD TEMPLATE TITLE",
              x: 26,
              y: 82,
              width: 270,
              height: 44,
            },
          ],
        },
      ],
    },
    title: "پروپوزال معرفی محصول",
    subtitle: "نمونهٔ قابل بررسی",
    summary: "پیشنهاد اولیه برای معرفی یک محصول تازه.",
    brand: { primary: "#09265C", accent: "#0862F7" },
    createCanvas,
    loadImage,
  });
  assert.match(templateCover, /^data:image\/png;base64,/);
  const composed = await loadImage(templateCover);
  assert.equal(composed.width, 360);
  assert.equal(composed.height, 520);

  const document = await createWordDocument(
    {
      docTitle: "پروپوزال معرفی محصول",
      subtitle: "محتوای قابل ویرایش",
      content: "# خلاصه\nمتن سند",
    },
    "",
    "",
    {},
    null,
    templateCover,
  );
  const packageBuffer = await Packer.toBuffer(document);
  assert.equal(packageBuffer.subarray(0, 2).toString(), "PK");
  assert.ok(packageBuffer.length > 5_000, "cover artwork is embedded in DOCX");
});
