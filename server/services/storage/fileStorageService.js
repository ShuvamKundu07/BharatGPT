import axios from "axios";
import imagekit from "../../configs/imageKit.js";

const PDF_FOLDER = process.env.IMAGEKIT_PDF_FOLDER || "bharatgpt/documents";

/**
 * Upload a PDF buffer to ImageKit as a private file so it cannot be accessed
 * without server-side authentication and signed URLs.
 */
export const uploadFile = async ({ buffer, fileName, folder = PDF_FOLDER }) => {
    const response = await imagekit.upload({
        file: buffer,
        fileName,
        folder,
        useUniqueFileName: false,
        isPrivateFile: true,
    });

    return {
        storageKey: response.filePath,
        storageFileId: response.fileId,
        fileName: response.name,
    };
};

/**
 * Download a private PDF file from ImageKit as a Buffer using a short-lived signed URL.
 */
export const getFileBuffer = async ({ storageKey, expiresInSeconds = 300 }) => {
    const signedUrl = imagekit.url({
        path: storageKey,
        signed: true,
        expireSeconds: expiresInSeconds,
    });

    const response = await axios.get(signedUrl, {
        responseType: "arraybuffer",
        timeout: 30000,
    });

    return Buffer.from(response.data);
};

/**
 * Delete a stored file from ImageKit. Tolerates already-deleted files so cleanup stays idempotent.
 */
export const deleteFile = async ({ storageFileId }) => {
    if (!storageFileId) return;

    try {
        await imagekit.deleteFile(storageFileId);
    } catch (error) {
        const message = String(error?.message || "").toLowerCase();
        if (error?.help === "not_found" || message.includes("not found") || message.includes("does not exist")) {
            return;
        }
        throw error;
    }
};
