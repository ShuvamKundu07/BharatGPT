import multer from "multer";
import path from "path";

// Vercel Serverless Functions enforce a hard 4.5 MB HTTP request body limit.
const DEFAULT_MAX_PDF_SIZE_MB = process.env.VERCEL ? 4 : 15;

export const getMaxPdfSizeMB = () => {
    const parsed = Number(process.env.MAX_PDF_SIZE_MB);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_MAX_PDF_SIZE_MB;
};

const MAX_PDF_BYTES = getMaxPdfSizeMB() * 1024 * 1024;
const PDF_MAGIC_HEADER = Buffer.from("%PDF-");

const storage = multer.memoryStorage();

const fileFilter = (req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    const isPdfMime = file.mimetype === "application/pdf";
    const isPdfExt = ext === ".pdf";

    if (!isPdfMime || !isPdfExt) {
        const err = new Error("Only valid PDF files (.pdf) are allowed.");
        err.statusCode = 400;
        return cb(err, false);
    }

    cb(null, true);
};

const multerUpload = multer({
    storage,
    limits: {
        fileSize: MAX_PDF_BYTES,
        files: 1,
    },
    fileFilter,
}).single("file");

/**
 * Middleware wrapper around Multer that returns structured JSON errors
 * and verifies PDF magic bytes (%PDF-) to guard against spoofed extensions.
 */
export const uploadPdfMiddleware = (req, res, next) => {
    multerUpload(req, res, (err) => {
        if (err) {
            if (err instanceof multer.MulterError) {
                if (err.code === "LIMIT_FILE_SIZE") {
                    return res.status(413).json({
                        success: false,
                        message: `File is too large. Maximum allowed size is ${getMaxPdfSizeMB()} MB.`,
                    });
                }
                return res.status(400).json({
                    success: false,
                    message: err.message || "File upload error.",
                });
            }

            return res.status(err.statusCode || 400).json({
                success: false,
                message: err.message || "Invalid file upload.",
            });
        }

        if (!req.file) {
            return res.status(400).json({
                success: false,
                message: "Please select a PDF file to upload.",
            });
        }

        const buffer = req.file.buffer;
        if (!buffer || buffer.length < 5 || !buffer.subarray(0, 5).equals(PDF_MAGIC_HEADER)) {
            return res.status(400).json({
                success: false,
                message: "The uploaded file is not a valid PDF document.",
            });
        }

        next();
    });
};

const DEFAULT_MAX_IMAGE_SIZE_MB = process.env.VERCEL ? 4 : 10;

export const getMaxImageSizeMB = () => {
    const parsed = Number(process.env.MAX_IMAGE_SIZE_MB);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_MAX_IMAGE_SIZE_MB;
};

const MAX_IMAGE_BYTES = getMaxImageSizeMB() * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Map([
    [".png", "image/png"],
    [".jpg", "image/jpeg"],
    [".jpeg", "image/jpeg"],
    [".webp", "image/webp"],
]);

const hasValidImageMagicBytes = (buffer, mimeType) => {
    if (!buffer || buffer.length < 12) return false;

    if (mimeType === "image/png") {
        const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
        return buffer.subarray(0, 8).equals(pngSig);
    }

    if (mimeType === "image/jpeg") {
        return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    }

    if (mimeType === "image/webp") {
        return (
            buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
            buffer.subarray(8, 12).toString("ascii") === "WEBP"
        );
    }

    return false;
};

const imageFileFilter = (req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    const expectedMime = ALLOWED_IMAGE_TYPES.get(ext);
    const mimeMatches =
        expectedMime &&
        (file.mimetype === expectedMime ||
            (ext === ".jpg" && file.mimetype === "image/jpg"));

    if (!mimeMatches) {
        const err = new Error("Only PNG, JPG/JPEG, and WEBP images are supported for OCR.");
        err.statusCode = 400;
        return cb(err, false);
    }

    cb(null, true);
};

const multerImageUpload = multer({
    storage,
    limits: {
        fileSize: MAX_IMAGE_BYTES,
        files: 1,
    },
    fileFilter: imageFileFilter,
}).single("image");

/**
 * Middleware for validating uploaded images (PNG/JPG/WEBP) for OCR chat.
 * Verifies extension, MIME type, size limit, and binary magic bytes.
 */
export const uploadImageMiddleware = (req, res, next) => {
    multerImageUpload(req, res, (err) => {
        if (err) {
            if (err instanceof multer.MulterError) {
                if (err.code === "LIMIT_FILE_SIZE") {
                    return res.status(413).json({
                        success: false,
                        message: `Image is too large. Maximum allowed size is ${getMaxImageSizeMB()} MB.`,
                    });
                }
                return res.status(400).json({
                    success: false,
                    message: err.message || "Image upload error.",
                });
            }

            return res.status(err.statusCode || 400).json({
                success: false,
                message: err.message || "Invalid image upload.",
            });
        }

        if (!req.file) {
            return res.status(400).json({
                success: false,
                message: "Please select an image to extract text from.",
            });
        }

        const ext = path.extname(req.file.originalname || "").toLowerCase();
        const normalizedMime = ALLOWED_IMAGE_TYPES.get(ext);

        if (!normalizedMime || !hasValidImageMagicBytes(req.file.buffer, normalizedMime)) {
            return res.status(400).json({
                success: false,
                message: "The uploaded file is not a valid PNG, JPEG, or WEBP image.",
            });
        }

        req.file.normalizedMimeType = normalizedMime;
        next();
    });
};
