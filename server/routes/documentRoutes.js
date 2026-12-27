import express from "express";
import { protect } from "../middlewares/auth.js";
import { uploadPdfMiddleware } from "../middlewares/uploadMiddleware.js";
import {
    uploadRateLimiter,
    documentChatRateLimiter,
} from "../middlewares/rateLimitMiddleware.js";
import {
    uploadDocument,
    getDocuments,
    getDocumentById,
    retryDocument,
    chatWithDocument,
    streamChatWithDocument,
    deleteDocument,
} from "../controllers/documentController.js";

const documentRouter = express.Router();

documentRouter.post("/upload", protect, uploadRateLimiter, uploadPdfMiddleware, uploadDocument);
documentRouter.get("/", protect, getDocuments);
documentRouter.get("/:documentId", protect, getDocumentById);
documentRouter.post("/:documentId/retry", protect, uploadRateLimiter, retryDocument);
documentRouter.post("/:documentId/chat", protect, documentChatRateLimiter, chatWithDocument);
documentRouter.post("/:documentId/chat/stream", protect, documentChatRateLimiter, streamChatWithDocument);
documentRouter.delete("/:documentId", protect, deleteDocument);

export default documentRouter;
