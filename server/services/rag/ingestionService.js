import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import Document from "../../models/Document.js";
import DocumentChunk from "../../models/DocumentChunk.js";
import { getFileBuffer } from "../storage/fileStorageService.js";
import { chunkPages } from "./chunkingService.js";
import { embedDocuments } from "./embeddingService.js";

const INSERT_BATCH_SIZE = 100;
const MIN_TOTAL_ALNUM_CHARS = 30;
const activeIngestions = new Set();

class IngestionError extends Error {
    constructor(message, status = "failed") {
        super(message);
        this.name = "IngestionError";
        this.docStatus = status;
    }
}

/**
 * Reconstruct readable lines from PDF.js text items using Y-coordinate shifts
 * and hasEOL hints so paragraph structure is preserved per page.
 */
const extractPageText = (textContent) => {
    const items = textContent?.items || [];
    if (items.length === 0) return "";

    let output = "";
    let lastY = null;

    for (const item of items) {
        if (typeof item.str !== "string") continue;

        const currentY = Array.isArray(item.transform) ? item.transform[5] : null;
        if (lastY !== null && currentY !== null && Math.abs(currentY - lastY) > 12) {
            output += "\n\n";
        } else if (lastY !== null && currentY !== null && Math.abs(currentY - lastY) > 2) {
            output += "\n";
        } else if (output.length > 0 && !output.endsWith("\n") && !output.endsWith(" ") && item.str && !item.str.startsWith(" ")) {
            output += " ";
        }

        output += item.str;
        if (item.hasEOL) {
            output += "\n";
        }

        if (currentY !== null) {
            lastY = currentY;
        }
    }

    return output.trim();
};

const parsePdfBuffer = async (buffer) => {
    let loadingTask;
    let pdfDocument;

    try {
        loadingTask = pdfjsLib.getDocument({
            data: new Uint8Array(buffer),
            useSystemFonts: true,
            disableFontFace: true,
            isEvalSupported: false,
            verbosity: 0,
        });
        pdfDocument = await loadingTask.promise;
    } catch (error) {
        if (loadingTask && typeof loadingTask.destroy === "function") {
            try {
                await loadingTask.destroy();
            } catch {
                // ignore cleanup failure on invalid PDF
            }
        }
        const errName = error?.name || "";
        const errMsg = String(error?.message || "").toLowerCase();

        if (errName === "PasswordException" || errMsg.includes("password")) {
            throw new IngestionError(
                "This PDF is password-protected. Please unlock it and upload again.",
                "failed"
            );
        }

        throw new IngestionError(
            "This PDF appears to be corrupted or cannot be parsed.",
            "failed"
        );
    }

    try {
        const totalPages = pdfDocument.numPages || 0;
        if (totalPages === 0) {
            throw new IngestionError("This PDF contains no pages.", "failed");
        }

        const pages = [];
        let totalAlnumChars = 0;

        for (let pageNumber = 1; pageNumber <= totalPages; pageNumber++) {
            const page = await pdfDocument.getPage(pageNumber);
            const textContent = await page.getTextContent();
            const text = extractPageText(textContent);

            if (text) {
                pages.push({ pageNumber, text });
                const alnum = text.replace(/[^a-zA-Z0-9\u0900-\u097F]/g, "");
                totalAlnumChars += alnum.length;
            }
            page.cleanup();
        }

        if (totalAlnumChars < MIN_TOTAL_ALNUM_CHARS) {
            throw new IngestionError(
                "No extractable text was found in this PDF. It appears to be scanned or image-based — OCR is required before it can be indexed.",
                "ocr_required"
            );
        }

        return { totalPages, pages };
    } finally {
        if (typeof pdfDocument.cleanup === "function") {
            await pdfDocument.cleanup();
        }
        if (loadingTask && typeof loadingTask.destroy === "function") {
            await loadingTask.destroy();
        }
    }
};

export const shouldRunAsyncIngestion = () => {
    if (process.env.RAG_ASYNC_INGESTION === "true") return true;
    if (process.env.RAG_ASYNC_INGESTION === "false") return false;
    return !process.env.VERCEL;
};

/**
 * Full ingestion pipeline for a single document:
 * use provided upload buffer (avoids redundant download on serverless) or fetch from
 * persistent object storage -> extract text -> chunk -> embed -> store in MongoDB.
 * Returns the updated Document record.
 */
export const processDocument = async (documentId, options = {}) => {
    const idKey = String(documentId);
    if (activeIngestions.has(idKey)) {
        return Document.findById(documentId);
    }
    activeIngestions.add(idKey);

    try {
        const doc = await Document.findById(documentId);
        if (!doc) return null;

        doc.status = "processing";
        doc.errorMessage = null;
        await doc.save();

        const buffer = options.buffer || (await getFileBuffer({ storageKey: doc.storageKey }));
        const { totalPages, pages } = await parsePdfBuffer(buffer);

        const chunks = chunkPages({
            pages,
            documentId: doc._id,
            userId: doc.userId,
            originalName: doc.originalName,
        });

        if (chunks.length === 0) {
            throw new IngestionError(
                "This PDF did not yield any indexable text chunks. OCR may be required.",
                "ocr_required"
            );
        }

        const embeddings = await embedDocuments(chunks.map((c) => c.content));

        const chunkDocs = chunks.map((chunk, idx) => ({
            ...chunk,
            embedding: embeddings[idx],
        }));

        // Clear any previous partial/stale chunks before writing fresh ones
        await DocumentChunk.deleteMany({ documentId: doc._id });

        for (let i = 0; i < chunkDocs.length; i += INSERT_BATCH_SIZE) {
            const batch = chunkDocs.slice(i, i + INSERT_BATCH_SIZE);
            await DocumentChunk.insertMany(batch, { ordered: true });
        }

        return await Document.findByIdAndUpdate(
            doc._id,
            {
                $set: {
                    totalPages,
                    totalChunks: chunkDocs.length,
                    status: "ready",
                    errorMessage: null,
                },
            },
            { new: true }
        );
    } catch (error) {
        const docStatus = error instanceof IngestionError ? error.docStatus : "failed";
        const errorMessage = error?.message || "Failed to process the uploaded PDF.";

        console.error(`Document ingestion failed (${idKey}):`, errorMessage);

        // Clean up any partial chunks so the DB never stays half-indexed
        try {
            await DocumentChunk.deleteMany({ documentId });
        } catch (cleanupErr) {
            console.error(`Failed to clean partial chunks for ${idKey}:`, cleanupErr.message);
        }

        try {
            return await Document.findByIdAndUpdate(
                documentId,
                {
                    $set: {
                        status: docStatus,
                        errorMessage,
                        totalChunks: 0,
                    },
                },
                { new: true }
            );
        } catch (updateErr) {
            console.error(`Failed to update failure status for ${idKey}:`, updateErr.message);
            return null;
        }
    } finally {
        activeIngestions.delete(idKey);
    }
};

/**
 * Schedule ingestion asynchronously for persistent Node.js hosts.
 * On Vercel Serverless, callers should await processDocument() directly instead.
 */
export const enqueueIngestion = (documentId, options = {}) => {
    setImmediate(() => {
        processDocument(documentId, options).catch((err) => {
            console.error("Unhandled ingestion error:", err.message);
        });
    });
};
