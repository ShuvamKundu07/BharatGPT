import crypto from "crypto";
import path from "path";
import mongoose from "mongoose";
import Document from "../models/Document.js";
import DocumentChunk from "../models/DocumentChunk.js";
import Chat from "../models/Chat.js";
import User from "../models/User.js";
import { uploadFile, deleteFile } from "../services/storage/fileStorageService.js";
import {
    enqueueIngestion,
    processDocument,
    shouldRunAsyncIngestion,
} from "../services/rag/ingestionService.js";
import { retrieveRelevantChunks } from "../services/rag/retrievalService.js";
import { generateGroundedAnswer, streamGroundedAnswer } from "../services/rag/ragService.js";

const MAX_QUESTION_LENGTH = 2000;

const sanitizeDocument = (doc) => ({
    _id: doc._id,
    filename: doc.filename,
    originalName: doc.originalName,
    mimeType: doc.mimeType,
    fileSize: doc.fileSize,
    totalPages: doc.totalPages,
    totalChunks: doc.totalChunks,
    ocrUsed: Boolean(doc.ocrUsed),
    status: doc.status,
    errorMessage: doc.errorMessage,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
});

const sanitizeOriginalFilename = (name) => {
    const base = path.basename(String(name || "document.pdf"));
    return base.replace(/[\r\n<>:"/\\|?*\x00-\x1f]/g, "_").trim() || "document.pdf";
};

const isValidObjectId = (id) => mongoose.Types.ObjectId.isValid(id);

/**
 * POST /api/documents/upload
 * Stores the validated PDF in private ImageKit storage, saves metadata in MongoDB,
 * and triggers asynchronous ingestion.
 */
export const uploadDocument = async (req, res) => {
    let uploadedStorageFileId = null;

    try {
        const userId = req.user._id;
        const file = req.file;
        const originalName = sanitizeOriginalFilename(file.originalname);
        const uniqueFilename = `${userId}_${crypto.randomUUID()}.pdf`;

        const stored = await uploadFile({
            buffer: file.buffer,
            fileName: uniqueFilename,
        });
        uploadedStorageFileId = stored.storageFileId;

        const doc = await Document.create({
            userId,
            filename: stored.fileName,
            originalName,
            storageKey: stored.storageKey,
            storageFileId: stored.storageFileId,
            mimeType: "application/pdf",
            fileSize: file.size,
            status: "pending",
        });

        if (shouldRunAsyncIngestion()) {
            enqueueIngestion(doc._id, { buffer: file.buffer });

            return res.status(202).json({
                success: true,
                message: "PDF uploaded successfully. Processing has started.",
                document: sanitizeDocument(doc),
            });
        }

        // On Vercel Serverless, background tasks freeze after the HTTP response returns,
        // so ingestion runs inline using the in-memory upload buffer to skip re-downloading.
        const processedDoc = (await processDocument(doc._id, { buffer: file.buffer })) || doc;
        const message =
            processedDoc.status === "ready"
                ? "PDF uploaded and indexed successfully."
                : processedDoc.errorMessage || "PDF uploaded, but processing did not complete.";

        return res.status(201).json({
            success: true,
            message,
            document: sanitizeDocument(processedDoc),
        });
    } catch (error) {
        if (uploadedStorageFileId) {
            try {
                await deleteFile({ storageFileId: uploadedStorageFileId });
            } catch (cleanupErr) {
                console.error("Failed to roll back uploaded PDF from storage:", cleanupErr.message);
            }
        }

        console.error("Document upload error:", error.message);
        return res.status(500).json({
            success: false,
            message: error.message || "Failed to upload PDF document.",
        });
    }
};

/**
 * GET /api/documents
 * Lists all documents owned by the authenticated user.
 */
export const getDocuments = async (req, res) => {
    try {
        const documents = await Document.find({ userId: req.user._id })
            .sort({ createdAt: -1 })
            .select("-storageKey -storageFileId");

        return res.json({
            success: true,
            documents: documents.map(sanitizeDocument),
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message || "Failed to fetch documents.",
        });
    }
};

/**
 * GET /api/documents/:documentId
 * Retrieves metadata and processing status for a document owned by the user.
 */
export const getDocumentById = async (req, res) => {
    try {
        const { documentId } = req.params;
        if (!isValidObjectId(documentId)) {
            return res.status(400).json({ success: false, message: "Invalid document ID." });
        }

        const doc = await Document.findOne({ _id: documentId, userId: req.user._id });
        if (!doc) {
            return res.status(404).json({ success: false, message: "Document not found." });
        }

        return res.json({
            success: true,
            document: sanitizeDocument(doc),
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message || "Failed to retrieve document status.",
        });
    }
};

/**
 * POST /api/documents/:documentId/retry
 * Re-queues ingestion for a failed document owned by the user.
 */
export const retryDocument = async (req, res) => {
    try {
        const { documentId } = req.params;
        if (!isValidObjectId(documentId)) {
            return res.status(400).json({ success: false, message: "Invalid document ID." });
        }

        const doc = await Document.findOne({ _id: documentId, userId: req.user._id });
        if (!doc) {
            return res.status(404).json({ success: false, message: "Document not found." });
        }

        if (doc.status === "processing") {
            return res.status(409).json({
                success: false,
                message: "Document is already being processed.",
            });
        }

        if (doc.status === "ocr_required") {
            return res.status(400).json({
                success: false,
                message: "This PDF appears to be scanned and requires OCR before it can be indexed.",
            });
        }

        doc.status = "pending";
        doc.errorMessage = null;
        await doc.save();

        if (shouldRunAsyncIngestion()) {
            enqueueIngestion(doc._id);

            return res.status(202).json({
                success: true,
                message: "Document reprocessing started.",
                document: sanitizeDocument(doc),
            });
        }

        const processedDoc = (await processDocument(doc._id)) || doc;
        const message =
            processedDoc.status === "ready"
                ? "Document reprocessed and ready for questions."
                : processedDoc.errorMessage || "Document reprocessing did not complete.";

        return res.status(200).json({
            success: true,
            message,
            document: sanitizeDocument(processedDoc),
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message || "Failed to retry document processing.",
        });
    }
};

/**
 * POST /api/documents/:documentId/chat
 * Runs vector retrieval + grounded Groq LLM generation for a ready PDF.
 * Costs 1 credit (matching normal text chat) and optionally saves the exchange to Chat history.
 */
export const chatWithDocument = async (req, res) => {
    try {
        const userId = req.user._id;
        const { documentId } = req.params;
        const rawQuestion = req.body?.question ?? req.body?.prompt;
        const chatId = req.body?.chatId;

        if (!isValidObjectId(documentId)) {
            return res.status(400).json({ success: false, message: "Invalid document ID." });
        }

        const question = String(rawQuestion || "").trim();
        if (!question) {
            return res.status(400).json({ success: false, message: "Please enter a question." });
        }

        if (question.length > MAX_QUESTION_LENGTH) {
            return res.status(400).json({
                success: false,
                message: `Question is too long. Maximum length is ${MAX_QUESTION_LENGTH} characters.`,
            });
        }

        if (req.user.credits < 1) {
            return res.status(402).json({
                success: false,
                message: "You don't have enough credits to use this feature",
            });
        }

        const doc = await Document.findOne({ _id: documentId, userId });
        if (!doc) {
            return res.status(404).json({ success: false, message: "Document not found." });
        }

        if (doc.status === "ocr_required") {
            return res.status(422).json({
                success: false,
                message: "This PDF appears to be scanned with no extractable text. OCR is required.",
            });
        }

        if (doc.status !== "ready") {
            return res.status(409).json({
                success: false,
                message: `Document is not ready for chat yet (current status: ${doc.status}).`,
            });
        }

        let chat = null;
        if (chatId) {
            if (!isValidObjectId(chatId)) {
                return res.status(400).json({ success: false, message: "Invalid chat ID." });
            }
            chat = await Chat.findOne({ _id: chatId, userId });
            if (!chat) {
                return res.status(404).json({ success: false, message: "Chat session not found." });
            }
        }

        // Retrieve document-specific conversation history for follow-up continuity
        const docHistory = chat
            ? chat.messages.filter(
                  (m) => m.documentId && String(m.documentId) === String(doc._id)
              )
            : [];

        const chunks = await retrieveRelevantChunks({
            userId,
            documentId: doc._id,
            query: question,
        });

        const { answer, sources } = await generateGroundedAnswer({
            question,
            filename: doc.originalName,
            chunks,
            conversationHistory: docHistory,
        });

        const now = Date.now();
        const reply = {
            role: "assistant",
            content: answer,
            timestamp: now,
            isImage: false,
            documentId: doc._id,
            sources,
        };

        // Atomically deduct credit only if user still has >= 1 credit
        const creditUpdate = await User.updateOne(
            { _id: userId, credits: { $gte: 1 } },
            { $inc: { credits: -1 } }
        );

        if (creditUpdate.modifiedCount === 0) {
            return res.status(402).json({
                success: false,
                message: "You don't have enough credits to use this feature",
            });
        }

        if (chat) {
            chat.messages.push({
                role: "user",
                content: question,
                timestamp: now,
                isImage: false,
                documentId: doc._id,
            });
            chat.messages.push(reply);
            await chat.save();
        }

        return res.json({
            success: true,
            reply,
            sources,
            document: {
                _id: doc._id,
                originalName: doc.originalName,
            },
        });
    } catch (error) {
        console.error("Document chat error:", error.message);
        const statusCode = error?.status === 429 ? 429 : 500;
        return res.status(statusCode).json({
            success: false,
            message:
                error?.status === 429
                    ? "AI is busy. Please wait a few seconds and try again."
                    : error.message || "Failed to generate answer from document.",
        });
    }
};

/**
 * DELETE /api/documents/:documentId
 * Removes the document metadata, all vector chunks, and the stored PDF file.
 */
export const deleteDocument = async (req, res) => {
    try {
        const { documentId } = req.params;
        if (!isValidObjectId(documentId)) {
            return res.status(400).json({ success: false, message: "Invalid document ID." });
        }

        const doc = await Document.findOne({ _id: documentId, userId: req.user._id });
        if (!doc) {
            return res.status(404).json({ success: false, message: "Document not found." });
        }

        await DocumentChunk.deleteMany({ documentId: doc._id, userId: req.user._id });

        let storageWarning = null;
        try {
            await deleteFile({ storageFileId: doc.storageFileId });
        } catch (storageError) {
            console.error("Failed to delete stored PDF from ImageKit:", storageError.message);
            storageWarning = "Document removed from index, but remote file cleanup encountered an error.";
        }

        await Document.deleteOne({ _id: doc._id, userId: req.user._id });

        return res.json({
            success: true,
            message: storageWarning || "Document deleted successfully.",
        });
    } catch (error) {
        console.error("Delete document error:", error.message);
        return res.status(500).json({
            success: false,
            message: error.message || "Failed to delete document.",
        });
    }
};

/**
 * POST /api/documents/:documentId/chat/stream
 * Streams grounded RAG answer tokens in real time via SSE while keeping
 * strict ownership filtering, credit deduction, and verified page citations.
 */
export const streamChatWithDocument = async (req, res) => {
    try {
        const userId = req.user._id;
        const { documentId } = req.params;
        const rawQuestion = req.body?.question ?? req.body?.prompt;
        const chatId = req.body?.chatId;

        if (!isValidObjectId(documentId)) {
            return res.status(400).json({ success: false, message: "Invalid document ID." });
        }

        const question = String(rawQuestion || "").trim();
        if (!question) {
            return res.status(400).json({ success: false, message: "Please enter a question." });
        }

        if (question.length > MAX_QUESTION_LENGTH) {
            return res.status(400).json({
                success: false,
                message: `Question is too long. Maximum length is ${MAX_QUESTION_LENGTH} characters.`,
            });
        }

        if (req.user.credits < 1) {
            return res.status(402).json({
                success: false,
                message: "You don't have enough credits to use this feature",
            });
        }

        const doc = await Document.findOne({ _id: documentId, userId });
        if (!doc) {
            return res.status(404).json({ success: false, message: "Document not found." });
        }

        if (doc.status === "ocr_required") {
            return res.status(422).json({
                success: false,
                message: "This PDF appears to be scanned with no extractable text. OCR is required.",
            });
        }

        if (doc.status !== "ready") {
            return res.status(409).json({
                success: false,
                message: `Document is not ready for chat yet (current status: ${doc.status}).`,
            });
        }

        let chat = null;
        if (chatId) {
            if (!isValidObjectId(chatId)) {
                return res.status(400).json({ success: false, message: "Invalid chat ID." });
            }
            chat = await Chat.findOne({ _id: chatId, userId });
            if (!chat) {
                return res.status(404).json({ success: false, message: "Chat session not found." });
            }
        }

        const docHistory = chat
            ? chat.messages.filter(
                  (m) => m.documentId && String(m.documentId) === String(doc._id)
              )
            : [];

        // Set SSE headers before retrieval/generation so connection opens promptly
        res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
        res.setHeader("Cache-Control", "no-cache, no-transform");
        res.setHeader("Connection", "keep-alive");
        res.setHeader("X-Accel-Buffering", "no");
        res.flushHeaders?.();

        let clientClosed = false;
        res.on("close", () => {
            if (!res.writableEnded) {
                clientClosed = true;
            }
        });

        const sendEvent = (payload) => {
            if (clientClosed || res.writableEnded) return;
            res.write(`data: ${JSON.stringify(payload)}\n\n`);
        };

        const chunks = await retrieveRelevantChunks({
            userId,
            documentId: doc._id,
            query: question,
        });

        const { answer, sources } = await streamGroundedAnswer({
            question,
            filename: doc.originalName,
            chunks,
            conversationHistory: docHistory,
            shouldStop: () => clientClosed,
            onToken: (delta) => sendEvent({ type: "delta", text: delta }),
        });

        if (clientClosed) {
            return res.end();
        }

        const now = Date.now();
        const reply = {
            role: "assistant",
            content: answer,
            timestamp: now,
            isImage: false,
            documentId: doc._id,
            sources,
        };

        const creditUpdate = await User.updateOne(
            { _id: userId, credits: { $gte: 1 } },
            { $inc: { credits: -1 } }
        );

        if (creditUpdate.modifiedCount === 0) {
            sendEvent({ type: "error", message: "You don't have enough credits to use this feature" });
            return res.end();
        }

        if (chat) {
            chat.messages.push({
                role: "user",
                content: question,
                timestamp: now,
                isImage: false,
                documentId: doc._id,
            });
            chat.messages.push(reply);
            await chat.save();
        }

        sendEvent({
            type: "done",
            reply,
            sources,
            document: {
                _id: doc._id,
                originalName: doc.originalName,
            },
        });
        return res.end();
    } catch (error) {
        console.error("Stream document chat error:", error.message);
        const msg =
            error?.status === 429
                ? "AI is busy. Please wait a few seconds and try again."
                : error.message || "Failed to generate answer from document.";
        if (!res.headersSent) {
            const statusCode = error?.status === 429 ? 429 : 500;
            return res.status(statusCode).json({ success: false, message: msg });
        }
        if (!res.writableEnded) {
            res.write(`data: ${JSON.stringify({ type: "error", message: msg })}\n\n`);
            return res.end();
        }
    }
};
