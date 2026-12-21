import mammoth from "mammoth";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { runLocalOCR } from "./local-ocr.mjs";
import { inferPdfTemplateStyle } from "./pdf-style.mjs";

const MAX_EXTRACTED_CHARS = 24_000;
const MAX_PDF_PAGES = 30;

function formatOcrResult(result, asset) {
  const recognized = String(result.text || "")
    .trim()
    .slice(0, MAX_EXTRACTED_CHARS);
  if (!recognized) return { text: "", status: "unsupported" };
  const pages = Math.min(Number(result.pages) || 1, MAX_PDF_PAGES);
  const notes = [
    (result.truncated || result.text.length > MAX_EXTRACTED_CHARS) &&
      "متن خروجی به سقف ذخیره‌سازی بریده شده است",
    result.pageLimitApplied && "فقط ۳۰ صفحهٔ نخست فایل پردازش شده است",
  ].filter(Boolean);
  const confidence = Number.isFinite(Number(result.confidence))
    ? `؛ اطمینان تخمینی ${Math.round(result.confidence)}٪`
    : "";
  const noteText = notes.length ? ` ${notes.join("؛ ")}.` : "";
  const engine = result.engine || "Tesseract.js 7 محلی";
  const language = result.language ? `، زبان ${result.language}` : "";
  const layout =
    asset.role === "template" && Array.isArray(result.layout)
      ? result.layout.slice(0, 12).map((page) => ({
          page: page.page,
          width: page.width,
          height: page.height,
          blocks: (page.blocks || []).slice(0, 120),
        }))
      : null;
  const layoutMarker = templateLayoutMarker(layout);
  const prefix = `${layoutMarker}[متن OCR با ${engine}${language} از ${pages} صفحه استخراج شده است${confidence}؛ نتیجه ممکن است خطا داشته باشد و نیازمند بازبینی انسانی است.${noteText}]\n`;
  return {
    text: truncate(prefix + recognized),
    status: asset.role === "template" ? "template-ready" : "text-ready",
  };
}

async function runOCR(buffer, asset, pageNumbers) {
  const baseUrl = process.env.OCR_SERVICE_URL?.replace(/\/$/, "");
  const token = process.env.OCR_SHARED_TOKEN;
  if (!pageNumbers && baseUrl && token) {
    const form = new FormData();
    form.append(
      "file",
      new Blob([buffer], { type: asset.media_type }),
      asset.original_name,
    );
    try {
      const response = await fetch(`${baseUrl}/v1/ocr`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: form,
        signal: AbortSignal.timeout(300_000),
      });
      if (response.ok) {
        const result = await response.json();
        if (result.text) {
          return formatOcrResult(
            { ...result, engine: "PaddleOCR-VL 1.8" },
            asset,
          );
        }
      }
      console.warn("Paddle OCR sidecar returned no text; using local OCR.");
    } catch (error) {
      console.warn(
        "Paddle OCR sidecar unavailable; using local OCR:",
        error?.name || "unknown error",
      );
    }
  }

  try {
    return formatOcrResult(
      await runLocalOCR(buffer, asset.media_type, pageNumbers),
      asset,
    );
  } catch (error) {
    console.error("Local OCR failed:", error?.name || "unknown error");
    return { text: "", status: "failed" };
  }
}

function decodeEntities(value) {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([\da-f]+);/gi, (_, code) =>
      String.fromCodePoint(parseInt(code, 16)),
    );
}

function textFromHtml(html) {
  return decodeEntities(
    html
      .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/<br\s*\/?\s*>/gi, "\n")
      .replace(/<h1\b[^>]*>/gi, "\n# ")
      .replace(/<h2\b[^>]*>/gi, "\n## ")
      .replace(/<h3\b[^>]*>/gi, "\n### ")
      .replace(/<h[4-6]\b[^>]*>/gi, "\n#### ")
      .replace(/<li\b[^>]*>/gi, "\n- ")
      .replace(/<tr\b[^>]*>/gi, "\n")
      .replace(/<\/(?:td|th)\s*>/gi, " | ")
      .replace(/<\/(?:p|div|h[1-6]|li|tr|table|ul|ol)\s*>/gi, "\n")
      .replace(/<[^>]*>/g, "")
      .replace(/[\t\u00a0 ]+\n/g, "\n")
      .replace(/\n[\t ]+/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim(),
  );
}

function truncate(text) {
  return String(text).slice(0, MAX_EXTRACTED_CHARS);
}

function templateLayoutMarker(layout) {
  const pages = (layout || [])
    .slice(0, 12)
    .map((page) => ({
      page: Number(page.page) || 1,
      width: Number(page.width) || 0,
      height: Number(page.height) || 0,
      blocks: (page.blocks || []).slice(0, 120).map((block) => ({
        ...block,
        text: String(block.text || "").slice(0, 100),
      })),
    }))
    .filter((page) => page.width > 0 && page.height > 0 && page.blocks.length);
  return pages.length
    ? `[rolenegar-template-layout:${Buffer.from(JSON.stringify({ pages })).toString("base64")}]\n`
    : "";
}

