function decodeMarker(marker) {
  try {
    return JSON.parse(Buffer.from(marker, "base64").toString("utf8"));
  } catch {
    return null;
  }
}

function safeNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function layoutSummary(extractedText) {
  const match = String(extractedText || "").match(
    /\[rolenegar-template-layout:([A-Za-z0-9+/=]+)\]/,
  );
  const parsed = match ? decodeMarker(match[1]) : null;
  const pages = Array.isArray(parsed?.pages) ? parsed.pages.slice(0, 12) : [];
  return pages.map((page) => {
    const width = Math.max(1, safeNumber(page.width, 1));
    const height = Math.max(1, safeNumber(page.height, 1));
    const blocks = (Array.isArray(page.blocks) ? page.blocks : [])
      .slice(0, 70)
      .map((block) => {
        const x = safeNumber(block.x);
        const y = safeNumber(block.y);
        const blockWidth = safeNumber(block.width);
        const blockHeight = safeNumber(block.height);
        return [
          Math.round((x / width) * 100),
          Math.round((y / height) * 100),
          Math.round((blockWidth / width) * 100),
          Math.round((blockHeight / height) * 100),
          Math.round(safeNumber(block.fontSize)),
          String(block.text || "")
            .replace(/[\r\n\t]+/g, " ")
            .slice(0, 88),
        ];
      })
      .filter((block) => block[5]);
    const fontSizes = blocks
      .map((block) => block[4])
      .filter((size) => size > 0);
    const sortedSizes = [...fontSizes].sort((a, b) => a - b);
    return {
      page: safeNumber(page.page, 1),
      aspect: Number((width / height).toFixed(3)),
      blockCount: (page.blocks || []).length,
      medianFontSize: sortedSizes[Math.floor(sortedSizes.length / 2)] || null,
      blocks,
      omittedBlocks: Math.max(0, (page.blocks || []).length - blocks.length),
    };
  });
}

export function prepareReferenceEvidence(extractedText, maxChars = 12_000) {
  let text = String(extractedText || "");
  const styleMatch = text.match(/\[rolenegar-template-style:(\{[^\n]*\})\]/);
  let measuredVisualStyle = null;
  if (styleMatch) {
    try {
      measuredVisualStyle = JSON.parse(styleMatch[1]);
    } catch {}
    text = text.replace(styleMatch[0], "");
  }
  const layout = layoutSummary(text);
  text = text.replace(
    /\[rolenegar-template-layout:([A-Za-z0-9+/=]+)\]/,
    "[چیدمان هندسیِ صفحات در بخش measured-layout آمده است.]",
  );
  const limit = Math.max(0, Math.min(30_000, Number(maxChars) || 0));
  return {
    text: text.trim().slice(0, limit),
    measuredVisualStyle,
    layout,
  };
}
