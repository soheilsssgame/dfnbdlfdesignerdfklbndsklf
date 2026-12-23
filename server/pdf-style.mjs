import { createCanvas } from "@napi-rs/canvas";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

const DEFAULTS = {
  background: "#E6F0E9",
  primary: "#214B32",
  accent: "#168A4A",
  sidebarSide: "right",
  sidebarRatio: 0.36,
  pageRatio: "A4 portrait",
};

const hex = (rgb) =>
  `#${rgb
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase()}`;
const unpack = (key) => key.match(/.{2}/g).map((part) => parseInt(part, 16));
const quantize = (value) =>
  Math.max(0, Math.min(255, Math.round(value / 8) * 8));

function paletteFromPixels(data, width, height) {
  const counts = new Map();
  const columns = Array.from({ length: Math.ceil(width / 4) }, () => 0);
  const columnSamples = Array.from({ length: columns.length }, () => 0);
  let samples = 0;
  for (let y = 0; y < height; y += 4) {
    for (let x = 0; x < width; x += 4) {
      const index = (y * width + x) * 4;
      const rgb = [data[index], data[index + 1], data[index + 2]];
      samples += 1;
      const [red, green, blue] = rgb;
      const key = rgb
        .map(quantize)
        .map((part) => part.toString(16).padStart(2, "0"))
        .join("");
      counts.set(key, (counts.get(key) || 0) + 1);
      const column = Math.floor(x / 4);
      columnSamples[column] += 1;
    }
  }

  const ranked = [...counts]
    .map(([key, count]) => ({ rgb: unpack(key), count, key }))
    .sort((a, b) => b.count - a.count);
  const background =
    ranked.find(({ rgb, count }) => {
      const lightness = rgb.reduce((sum, value) => sum + value, 0) / 3;
      const chroma = Math.max(...rgb) - Math.min(...rgb);
      return lightness > 100 && chroma >= 8 && count / samples > 0.15;
    }) ||
    ranked.find(({ rgb, count }) => {
      const lightness = rgb.reduce((sum, value) => sum + value, 0) / 3;
      return lightness > 230 && count / samples > 0.08;
    }) ||
    ranked.find(({ rgb, count }) => {
      const lightness = rgb.reduce((sum, value) => sum + value, 0) / 3;
      const chroma = Math.max(...rgb) - Math.min(...rgb);
      return lightness > 100 && chroma >= 8 && count / samples > 0.008;
    });
  const accent = ranked.find(({ rgb, count }) => {
    const lightness = rgb.reduce((sum, value) => sum + value, 0) / 3;
    const chroma = Math.max(...rgb) - Math.min(...rgb);
    return (
      chroma >= 45 &&
      lightness > 45 &&
      lightness < 235 &&
      count / samples > 0.001
    );
  });
  const primary = ranked
    .filter(({ rgb, count }) => {
      const lightness = rgb.reduce((sum, value) => sum + value, 0) / 3;
      const chroma = Math.max(...rgb) - Math.min(...rgb);
      return chroma >= 18 && lightness < 165 && count / samples > 0.0002;
    })
    .sort(
      (a, b) =>
        a.rgb.reduce((sum, value) => sum + value, 0) -
        b.rgb.reduce((sum, value) => sum + value, 0),
    )[0];

  if (background) {
    const [targetRed, targetGreen, targetBlue] = background.rgb;
    for (let y = 0; y < height; y += 4) {
      for (let x = 0; x < width; x += 4) {
        const index = (y * width + x) * 4;
        const close =
          Math.abs(data[index] - targetRed) < 22 &&
          Math.abs(data[index + 1] - targetGreen) < 22 &&
          Math.abs(data[index + 2] - targetBlue) < 22;
        if (close) columns[Math.floor(x / 4)] += 1;
      }
    }
  }

  const ratios = columns.map(
    (count, index) => count / (columnSamples[index] || 1),
  );
  const bands = [];
  for (let index = 0; index < ratios.length; index++) {
    if (ratios[index] < 0.42) continue;
    const previous = bands.at(-1);
    if (previous && index <= previous.end + 2) previous.end = index;
    else bands.push({ start: index, end: index });
  }
  const backgroundChroma = background
    ? Math.max(...background.rgb) - Math.min(...background.rgb)
    : 0;
  const candidateBand = bands.sort(
    (a, b) => b.end - b.start - (a.end - a.start),
  )[0];
  const candidateRatio = candidateBand
    ? ((candidateBand.end - candidateBand.start + 1) * 4) / width
    : 0;
  const band =
    backgroundChroma >= 8 && candidateRatio > 0.08 && candidateRatio < 0.6
      ? candidateBand
      : null;
  if (!background || (backgroundChroma < 8 && !primary && !accent)) return null;
  const sidebarRatio = band
    ? Math.max(
        0.24,
        Math.min(
          0.46,
          Math.round((((band.end - band.start + 1) * 4) / width) * 100) / 100,
        ),
      )
    : 0;
  const sidebarSide = band
    ? (band.start * 4) / width < 0.5
      ? "left"
      : "right"
    : "none";

  const palette = ranked
    .filter(({ count }) => count / samples >= 0.0025)
    .map(({ rgb }) => hex(rgb))
    .filter((color, index, colors) => {
      const values = unpack(color.slice(1));
      return (
        colors.findIndex((candidate) => {
          const other = unpack(candidate.slice(1));
          return (
            Math.sqrt(
              values.reduce(
                (sum, value, channel) => sum + (value - other[channel]) ** 2,
                0,
              ),
            ) < 36
          );
        }) === index
      );
    })
    .slice(0, 8);

  return {
    background: hex(background.rgb),
    primary: primary ? hex(primary.rgb) : DEFAULTS.primary,
    accent: accent ? hex(accent.rgb) : DEFAULTS.accent,
    palette,
    sidebarSide,
    sidebarRatio,
    layoutType: band ? "sidebar" : "single-column",
    pageRatio:
      Math.abs(width - height) / Math.max(width, height) <= 0.03
        ? "square"
        : height > width
          ? "portrait"
          : "landscape",
    source: "measured",
  };
}