function parsePdfLineItems(items) {
  const entries = items
    .slice(0, 5_000)
    .filter((item) => typeof item.str === "string" && item.str.trim())
    .map((item) => ({
      text: item.str.trim().normalize("NFKC"),
      x: Number(item.transform?.[4] || 0),
      width: Math.max(0, Number(item.width || 0)),
      y: Number(item.transform?.[5] || 0),
      size: Math.abs(Number(item.transform?.[0] || item.height || 10)),
    }))
    .sort((a, b) => b.y - a.y || b.x - a.x);
  const lines = [];
  for (const entry of entries) {
    let line = lines.at(-1);
    if (line && Math.abs(line.y - entry.y) > 2.5) line = null;
    if (!line) {
      line = { y: entry.y, items: [] };
      lines.push(line);
    }
    line.items.push(entry);
  }
  return lines
    .map((line) => ({
      y: line.y,
      size: Math.max(...line.items.map((item) => item.size)),
      x: Math.min(...line.items.map((item) => item.x)),
      right: Math.max(...line.items.map((item) => item.x + item.width)),
      text: line.items
        .sort((a, b) => b.x - a.x)
        .map((item) => item.text)
        .join(" ")
        .replace(/\s+/g, " ")
        .trim(),
    }))
    .sort((a, b) => b.y - a.y);
}

async function extractPdf(buffer) {
  let document;
  let loadingTask;
  try {
    loadingTask = getDocument({
      data: new Uint8Array(buffer),
      useSystemFonts: true,
      isEvalSupported: false,
      verbosity: 0,
    });
    document = await loadingTask.promise;
    const pageCount = Math.min(document.numPages, MAX_PDF_PAGES);
    const pageSummaries = [];
    const layoutPages = [];
    let scannedPages = 0;
    const pagesNeedingOcr = [];
    let characterBudget = MAX_EXTRACTED_CHARS;
    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber++) {
      const page = await document.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const rawPageText = content.items
        .filter((item) => typeof item.str === "string")
        .map((item) => item.str)
        .join("");
      const hasBrokenGlyphs = [...rawPageText].some((character) => {
        const codePoint = character.codePointAt(0);
        return (
          [0xfffd, 0xfffe, 0xffff].includes(codePoint) ||
          (codePoint >= 0xfdd0 && codePoint <= 0xfdef) ||
          (codePoint >= 0xe000 && codePoint <= 0xf8ff)
        );
      });
      const lines = parsePdfLineItems(content.items);
      if (pageNumber <= 12) {
        layoutPages.push({
          page: pageNumber,
          width: viewport.width,
          height: viewport.height,
          blocks: lines.slice(0, 100).map((line) => ({
            text: line.text,
            x: line.x,
            y: viewport.height - line.y - line.size,
            width: Math.max(0, line.right - line.x),
            height: Math.max(1, line.size),
            fontSize: line.size,
            confidence: 100,
          })),
        });
      }
      if (!lines.length) {
        scannedPages += 1;
        pagesNeedingOcr.push(pageNumber);
        continue;
      }
      if (hasBrokenGlyphs) pagesNeedingOcr.push(pageNumber);
      const fontSizes = lines.map((line) => line.size).sort((a, b) => a - b);
      const medianSize = fontSizes[Math.floor(fontSizes.length / 2)] || 10;
      const text = lines
        .map((line) => {
          if (line.size < Math.max(12, medianSize * 1.3)) return line.text;
          const center = (line.x + line.right) / 2;
          const alignment =
            Math.abs(center - viewport.width / 2) < viewport.width * 0.08
              ? "مرکز"
              : line.right > viewport.width * 0.7
                ? "سمت راست"
                : line.x < viewport.width * 0.3
                  ? "سمت چپ"
                  : "میانه صفحه";
          const vertical =
            line.y > viewport.height * 0.8
              ? "بالای صفحه"
              : line.y < viewport.height * 0.2
                ? "پایین صفحه"
                : "بدنه صفحه";
          return `## ${line.text} [قلم تقریبی ${Math.round(line.size)}pt؛ ${alignment}، ${vertical}]`;
        })
        .join("\n");
      const pageBlock = truncate(
        `[صفحه ${pageNumber}؛ اندازه تقریبی ${Math.round(viewport.width)}×${Math.round(viewport.height)} نقطه؛ ${lines.length} خط متنی]\n${text}`,
      );
      if (characterBudget <= 0) break;
      pageSummaries.push(pageBlock.slice(0, characterBudget));
      characterBudget -= pageBlock.length + 2;
      if (characterBudget <= 0) break;
    }
    return {
      text: pageSummaries.join("\n\n"),
      pages: document.numPages,
      layout: layoutPages,
      scannedPages,
      pagesNeedingOcr: pagesNeedingOcr.length,
      pagesNeedingOcrNumbers: pagesNeedingOcr,
      status: pageSummaries.length ? "text-ready" : "unsupported",
    };
  } finally {
    await loadingTask?.destroy();
  }
}

