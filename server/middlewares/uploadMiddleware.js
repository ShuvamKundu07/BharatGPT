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