export async function renderPdfTemplatePage(
  buffer,
  pageNumber = 1,
  maxWidth = 1500,
) {
  const loadingTask = getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    isEvalSupported: false,
    verbosity: 0,
  });
  try {
    const document = await loadingTask.promise;
    const resolvedPage =
      pageNumber === "last" ? document.numPages : Number(pageNumber);
    if (
      !document.numPages ||
      !Number.isInteger(resolvedPage) ||
      resolvedPage < 1 ||
      resolvedPage > document.numPages
    )
      throw new Error("Template page is out of range.");
    const page = await document.getPage(resolvedPage);
    const original = page.getViewport({ scale: 1 });
    const scale = Math.min(3, maxWidth / original.width);
    const viewport = page.getViewport({ scale });
    const canvas = createCanvas(
      Math.ceil(viewport.width),
      Math.ceil(viewport.height),
    );
    await page.render({
      canvas,
      canvasContext: canvas.getContext("2d"),
      viewport,
    }).promise;
    return {
      buffer: canvas.toBuffer("image/png"),
      width: canvas.width,
      height: canvas.height,
      page: resolvedPage,
      totalPages: document.numPages,
    };
  } finally {
    await loadingTask.destroy();
  }
}

export async function inferPdfTemplateStyle(buffer) {
  const loadingTask = getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    isEvalSupported: false,
    verbosity: 0,
  });
  try {
    const document = await loadingTask.promise;
    if (!document.numPages) return null;
    const page = await document.getPage(1);
    const original = page.getViewport({ scale: 1 });
    const scale = Math.min(
      1.5,
      1600 / Math.max(original.width, original.height),
    );
    const viewport = page.getViewport({ scale });
    const canvas = createCanvas(
      Math.ceil(viewport.width),
      Math.ceil(viewport.height),
    );
    const context = canvas.getContext("2d");
    await page.render({ canvas, canvasContext: context, viewport }).promise;
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    return paletteFromPixels(data, canvas.width, canvas.height);
  } finally {
    await loadingTask.destroy();
  }
}
