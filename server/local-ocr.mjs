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

async function recognizeWithLanguage(image, language) {
  const worker = await getWorker(language);
  return worker.recognize(image);
}

async function recognizeBest(image) {
  const candidates = [];
  for (const language of LANGUAGES) {
    try {
      const { data } = await recognizeWithLanguage(image, language);
      candidates.push({
        language,
        text: data.text.trim(),
        confidence: data.confidence,
      });
    } catch (error) {
      console.error(
        `Local ${language} OCR failed:`,
        error?.name || "unknown error",
      );
    }
  }
  candidates.sort((a, b) => b.confidence - a.confidence);
  return candidates[0] || { language: "", text: "", confidence: 0 };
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
  return canvas.toBuffer("image/png");
}

async function recognizeImage(buffer) {
  const normalized = await normalizeImage(buffer);
  return recognizeBest(normalized);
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
      if (!pageResult.text) continue;
      pages.push(`[صفحه ${pageNumber}]\n${pageResult.text}`);
      weightedConfidence += pageResult.confidence * pageResult.text.length;
      recognizedCharacters += pageResult.text.length;
    }
    return {
      text: pages.join("\n\n"),
      pages: pageNumbers.length,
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
