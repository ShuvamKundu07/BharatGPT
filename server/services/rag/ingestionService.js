import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import Document from "../../models/Document.js";
import DocumentChunk from "../../models/DocumentChunk.js";
import { getFileBuffer } from "../storage/fileStorageService.js";
import { chunkPages } from "./chunkingService.js";
import { embedDocuments } from "./embeddingService.js";
import { extractPagesFromScannedPdf } from "../ocr/ocrService.js";

const INSERT_BATCH_SIZE = 100;
const MIN_TOTAL_ALNUM_CHARS = 30;
const MIN_PAGE_ALNUM_CHARS = 40;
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
        const sparsePageNumbers = [];
        let totalAlnumChars = 0;

        for (let pageNumber = 1; pageNumber <= totalPages; pageNumber++) {
            const page = await pdfDocument.getPage(pageNumber);
            const textContent = await page.getTextContent();
            const text = extractPageText(textContent);
            const alnumLength = text.replace(/[^a-zA-Z0-9\u0900-\u097F]/g, "").length;

            if (text) {
                pages.push({ pageNumber, text, alnumLength });
                totalAlnumChars += alnumLength;
            }

            if (alnumLength < MIN_PAGE_ALNUM_CHARS) {
                sparsePageNumbers.push(pageNumber);
            }
            page.cleanup();
        }

        const isPureScannedPdf = totalAlnumChars < MIN_TOTAL_ALNUM_CHARS;
        const hasSparseImagePages = sparsePageNumbers.length > 0;

        return {
            totalPages,
            pages,
            sparsePageNumbers,
            needsOcr: isPureScannedPdf || hasSparseImagePages,
            isPureScannedPdf,
        };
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
        let { totalPages, pages, sparsePageNumbers, needsOcr, isPureScannedPdf } =
            await parsePdfBuffer(buffer);
        let ocrUsed = false;

        if (needsOcr) {
            try {
                const ocrResult = await extractPagesFromScannedPdf({ buffer, totalPages });
                if (!ocrResult.ok) {
                    // Only fail the whole document if it had no usable embedded text at all
                    if (isPureScannedPdf) {
                        throw new IngestionError(ocrResult.reason, "ocr_required");
                    }
                    console.warn(`Partial OCR skipped for ${idKey}: ${ocrResult.reason}`);
                } else {
                    const ocrByPage = new Map(ocrResult.pages.map((p) => [p.pageNumber, p.text]));

                    if (isPureScannedPdf) {
                        pages = ocrResult.pages;
                        ocrUsed = true;
                    } else {
                        // Merge: replace sparse/image-only/watermarked pages with OCR text
                        const existingByPage = new Map(pages.map((p) => [p.pageNumber, p]));
                        const merged = [];

                        for (let pageNumber = 1; pageNumber <= totalPages; pageNumber++) {
                            const existing = existingByPage.get(pageNumber);
                            const ocrText = ocrByPage.get(pageNumber);
                            const isSparse = sparsePageNumbers.includes(pageNumber);

                            if (isSparse && ocrText && (!existing || ocrText.length > existing.text.length)) {
                                merged.push({ pageNumber, text: ocrText });
                                ocrUsed = true;
                            } else if (existing) {
                                merged.push({ pageNumber, text: existing.text });
                            } else if (ocrText) {
                                merged.push({ pageNumber, text: ocrText });
                                ocrUsed = true;
                            }
                        }

                        pages = merged;
                    }
                }
            } catch (ocrError) {
                if (ocrError instanceof IngestionError) throw ocrError;
                console.error(`Scanned PDF OCR failed (${idKey}):`, ocrError.message);
                if (isPureScannedPdf) {
                    throw new IngestionError(
                        "This PDF appears to be scanned and automatic OCR failed. Please try again or upload a text-based PDF.",
                        "ocr_required"
                    );
                }
            }
        }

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
                    ocrUsed,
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
