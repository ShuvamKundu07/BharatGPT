const CHARS_PER_TOKEN = 4;

const getPositiveIntEnv = (name, fallback) => {
    const value = Number(process.env[name]);
    return Number.isInteger(value) && value > 0 ? value : fallback;
};

export const getChunkingConfig = () => {
    const chunkSizeTokens = getPositiveIntEnv("RAG_CHUNK_SIZE_TOKENS", 800);
    const rawOverlapTokens = getPositiveIntEnv("RAG_CHUNK_OVERLAP_TOKENS", 120);
    const chunkOverlapTokens = Math.min(rawOverlapTokens, Math.floor(chunkSizeTokens / 2));

    return {
        chunkSizeTokens,
        chunkOverlapTokens,
        chunkSizeChars: chunkSizeTokens * CHARS_PER_TOKEN,
        chunkOverlapChars: chunkOverlapTokens * CHARS_PER_TOKEN,
    };
};

const normalizePageText = (text) => {
    return String(text || "")
        .replace(/\r\n/g, "\n")
        .replace(/\u0000/g, "")
        .replace(/[ \t]+\n/g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .replace(/[ \t]{2,}/g, " ")
        .trim();
};

/**
 * Find a clean break point (paragraph, sentence, or word boundary) near maxEnd
 * so chunks remain readable and semantically coherent.
 */
const findSplitEnd = (text, start, targetEnd) => {
    if (targetEnd >= text.length) return text.length;

    const minEnd = start + Math.floor((targetEnd - start) * 0.6);

    const paragraphBreak = text.lastIndexOf("\n\n", targetEnd);
    if (paragraphBreak >= minEnd) return paragraphBreak;

    const lineBreak = text.lastIndexOf("\n", targetEnd);
    if (lineBreak >= minEnd) return lineBreak;

    for (let i = targetEnd; i >= minEnd; i--) {
        const ch = text[i];
        if ((ch === "." || ch === "?" || ch === "!") && (i + 1 >= text.length || /\s/.test(text[i + 1]))) {
            return i + 1;
        }
    }

    const spaceBreak = text.lastIndexOf(" ", targetEnd);
    if (spaceBreak >= minEnd) return spaceBreak;

    return targetEnd;
};

const splitTextWithOverlap = (text, chunkSizeChars, chunkOverlapChars) => {
    const cleaned = normalizePageText(text);
    if (!cleaned) return [];
    if (cleaned.length <= chunkSizeChars) return [cleaned];

    const segments = [];
    let start = 0;

    while (start < cleaned.length) {
        const rawEnd = Math.min(start + chunkSizeChars, cleaned.length);
        const end = findSplitEnd(cleaned, start, rawEnd);
        const piece = cleaned.slice(start, end).trim();

        if (piece) {
            segments.push(piece);
        }

        if (end >= cleaned.length) break;

        let nextStart = Math.max(end - chunkOverlapChars, start + 1);
        // Align overlap start to a word boundary to avoid starting mid-word
        const nextSpace = cleaned.indexOf(" ", nextStart);
        if (nextSpace !== -1 && nextSpace < end) {
            nextStart = nextSpace + 1;
        }
        start = nextStart;
    }

    return segments;
};

/**
 * Split extracted pages into overlapping chunks while keeping exact page numbers
 * and ownership metadata on every chunk.
 */
export const chunkPages = ({ pages, documentId, userId, originalName }) => {
    const { chunkSizeChars, chunkOverlapChars } = getChunkingConfig();
    const chunks = [];
    let chunkIndex = 0;

    for (const page of pages) {
        const pageChunks = splitTextWithOverlap(page.text, chunkSizeChars, chunkOverlapChars);

        for (const content of pageChunks) {
            chunks.push({
                userId,
                documentId,
                originalName,
                content,
                pageNumber: page.pageNumber,
                chunkIndex,
            });
            chunkIndex += 1;
        }
    }

    return chunks;
};
