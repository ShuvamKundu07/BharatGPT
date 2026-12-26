import { rateLimit } from "express-rate-limit";

const keyByUserOrIp = (req) => {
    if (req.user?._id) {
        return `user:${req.user._id.toString()}`;
    }
    return req.ip;
};

export const uploadRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: Number(process.env.UPLOAD_RATE_LIMIT_MAX) || 20,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: keyByUserOrIp,
    validate: { keyGeneratorIpFallback: false },
    message: {
        success: false,
        message: "Too many document uploads. Please wait a few minutes and try again.",
    },
});

export const documentChatRateLimiter = rateLimit({
    windowMs: 60 * 1000, // 1 minute
    max: Number(process.env.RAG_CHAT_RATE_LIMIT_MAX) || 20,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: keyByUserOrIp,
    validate: { keyGeneratorIpFallback: false },
    message: {
        success: false,
        message: "Too many document questions sent in a short time. Please slow down.",
    },
});