export async function extractDocxImages(buffer, limit = 3) {
  const images = [];
  await mammoth.convertToHtml(
    { buffer },
    {
      convertImage: mammoth.images.imgElement(async (image) => {
        if (
          images.length < limit &&
          ["image/png", "image/jpeg"].includes(image.contentType)
        ) {
          const data = await image.readAsBuffer();
          if (data.length > 0 && data.length <= 4 * 1024 * 1024)
            images.push({ mediaType: image.contentType, data });
        }
        return { src: "" };
      }),
    },
  );
  return images;
}

export async function extractAsset(buffer, asset) {
  if (buffer.length > 15 * 1024 * 1024)
    return { text: "", status: "unsupported" };
  const extension = asset.original_name.split(".").pop()?.toLowerCase();
  if (
    extension === "docx" ||
    asset.media_type ===
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ) {
    try {
      const result = await mammoth.convertToHtml({ buffer });
      const structure = textFromHtml(result.value);
      if (!structure) return { text: "", status: "unsupported" };
      const prefix =
        "[قالب DOCX؛ ترتیب عنوان‌ها، بندها، فهرست‌ها و جدول‌های قابل‌استخراج از فایل حفظ شده است. جزئیات صفحه‌آرایی، تصویرها و جلوه‌های دقیق ممکن است استخراج نشده باشند.]\n";
      return {
        text: truncate(prefix + structure),
        status: asset.role === "template" ? "template-ready" : "text-ready",
      };
    } catch {
      return { text: "", status: "failed" };
    }
  }
  if (extension === "pdf" || asset.media_type === "application/pdf") {
    try {
      const visualStyle =
        asset.role === "template"
          ? await inferPdfTemplateStyle(buffer).catch(() => null)
          : null;
      const stylePrefix = visualStyle
        ? `[rolenegar-template-style:${JSON.stringify(visualStyle)}]\n`
        : "";
      const withStyle = (result) => {
        const layoutPrefix = result.text.includes("[rolenegar-template-layout:")
          ? ""
          : templateLayoutMarker(result.layout);
        return {
          ...result,
          text: truncate(stylePrefix + layoutPrefix + result.text),
        };
      };
      const result = await extractPdf(buffer);
      if (!result.text) return withStyle(await runOCR(buffer, asset));
      const scanNote = result.pagesNeedingOcr
        ? await runOCR(buffer, asset, result.pagesNeedingOcrNumbers)
        : null;
      const layoutPrefix =
        asset.role === "template" ? templateLayoutMarker(result.layout) : "";
      const templateNote =
        asset.role === "template"
          ? "[قالب PDF متنی؛ عنوان‌های دارای قلم بزرگ، ترتیب خطوط و اندازه صفحه تخمین زده شده‌اند. جایگاه‌یابی دقیق، عناصر گرافیکی و صفحات اسکن‌شده ممکن است استخراج نشده باشند.]\n"
          : "";
      const pageLimitNote =
        result.pages > MAX_PDF_PAGES
          ? `[فقط ${MAX_PDF_PAGES} صفحهٔ نخست از ${result.pages} صفحه پردازش شده است.]\n`
          : "";
      const scannedPageNote =
        scanNote && !scanNote.text
          ? `[توجه: OCR برای ${result.pagesNeedingOcr} صفحهٔ خالی یا دارای نویسهٔ خراب موفق نشد.]\n`
          : "";
      const supplementalOcr = scanNote?.text
        ? `\n\n[متن تکمیلی OCR برای ${result.pagesNeedingOcr} صفحهٔ ناقص]\n${scanNote.text}`
        : "";
      return {
        text: truncate(
          stylePrefix +
            layoutPrefix +
            templateNote +
            pageLimitNote +
            scannedPageNote +
            result.text +
            supplementalOcr,
        ),
        status: asset.role === "template" ? "template-ready" : "text-ready",
      };
    } catch (error) {
      console.error(
        "PDF text extraction failed:",
        error?.message || "unknown error",
      );
      return await runOCR(buffer, asset);
    }
  }
  if (
    ["png", "jpg", "jpeg"].includes(extension) ||
    ["image/png", "image/jpeg"].includes(asset.media_type)
  ) {
    if (!["image/png", "image/jpeg"].includes(asset.media_type))
      return { text: "", status: "unsupported" };
    return await runOCR(buffer, asset);
  }
  if (
    ["html", "htm"].includes(extension) ||
    ["text/html", "application/xhtml+xml"].includes(asset.media_type)
  ) {
    try {
      const source = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
      const text = textFromHtml(source);
      return {
        text: truncate(text),
        status: text
          ? asset.role === "template"
            ? "template-ready"
            : "text-ready"
          : "unsupported",
      };
    } catch {
      return { text: "", status: "failed" };
    }
  }
  const supported =
    ["txt", "md", "csv", "json", "xml"].includes(extension) ||
    asset.media_type.startsWith("text/") ||
    ["application/json", "application/xml"].includes(asset.media_type);
  if (!supported || buffer.length > 250_000)
    return { text: "", status: "unsupported" };
  try {
    return {
      text: truncate(new TextDecoder("utf-8", { fatal: true }).decode(buffer)),
      status: "text-ready",
    };
  } catch {
    return { text: "", status: "failed" };
  }
}
