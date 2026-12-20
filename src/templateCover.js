function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function nearestBorderColor(context, pixels, x, y, width, height) {
  const canvas = context.canvas;
  const counts = new Map();
  const addPixel = (px, py) => {
    if (px < 0 || py < 0 || px >= canvas.width || py >= canvas.height) return;
    const offset = (py * canvas.width + px) * 4;
    const red = pixels[offset];
    const green = pixels[offset + 1];
    const blue = pixels[offset + 2];
    const alpha = pixels[offset + 3];
    if (alpha < 200) return;
    const color = [red, green, blue]
      .map((channel) => Math.round(channel / 16) * 16)
      .map((channel) => clamp(channel, 0, 255));
    const key = color.map((channel) => channel.toString(16).padStart(2, "0"));
    const hex = `#${key.join("")}`;
    counts.set(hex, (counts.get(hex) || 0) + 1);
  };
  const pad = Math.max(2, Math.round(Math.min(width, height) * 0.12));
  for (let offset = 1; offset <= pad; offset++) {
    for (
      let step = 0;
      step <= width;
      step += Math.max(1, Math.floor(width / 80))
    ) {
      addPixel(Math.round(x + step), Math.round(y - offset));
      addPixel(Math.round(x + step), Math.round(y + height + offset));
    }
    for (
      let step = 0;
      step <= height;
      step += Math.max(1, Math.floor(height / 40))
    ) {
      addPixel(Math.round(x - offset), Math.round(y + step));
      addPixel(Math.round(x + width + offset), Math.round(y + step));
    }
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] || "#FFFFFF";
}

function groupTextLines(blocks) {
  const lines = [];
  for (const block of [...blocks].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const line = lines.find((candidate) => {
      const overlap =
        Math.min(candidate.y + candidate.height, block.y + block.height) -
        Math.max(candidate.y, block.y);
      return overlap >= Math.min(candidate.height, block.height) * 0.35;
    });
    if (!line) {
      lines.push({ ...block });
      continue;
    }
    const right = Math.max(line.x + line.width, block.x + block.width);
    const bottom = Math.max(line.y + line.height, block.y + block.height);
    line.x = Math.min(line.x, block.x);
    line.y = Math.min(line.y, block.y);
    line.width = right - line.x;
    line.height = bottom - line.y;
    line.confidence = Math.max(line.confidence || 0, block.confidence || 0);
  }
  return lines;
}

function wrapText(context, text, maxWidth) {
  const words = String(text || "")
    .split(/\s+/)
    .filter(Boolean);
  const lines = [];
  let line = "";
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (line && context.measureText(candidate).width > maxWidth) {
      lines.push(line);
      line = word;
    } else line = candidate;
  }
  if (line) lines.push(line);
  return lines;
}

