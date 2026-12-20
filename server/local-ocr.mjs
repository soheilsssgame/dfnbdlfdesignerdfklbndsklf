import { createCanvas, loadImage } from "@napi-rs/canvas";
import { createWorker, OEM } from "tesseract.js";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PAGE_LIMIT = 30;
const LANGUAGES = ["eng", "fas"];
const workers = new Map();
let inferenceQueue = Promise.resolve();
const cachePath = join(tmpdir(), "rolenegar-tesseract-cache");
const moduleRoot = fileURLToPath(new URL("../node_modules/", import.meta.url));

function languagePath(language) {
  return resolve(moduleRoot, `@tesseract.js-data/${language}/4.0.0_best_int`);
}

async function getWorker(language) {
  let pending = workers.get(language);
  if (!pending) {
    pending = createWorker(language, OEM.LSTM_ONLY, {
      langPath: languagePath(language),
      gzip: true,
      cachePath,
      logger: () => {},
    });
    workers.set(language, pending);
    pending.catch(() => workers.delete(language));
  }
  return pending;
}

function layoutFromTsv(tsv) {
  if (typeof tsv !== "string") return [];
  const rows = tsv.trim().split(/\r?\n/);
  if (rows.length < 2) return [];
  const grouped = new Map();
  for (const row of rows.slice(1)) {
    const columns = row.split("\t");
    if (columns.length < 12 || Number(columns[0]) !== 5) continue;
    const text = columns.slice(11).join("\t").trim();
    const confidence = Number(columns[10]);
    const left = Number(columns[6]);
    const top = Number(columns[7]);
    const width = Number(columns[8]);
    const height = Number(columns[9]);
    if (
      !text ||
      !Number.isFinite(left + top + width + height) ||
      width < 1 ||
      height < 1
    )
      continue;
    const key = columns.slice(1, 5).join(":");
    const block = grouped.get(key) || {
      text: [],
      x: left,
      y: top,
      right: left + width,
      bottom: top + height,
      confidence: [],
    };
    block.text.push(text);
    block.x = Math.min(block.x, left);
    block.y = Math.min(block.y, top);
    block.right = Math.max(block.right, left + width);
    block.bottom = Math.max(block.bottom, top + height);
    if (Number.isFinite(confidence)) block.confidence.push(confidence);
    grouped.set(key, block);
  }
  return [...grouped.values()]
    .map((block) => ({
      text: block.text.join(" ").slice(0, 100),
      x: block.x,
      y: block.y,
      width: block.right - block.x,
      height: block.bottom - block.y,
      confidence: block.confidence.length
        ? Math.round(
            block.confidence.reduce((sum, value) => sum + value, 0) /
              block.confidence.length,
          )
        : 0,
    }))
    .slice(0, 100);
}

async function recognizeWithLanguage(image, language) {
  const worker = await getWorker(language);
  return worker.recognize(image, {}, { blocks: true });
}

async function recognizeBest(image) {
  const candidates = [];
  for (const language of LANGUAGES) {
    try {
      const { data } = await recognizeWithLanguage(image, language);
      const words = (data.blocks || []).flatMap((block) =>
        (block.paragraphs || []).flatMap((paragraph) =>
          (paragraph.lines || []).flatMap((line) => line.words || []),
        ),
      );
      const blocks = words
        .map((word) => ({
          text: String(word.text || "").trim(),
          x: Number(word.bbox?.x0 || 0),
          y: Number(word.bbox?.y0 || 0),
          width: Math.max(
            0,
            Number(word.bbox?.x1 || 0) - Number(word.bbox?.x0 || 0),
          ),
          height: Math.max(
            0,
            Number(word.bbox?.y1 || 0) - Number(word.bbox?.y0 || 0),
          ),
          confidence: Number(word.confidence || 0),
        }))
        .filter((word) => word.text && word.width > 0 && word.height > 0);
      candidates.push({
        language,
        text: data.text.trim(),
        confidence: data.confidence,
        blocks: blocks.length ? blocks : layoutFromTsv(data.tsv),
      });
    } catch (error) {
      console.error(
        `Local ${language} OCR failed:`,
        error?.name || "unknown error",
      );
    }
  }
  candidates.sort((a, b) => b.confidence - a.confidence);
  return candidates[0] || { language: "", text: "", confidence: 0, blocks: [] };
}

