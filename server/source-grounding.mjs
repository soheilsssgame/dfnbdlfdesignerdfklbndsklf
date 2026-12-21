const STOP_WORDS = new Set(
  "از به با برای در را که این آن یا و اگر تا درباره چگونه چیست چطور کدام چه آیا هست است هستند بود شده شود می من ما شما آنها آن‌ها هر هم یک چند بدون روی میان بعد قبل پس بیشتر کمتر مورد موضوع پاسخ بگو توضیح بده کن کنه کنم لطفا لطفاً دارد دارند می‌شود شده‌اند است که را".split(
    /\s+/,
  ),
);
const PAGE_MARKER = /^\[صفحه\s+(\d+)[^\]]*\]\s*$/gm;
const MAX_CHUNK_CHARS = 1_500;
const MAX_RETURNED_CHUNKS = 6;
const MAX_EVIDENCE_CHARS = 10_000;

function normalizeText(value) {
  return String(value || "")
    .normalize("NFKC")
    .replace(/[\u064A\u0649]/g, "ی")
    .replace(/\u0643/g, "ک")
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function terms(value) {
  return (
    normalizeText(value)
      .toLocaleLowerCase("fa-IR")
      .match(/[\p{L}\p{N}]{2,}/gu)
      ?.filter((term) => !STOP_WORDS.has(term)) || []
  );
}

function stripInternalMarkers(text) {
  return String(text || "")
    .replace(/^\[rolenegar-template-layout:[A-Za-z0-9+/=]+\]\s*/gm, "")
    .replace(/^\[rolenegar-template-style:\{.*\}\]\s*/gm, "")
    .replace(
      /^\[(?:متن OCR|قالب DOCX|قالب PDF|فقط \d+ صفحه|توجه: OCR)[^\]]*\]\s*/gm,
      "",
    )
    .trim();
}

function splitLongBlock(block, limit) {
  const parts = [];
  let remaining = block.trim();
  while (remaining.length > limit) {
    let cut = remaining.lastIndexOf(" ", limit);
    if (cut < limit * 0.55) cut = limit;
    parts.push(remaining.slice(0, cut).trim());
    remaining = remaining.slice(cut).trim();
  }
  if (remaining) parts.push(remaining);
  return parts;
}

function chunkText(text, limit = MAX_CHUNK_CHARS) {
  const paragraphs = String(text || "")
    .split(/\n{1,}/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);
  const chunks = [];
  let current = "";
  for (const paragraph of paragraphs) {
    for (const part of splitLongBlock(paragraph, limit)) {
      const next = current ? `${current}\n${part}` : part;
      if (next.length > limit && current) {
        chunks.push(current);
        current = part;
      } else current = next;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function sourceChunks(asset, sourceNumber) {
  const clean = stripInternalMarkers(asset.extracted_text);
  if (!clean) return [];
  const pages = [...clean.matchAll(PAGE_MARKER)];
  const segments = [];
  if (pages.length) {
    for (let index = 0; index < pages.length; index++) {
      const match = pages[index];
      const start = match.index + match[0].length;
      const end = pages[index + 1]?.index ?? clean.length;
      const pageText = clean.slice(start, end).trim();
      for (const [partIndex, chunk] of chunkText(pageText).entries()) {
        segments.push({
          text: chunk,
          locator: `صفحهٔ ${match[1]}${partIndex ? `، بخش ${partIndex + 1}` : ""}`,
        });
      }
    }
  } else {
    for (const [index, chunk] of chunkText(clean).entries()) {
      segments.push({ text: chunk, locator: `بخش ${index + 1}` });
    }
  }
  return segments.map((segment, index) => ({
    id: `S${sourceNumber}-C${index + 1}`,
    assetId: String(asset.id),
    name: String(asset.original_name || `منبع ${sourceNumber}`).slice(0, 180),
    role: String(asset.role || "reference"),
    locator: segment.locator,
    excerpt: segment.text.slice(0, 320),
    text: segment.text,
  }));
}

function relevanceScore(queryTerms, chunkTerms) {
  if (!queryTerms.length || !chunkTerms.length) return 0;
  const frequencies = new Map();
  for (const term of chunkTerms)
    frequencies.set(term, (frequencies.get(term) || 0) + 1);
  let matched = 0;
  let frequencyScore = 0;
  for (const term of new Set(queryTerms)) {
    const count = frequencies.get(term) || 0;
    if (count) {
      matched += 1;
      frequencyScore += Math.min(count, 3);
    }
  }
  if (new Set(queryTerms).size > 1 && matched < 2) return 0;
  return matched * 3 + frequencyScore / Math.sqrt(chunkTerms.length);
}

export function retrieveEvidence(assets, question, options = {}) {
  const maxChunks = Math.max(
    1,
    Math.min(10, options.maxChunks || MAX_RETURNED_CHUNKS),
  );
  const budget = Math.max(
    1_000,
    Math.min(20_000, options.maxChars || MAX_EVIDENCE_CHARS),
  );
  const queryTerms = terms(question);
  const candidates = (assets || []).flatMap((asset, index) =>
    sourceChunks(asset, index + 1).map((chunk) => ({
      ...chunk,
      score: relevanceScore(queryTerms, terms(chunk.text)),
    })),
  );
  const ranked = candidates
    .filter((chunk) => chunk.score > 0)
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id, "en"));
  const selected = [];
  let used = 0;
  for (const chunk of ranked) {
    if (selected.length >= maxChunks || used >= budget) break;
    const allowance = Math.min(chunk.text.length, budget - used);
    if (allowance < 160 && selected.length) break;
    const text = chunk.text.slice(0, allowance);
    selected.push({ ...chunk, text });
    used += text.length;
  }
  return selected;
}

export function validateCitationIds(answer, evidence) {
  const valid = new Map(evidence.map((source) => [source.id, source]));
  const used = [];
  const text = String(answer || "").replace(/\[(S\d+-C\d+)\]/g, (match, id) => {
    const source = valid.get(id);
    if (!source) return "";
    if (!used.some((item) => item.id === id)) used.push(source);
    return match;
  });
  return { text: text.trim(), sources: used };
}

export function evidencePrompt(evidence) {
  return evidence
    .map(
      (source) =>
        `<evidence id="${source.id}" file="${source.name.replace(/[<>"&]/g, "")}" location="${source.locator}">\n${source.text}\n</evidence>`,
    )
    .join("\n\n");
}
