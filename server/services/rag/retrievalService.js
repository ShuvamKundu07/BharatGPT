import mongoose from "mongoose";
import DocumentChunk from "../../models/DocumentChunk.js";
import { embedQuery } from "./embeddingService.js";

const DEFAULT_VECTOR_INDEX_NAME = "document_chunks_vector_index";
const DEFAULT_TOP_K = 6;
const DEFAULT_MIN_SCORE = 0.0;

const getRetrievalConfig = () => {
    const indexName = process.env.VECTOR_SEARCH_INDEX_NAME || DEFAULT_VECTOR_INDEX_NAME;
    const rawTopK = Number(process.env.RAG_TOP_K);
    const topK = Number.isInteger(rawTopK) && rawTopK > 0 ? Math.min(rawTopK, 15) : DEFAULT_TOP_K;
    const rawMinScore = Number(process.env.RAG_MIN_SCORE);
    const minScore = Number.isFinite(rawMinScore) && rawMinScore >= 0 && rawMinScore <= 1
        ? rawMinScore
        : DEFAULT_MIN_SCORE;

    return { indexName, topK, minScore };
};

/**
 * Retrieve the most semantically relevant chunks for a user's question
 * using MongoDB Atlas Vector Search, strictly pre-filtered by authenticated
 * userId and selected documentId to prevent cross-user or cross-document leakage.
 */
export const retrieveRelevantChunks = async ({ userId, documentId, query }) => {
    const { indexName, topK, minScore } = getRetrievalConfig();
    const queryVector = await embedQuery(query);

    const userObjectId = new mongoose.Types.ObjectId(userId);
    const documentObjectId = new mongoose.Types.ObjectId(documentId);

    try {
        const results = await DocumentChunk.aggregate([
            {
                $vectorSearch: {
                    index: indexName,
                    path: "embedding",
                    queryVector,
                    numCandidates: Math.max(topK * 10, 60),
                    limit: topK,
                    filter: {
                        $and: [
                            { userId: { $eq: userObjectId } },
                            { documentId: { $eq: documentObjectId } },
                        ],
                    },
                },
            },
            {
                $project: {
                    _id: 1,
                    content: 1,
                    originalName: 1,
                    pageNumber: 1,
                    chunkIndex: 1,
                    score: { $meta: "vectorSearchScore" },
                },
            },
        ]);

        return results.filter((chunk) => (chunk.score ?? 0) >= minScore);
    } catch (error) {
        const msg = String(error?.message || "");
        if (msg.toLowerCase().includes("index") || msg.includes("$vectorSearch")) {
            throw new Error(
                `MongoDB Atlas Vector Search index "${indexName}" is missing or not ready. Please configure the vector search index on the "documentchunks" collection.`
            );
        }
        throw error;
    }
};