async function normalizeImage(buffer) {
  const image = await loadImage(buffer);
  const scale = Math.min(3, 2600 / Math.max(image.width, image.height));
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const canvas = createCanvas(width, height);
  const context = canvas.getContext("2d");
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, width, height);
  return { buffer: canvas.toBuffer("image/png"), width, height };
}

async function recognizeImage(buffer) {
  const normalized = await normalizeImage(buffer);
  const result = await recognizeBest(normalized.buffer);
  return {
    ...result,
    pages: 1,
    layout: [
      {
        page: 1,
        width: normalized.width,
        height: normalized.height,
        blocks: result.blocks || [],
      },
    ],
  };
}

async function recognizePdf(buffer, requestedPages) {
  const loadingTask = getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    isEvalSupported: false,
    verbosity: 0,
  });
  try {
    const document = await loadingTask.promise;
    const pageCount = Math.min(document.numPages, PAGE_LIMIT);
    const pageNumbers = requestedPages
      ? [...new Set(requestedPages)].filter(
          (pageNumber) => pageNumber >= 1 && pageNumber <= pageCount,
        )
      : Array.from({ length: pageCount }, (_, index) => index + 1);
    const pages = [];
    const layout = [];
    let weightedConfidence = 0;
    let recognizedCharacters = 0;
    for (const pageNumber of pageNumbers) {
      const page = await document.getPage(pageNumber);
      const initialViewport = page.getViewport({ scale: 2.5 });
      const viewport = page.getViewport({
        scale: Math.min(
          2.5,
          2600 / Math.max(initialViewport.width, initialViewport.height),
        ),
      });
      const canvas = createCanvas(
        Math.ceil(viewport.width),
        Math.ceil(viewport.height),
      );
      const canvasContext = canvas.getContext("2d");
      await page.render({ canvas, canvasContext, viewport }).promise;
      const pageResult = await recognizeBest(canvas.toBuffer("image/png"));
      layout.push({
        page: pageNumber,
        width: canvas.width,
        height: canvas.height,
        blocks: pageResult.blocks || [],
      });
      if (!pageResult.text) continue;
      pages.push(`[صفحه ${pageNumber}]\n${pageResult.text}`);
      weightedConfidence += pageResult.confidence * pageResult.text.length;
      recognizedCharacters += pageResult.text.length;
    }
    return {
      text: pages.join("\n\n"),
      pages: pageNumbers.length,
      layout,
      pageLimitApplied: document.numPages > PAGE_LIMIT,
      confidence: recognizedCharacters
        ? Math.round(weightedConfidence / recognizedCharacters)
        : 0,
      language: "auto eng/fas",
    };
  } finally {
    await loadingTask.destroy();
  }
}

export function runLocalOCR(buffer, mediaType, pageNumbers) {
  const task = inferenceQueue.then(async () => {
    const result =
      mediaType === "application/pdf"
        ? await recognizePdf(buffer, pageNumbers)
        : await recognizeImage(buffer);
    return {
      ...result,
      pages: result.pages || 1,
      pageLimitApplied: Boolean(result.pageLimitApplied),
    };
  });
  inferenceQueue = task.catch(() => undefined);
  return task;
}

export async function closeLocalOcrWorkers() {
  await Promise.all(
    [...workers.values()].map(async (workerPromise) => {
      try {
        const worker = await workerPromise;
        await worker.terminate();
      } catch {}
    }),
  );
  workers.clear();
}
