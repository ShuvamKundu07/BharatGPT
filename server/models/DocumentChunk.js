import mongoose from "mongoose";

const documentChunkSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true,
        },
        documentId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Document",
            required: true,
            index: true,
        },
        originalName: {
            type: String,
            required: true,
        },
        content: {
            type: String,
            required: true,
        },
        embedding: {
            type: [Number],
            required: true,
        },
        pageNumber: {
            type: Number,
            required: true,
        },
        chunkIndex: {
            type: Number,
            required: true,
        },
    },
    {
        timestamps: { createdAt: true, updatedAt: false },
    }
);

documentChunkSchema.index({ userId: 1, documentId: 1, chunkIndex: 1 });

const DocumentChunk = mongoose.model("DocumentChunk", documentChunkSchema);

export default DocumentChunk;
