import { createCanvas } from "@napi-rs/canvas";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function median(values) {
  if (!values.length) return 255;
  values.sort((a, b) => a - b);
  return values[Math.floor(values.length / 2)];
}

function samplePatchColor(data, width, height, x, y, boxWidth, boxHeight) {
  const samples = [[], [], []];
  const left = clamp(Math.floor(x), 0, width - 1);
  const right = clamp(Math.ceil(x + boxWidth), 0, width - 1);
  const top = clamp(Math.floor(y), 0, height - 1);
  const bottom = clamp(Math.ceil(y + boxHeight), 0, height - 1);
  const step = Math.max(1, Math.floor(Math.max(boxWidth, boxHeight) / 80));
  const add = (px, py) => {
    if (px < 0 || py < 0 || px >= width || py >= height) return;
    const offset = (px + py * width) * 4;
    for (let channel = 0; channel < 3; channel++)
      samples[channel].push(data[offset + channel]);
  };
  for (let px = left; px <= right; px += step) {
    add(px, top - 2);
    add(px, bottom + 2);
  }
  for (let py = top; py <= bottom; py += step) {
    add(left - 2, py);
    add(right + 2, py);
  }
  return `rgb(${samples.map(median).join(",")})`;
}

function inpaintTextBox(data, width, height, x, y, boxWidth, boxHeight) {
  const left = clamp(Math.floor(x), 0, width - 1);
  const right = clamp(Math.ceil(x + boxWidth), 0, width - 1);
  const top = clamp(Math.floor(y), 0, height - 1);
  const bottom = clamp(Math.ceil(y + boxHeight), 0, height - 1);
  const source = new Uint8ClampedArray(data);
  const sample = (px, py) => {
    const offset =
      (clamp(px, 0, width - 1) + clamp(py, 0, height - 1) * width) * 4;
    return [source[offset], source[offset + 1], source[offset + 2]];
  };
  const edgeDepth = Math.max(
    1,
    Math.min(4, Math.floor(Math.min(boxWidth, boxHeight) / 5)),
  );
  const mean = (points) => {
    const total = [0, 0, 0];
    for (const point of points)
      for (let channel = 0; channel < 3; channel++)
        total[channel] += point[channel];
    return total.map((value) => value / points.length);
  };
  const topColors = new Array(right - left + 1);
  const bottomColors = new Array(right - left + 1);
  for (let px = left; px <= right; px++) {
    topColors[px - left] = mean(
      Array.from({ length: edgeDepth }, (_, index) =>
        sample(px, top - index - 1),
      ),
    );
    bottomColors[px - left] = mean(
      Array.from({ length: edgeDepth }, (_, index) =>
        sample(px, bottom + index + 1),
      ),
    );
  }
  for (let py = top; py <= bottom; py++) {
    const verticalProgress = (py - top + 1) / (bottom - top + 2);
    const leftColor = mean(
      Array.from({ length: edgeDepth }, (_, index) =>
        sample(left - index - 1, py),
      ),
    );
    const rightColor = mean(
      Array.from({ length: edgeDepth }, (_, index) =>
        sample(right + index + 1, py),
      ),
    );
    for (let px = left; px <= right; px++) {
      const horizontalProgress = (px - left + 1) / (right - left + 2);
      const upper = topColors[px - left];
      const lower = bottomColors[px - left];
      const offset = (px + py * width) * 4;
      for (let channel = 0; channel < 3; channel++) {
        const verticalEstimate =
          upper[channel] * (1 - verticalProgress) +
          lower[channel] * verticalProgress;
        const horizontalEstimate =
          leftColor[channel] * (1 - horizontalProgress) +
          rightColor[channel] * horizontalProgress;
        data[offset + channel] = Math.round(
          verticalEstimate * 0.72 + horizontalEstimate * 0.28,
        );
      }
      data[offset + 3] = 255;
    }
  }
}

