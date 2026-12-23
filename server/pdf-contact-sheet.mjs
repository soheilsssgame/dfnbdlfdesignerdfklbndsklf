import { createCanvas, loadImage } from "@napi-rs/canvas";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

export async function renderPdfTemplateContactSheet(
  buffer,
  startPage = 1,
  maxPages = 6,
  maxWidth = 1400,
) {
  const loadingTask = getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    isEvalSupported: false,
    verbosity: 0,
  });
  try {
    const document = await loadingTask.promise;
    if (!document.numPages || startPage < 1 || startPage > document.numPages)
      throw new Error("Template page range is out of bounds.");
    const pageCount = Math.min(
      6,
      Math.max(1, Number(maxPages) || 6),
      document.numPages - startPage + 1,
    );
    const columns = pageCount === 1 ? 1 : 2;
    const cellWidth = Math.floor(
      Math.min(1600, Math.max(600, maxWidth)) / columns,
    );
    const cellHeight = Math.round(cellWidth * 1.28) + 34;
    const rows = Math.ceil(pageCount / columns);
    const sheet = createCanvas(columns * cellWidth, rows * cellHeight);
    const sheetContext = sheet.getContext("2d");
    sheetContext.fillStyle = "#EDF0F5";
    sheetContext.fillRect(0, 0, sheet.width, sheet.height);
    const pages = [];

    for (let index = 0; index < pageCount; index++) {
      const pageNumber = startPage + index;
      const page = await document.getPage(pageNumber);
      const original = page.getViewport({ scale: 1 });
      const availableWidth = cellWidth - 30;
      const availableHeight = cellHeight - 54;
      const scale = Math.min(
        1.4,
        availableWidth / original.width,
        availableHeight / original.height,
      );
      const viewport = page.getViewport({ scale });
      const pageCanvas = createCanvas(
        Math.max(1, Math.ceil(viewport.width)),
        Math.max(1, Math.ceil(viewport.height)),
      );
      await page.render({
        canvas: pageCanvas,
        canvasContext: pageCanvas.getContext("2d"),
        viewport,
      }).promise;
      const image = await loadImage(pageCanvas.toBuffer("image/png"));
      const column = index % columns;
      const row = Math.floor(index / columns);
      const x = column * cellWidth;
      const y = row * cellHeight;
      sheetContext.fillStyle = "#FFFFFF";
      sheetContext.fillRect(x + 10, y + 10, cellWidth - 20, cellHeight - 20);
      sheetContext.fillStyle = "#596174";
      sheetContext.font = "600 13px sans-serif";
      sheetContext.fillText(`PAGE ${pageNumber}`, x + 18, y + cellHeight - 13);
      sheetContext.drawImage(
        image,
        x + Math.round((cellWidth - image.width) / 2),
        y + 16,
      );
      pages.push(pageNumber);
    }

    return {
      buffer: sheet.toBuffer("image/png"),
      width: sheet.width,
      height: sheet.height,
      pages,
      totalPages: document.numPages,
    };
  } finally {
    await loadingTask.destroy();
  }
}