export async function composeTemplateCover({
  imageDataUrl,
  layout,
  title,
  subtitle,
  summary,
  brand = {},
  createCanvas,
  loadImage,
}) {
  const page = layout?.pages?.[0];
  if (
    !imageDataUrl ||
    !page?.width ||
    !page?.height ||
    !Array.isArray(page.blocks) ||
    !page.blocks.length ||
    typeof createCanvas !== "function" ||
    typeof loadImage !== "function"
  )
    return "";

  const image = await loadImage(imageDataUrl);
  const canvas = createCanvas(
    image.naturalWidth || image.width,
    image.naturalHeight || image.height,
  );
  const context = canvas.getContext("2d");
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
  const scaleX = canvas.width / page.width;
  const scaleY = canvas.height / page.height;
  const blocks = page.blocks
    .filter(
      (block) =>
        block.width > 0 &&
        block.height > 0 &&
        Number(block.confidence) >= 80 &&
        Number(block.y) / page.height >= 0.52 &&
        Number(block.y) / page.height < 0.78,
    )
    .map((block) => ({
      ...block,
      x: clamp(Number(block.x) * scaleX, 0, canvas.width),
      y: clamp(Number(block.y) * scaleY, 0, canvas.height),
      width: clamp(Number(block.width) * scaleX, 1, canvas.width),
      height: clamp(Number(block.height) * scaleY, 1, canvas.height),
    }));

  const footerBlocks = page.blocks
    .filter(
      (block) =>
        Number(block.confidence) >= 80 &&
        Number(block.y) / page.height >= 0.78 &&
        block.width > 0 &&
        block.height > 0,
    )
    .map((block) => ({
      x: Number(block.x) * scaleX,
      y: Number(block.y) * scaleY,
      width: Number(block.width) * scaleX,
      height: Number(block.height) * scaleY,
    }));
  if (footerBlocks.length) {
    const x = canvas.width * 0.06;
    const y = canvas.height * 0.81;
    const width = canvas.width * 0.48;
    const height = canvas.height * 0.13;
    context.fillStyle = /^#[0-9a-f]{6}$/i.test(brand.surface || "")
      ? brand.surface
      : nearestBorderColor(context, pixels, x, y, width, height);
    context.fillRect(x, y, width, height);
  }

  for (const block of groupTextLines(blocks)) {
    const pad = Math.max(2, Math.round(block.height * 0.12));
    const x = clamp(block.x - pad, 0, canvas.width - 1);
    const y = clamp(block.y - pad, 0, canvas.height - 1);
    const width = clamp(block.width + pad * 2, 1, canvas.width - x);
    const height = clamp(block.height + pad * 2, 1, canvas.height - y);
    const fill = nearestBorderColor(context, pixels, x, y, width, height);
    context.fillStyle = fill;
    context.fillRect(x, y, width, height);
  }

  const left = canvas.width * 0.12;
  const right = canvas.width * 0.88;
  const titleWidth = right - left;
  const titleTop = canvas.height * 0.105;
  let fontSize = clamp(canvas.width * 0.073, 30, canvas.width * 0.085);
  context.direction = "rtl";
  context.textAlign = "right";
  context.textBaseline = "top";
  context.font = `700 ${fontSize}px "Vazirmatn Variable", Vazirmatn, Tahoma, Arial, sans-serif`;
  let titleLines = wrapText(context, title, titleWidth);
  const maxTitleLines = 3;
  while (titleLines.length > maxTitleLines && fontSize > canvas.width * 0.035) {
    fontSize *= 0.9;
    context.font = `700 ${fontSize}px "Vazirmatn Variable", Vazirmatn, Tahoma, Arial, sans-serif`;
    titleLines = wrapText(context, title, titleWidth);
  }
  const primary = /^#[\da-f]{6}$/i.test(brand.primary || "")
    ? brand.primary
    : "#102248";
  const accent = /^#[\da-f]{6}$/i.test(brand.accent || "")
    ? brand.accent
    : "#1769E0";
  const lineHeight = fontSize * 1.12;
  const titleHeight = titleLines.length * lineHeight;
  const subtitleText = String(subtitle || summary || "")
    .replace(/\s+/g, " ")
    .trim();
  const subtitleSize = clamp(canvas.width * 0.026, 16, canvas.width * 0.032);
  const subtitleLines = subtitleText
    ? wrapText(context, subtitleText, titleWidth).slice(0, 2)
    : [];
  const cardTop = Math.max(0, titleTop - canvas.height * 0.025);
  const cardBottom = Math.min(
    canvas.height * 0.34,
    titleTop +
      titleHeight +
      subtitleLines.length * subtitleSize * 1.45 +
      canvas.height * 0.055,
  );
  context.fillStyle = "rgba(255, 255, 255, 0.94)";
  context.fillRect(
    left - canvas.width * 0.035,
    cardTop,
    titleWidth + canvas.width * 0.07,
    cardBottom - cardTop,
  );
  context.fillStyle = accent;
  context.fillRect(
    left - canvas.width * 0.035,
    cardTop,
    Math.max(5, canvas.width * 0.008),
    cardBottom - cardTop,
  );
  titleLines.forEach((line, index) => {
    context.fillStyle =
      index === titleLines.length - 1 && titleLines.length > 1
        ? accent
        : primary;
    context.fillText(line, right, titleTop + index * lineHeight, titleWidth);
  });

  if (subtitleLines.length) {
    const subtitleTop = titleTop + titleHeight + canvas.height * 0.015;
    context.direction = "rtl";
    context.textAlign = "right";
    context.textBaseline = "top";
    context.font = `500 ${subtitleSize}px "Vazirmatn Variable", Vazirmatn, Tahoma, Arial, sans-serif`;
    context.fillStyle = "#303744";
    subtitleLines.forEach((line, index) =>
      context.fillText(
        line,
        right,
        subtitleTop + index * subtitleSize * 1.45,
        titleWidth,
      ),
    );
  }
  return canvas.toDataURL("image/png");
}
