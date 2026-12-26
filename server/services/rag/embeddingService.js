import axios from "axios";

const DEFAULT_EMBEDDING_MODEL = "gemini-embedding-001";
const DEFAULT_EMBEDDING_DIMENSIONS = 768;
const MAX_BATCH_SIZE = 50;
const FULL_GEMINI_EMBEDDING_DIM = 3072;
const MAX_RETRIES = 3;

export const getEmbeddingConfig = () => {
    const model = process.env.EMBEDDING_MODEL || DEFAULT_EMBEDDING_MODEL;
    const rawDim = Number(process.env.EMBEDDING_DIMENSIONS);
    const dimensions = Number.isInteger(rawDim) && rawDim > 0 ? rawDim : DEFAULT_EMBEDDING_DIMENSIONS;
    return { model, dimensions };
};

const getGeminiApiKey = () => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
        throw new Error("GEMINI_API_KEY is not configured for embedding generation.");
    }
    return apiKey;
};

/**
 * Normalize truncated Matryoshka embeddings to unit length so cosine similarity
 * works accurately in MongoDB Atlas Vector Search.
 */
const normalizeVector = (values, dimensions) => {
    if (!Array.isArray(values) || values.length !== dimensions) {
        throw new Error(
            `Embedding dimension mismatch: expected ${dimensions}, received ${Array.isArray(values) ? values.length : "none"}.`
        );
    }

    if (dimensions >= FULL_GEMINI_EMBEDDING_DIM) {
        return values;
    }

    let sumSquares = 0;
    for (let i = 0; i < values.length; i++) {
        sumSquares += values[i] * values[i];
    }
    const norm = Math.sqrt(sumSquares);
    if (!norm) return values;

    return values.map((v) => v / norm);
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const callBatchEmbed = async ({ texts, taskType }) => {
    const apiKey = getGeminiApiKey();
    const { model, dimensions } = getEmbeddingConfig();
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:batchEmbedContents`;

    const payload = {
        requests: texts.map((text) => ({
            model: `models/${model}`,
            content: {
                parts: [{ text }],
            },
            taskType,
            outputDimensionality: dimensions,
        })),
    };

    let lastError;

    for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
        try {
            const response = await axios.post(endpoint, payload, {
                headers: {
                    "Content-Type": "application/json",
                    "x-goog-api-key": apiKey,
                },
                timeout: 45000,
            });

            const embeddings = response.data?.embeddings;
            if (!Array.isArray(embeddings) || embeddings.length !== texts.length) {
                throw new Error("Unexpected embedding response format from Gemini API.");
            }

            return embeddings.map((item) => normalizeVector(item.values, dimensions));
        } catch (error) {
            lastError = error;
            const status = error.response?.status;
            const isRetryable = status === 429 || (status >= 500 && status < 600);

            if (!isRetryable || attempt === MAX_RETRIES - 1) {
                const detail = error.response?.data?.error?.message || error.message;
                throw new Error(`Embedding generation failed: ${detail}`);
            }

            await sleep(1000 * Math.pow(2, attempt));
        }
    }

    throw lastError;
};

/**
 * Generate embeddings for document chunks in safe batches using RETRIEVAL_DOCUMENT.
 */
export const embedDocuments = async (texts) => {
    if (!Array.isArray(texts) || texts.length === 0) return [];

    const allVectors = [];

    for (let i = 0; i < texts.length; i += MAX_BATCH_SIZE) {
        const batch = texts.slice(i, i + MAX_BATCH_SIZE);
        const vectors = await callBatchEmbed({
            texts: batch,
            taskType: "RETRIEVAL_DOCUMENT",
        });
        allVectors.push(...vectors);
    }

    return allVectors;
};

/**
 * Generate a single query embedding using the exact same model and dimensions
 * with RETRIEVAL_QUERY taskType.
 */
export const embedQuery = async (queryText) => {
    const trimmed = String(queryText || "").trim();
    if (!trimmed) {
        throw new Error("Query text cannot be empty.");
    }

    const [vector] = await callBatchEmbed({
        texts: [trimmed],
        taskType: "RETRIEVAL_QUERY",
    });

    return vector;
};