function foregroundColor(
  data,
  width,
  height,
  x,
  y,
  patchWidth,
  patchHeight,
  background,
) {
  const bg = background.match(/\d+/g).map(Number);
  const counts = new Map();
  const left = clamp(Math.floor(x), 0, width - 1);
  const right = clamp(Math.ceil(x + patchWidth), 0, width - 1);
  const top = clamp(Math.floor(y), 0, height - 1);
  const bottom = clamp(Math.ceil(y + patchHeight), 0, height - 1);
  for (let py = top; py <= bottom; py += 1) {
    for (let px = left; px <= right; px += 1) {
      const offset = (py * width + px) * 4;
      const rgb = [data[offset], data[offset + 1], data[offset + 2]];
      const distance = Math.sqrt(
        rgb.reduce(
          (sum, channel, index) => sum + (channel - bg[index]) ** 2,
          0,
        ),
      );
      if (distance < 45) continue;
      const key = rgb.map((channel) => Math.round(channel / 16) * 16).join(",");
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  }
  const candidate = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (!candidate) return "#FFFFFF";
  const rgb = candidate.split(",").map((value) => clamp(Number(value), 0, 255));
  return `#${rgb
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase()}`;
}

function gatherTextLines(items, viewport, scale) {
  const entries = items
    .filter((item) => typeof item.str === "string" && item.str.trim())
    .map((item) => {
      const [x, baseline] = viewport.convertToViewportPoint(
        item.transform?.[4] || 0,
        item.transform?.[5] || 0,
      );
      const fontSize = Math.max(
        1,
        Math.hypot(item.transform?.[0] || 0, item.transform?.[1] || 0),
      );
      const width = Math.max(1, Number(item.width || fontSize) * scale);
      return {
        text: item.str.trim().normalize("NFKC"),
        x,
        right: x + width,
        baseline,
        fontSize: fontSize * scale,
      };
    })
    .sort((a, b) =>
      Math.abs(a.baseline - b.baseline) > 3
        ? a.baseline - b.baseline
        : a.x - b.x,
    );
  const lines = [];
  for (const entry of entries) {
    let line = lines.at(-1);
    if (
      !line ||
      Math.abs(line.baseline - entry.baseline) >
        Math.max(3, entry.fontSize * 0.28)
    ) {
      line = { baseline: entry.baseline, entries: [] };
      lines.push(line);
    }
    line.entries.push(entry);
  }
  return lines.map((line) => {
    const left = Math.min(...line.entries.map((entry) => entry.x));
    const right = Math.max(...line.entries.map((entry) => entry.right));
    const fontSize = Math.max(...line.entries.map((entry) => entry.fontSize));
    const top = Math.min(
      ...line.entries.map((entry) => entry.baseline - entry.fontSize * 1.12),
    );
    const bottom = Math.max(
      ...line.entries.map((entry) => entry.baseline + entry.fontSize * 0.22),
    );
    return {
      text: line.entries
        .sort((a, b) => b.x - a.x)
        .map((entry) => entry.text)
        .join(" ")
        .replace(/\s+/g, " ")
        .trim(),
      x: left,
      y: top,
      width: right - left,
      height: bottom - top,
      fontSize,
    };
  });
}

/** Render a PDF page as clean artwork and expose normalized editable text slots. */
export async function renderPdfTemplateArtwork(
  buffer,
  requestedPage = 1,
  maxWidth = 1800,
) {
  const loadingTask = getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    isEvalSupported: false,
    verbosity: 0,
  });
  try {
    const document = await loadingTask.promise;
    const pageNumber =
      requestedPage === "last" ? document.numPages : Number(requestedPage);
    if (
      !document.numPages ||
      !Number.isInteger(pageNumber) ||
      pageNumber < 1 ||
      pageNumber > document.numPages
    )
      throw new Error("Template artwork page is out of range.");
    const page = await document.getPage(pageNumber);
    const original = page.getViewport({ scale: 1 });
    const scale = Math.min(3, Math.max(1, maxWidth / original.width));
    const viewport = page.getViewport({ scale });
    const canvas = createCanvas(
      Math.ceil(viewport.width),
      Math.ceil(viewport.height),
    );
    const context = canvas.getContext("2d");
    await page.render({ canvas, canvasContext: context, viewport }).promise;
    const lines = gatherTextLines(
      (await page.getTextContent()).items,
      viewport,
      scale,
    );
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    for (const line of lines) {
      const pad = Math.max(2, Math.round(line.fontSize * 0.12));
      const x = clamp(Math.floor(line.x - pad), 0, canvas.width - 1);
      const y = clamp(Math.floor(line.y - pad), 0, canvas.height - 1);
      const width = clamp(Math.ceil(line.width + pad * 2), 1, canvas.width - x);
      const height = clamp(
        Math.ceil(line.height + pad * 2),
        1,
        canvas.height - y,
      );
      const background = samplePatchColor(
        image.data,
        canvas.width,
        canvas.height,
        x,
        y,
        width,
        height,
      );
      inpaintTextBox(
        image.data,
        canvas.width,
        canvas.height,
        x,
        y,
        width,
        height,
      );
      line.color = foregroundColor(
        image.data,
        canvas.width,
        canvas.height,
        x,
        y,
        width,
        height,
        background,
      );
    }
    context.putImageData(image, 0, 0);
    return {
      buffer: canvas.toBuffer("image/png"),
      width: canvas.width,
      height: canvas.height,
      page: pageNumber,
      totalPages: document.numPages,
      scale,
      pageWidthPoints: original.width,
      pageHeightPoints: original.height,
      textSlots: lines.map((line) => ({
        text: line.text,
        x: Math.round((line.x / canvas.width) * 10_000) / 100,
        y: Math.round((line.y / canvas.height) * 10_000) / 100,
        width: Math.round((line.width / canvas.width) * 10_000) / 100,
        height: Math.round((line.height / canvas.height) * 10_000) / 100,
        fontSizePt: Math.round((line.fontSize / scale) * 100) / 100,
        color: line.color || "#FFFFFF",
      })),
    };
  } finally {
    await loadingTask.destroy();
  }
}
