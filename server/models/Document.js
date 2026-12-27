import mongoose from "mongoose";

const documentSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true,
        },
        filename: {
            type: String,
            required: true,
        },
        originalName: {
            type: String,
            required: true,
            trim: true,
        },
        storageKey: {
            type: String,
            required: true,
        },
        storageFileId: {
            type: String,
            required: true,
        },
        mimeType: {
            type: String,
            required: true,
            default: "application/pdf",
        },
        fileSize: {
            type: Number,
            required: true,
        },
        totalPages: {
            type: Number,
            default: 0,
        },
        totalChunks: {
            type: Number,
            default: 0,
        },
        ocrUsed: {
            type: Boolean,
            default: false,
        },
        status: {
            type: String,
            enum: ["pending", "processing", "ready", "ocr_required", "failed"],
            default: "pending",
            index: true,
        },
        errorMessage: {
            type: String,
            default: null,
        },
    },
    { timestamps: true }
);

documentSchema.index({ userId: 1, createdAt: -1 });

const Document = mongoose.model("Document", documentSchema);

export default Document;
