import express from 'express';
import { protect } from '../middlewares/auth.js';
import { uploadImageMiddleware } from '../middlewares/uploadMiddleware.js';
import { uploadRateLimiter } from '../middlewares/rateLimitMiddleware.js';
import { imageMessageController, streamImageOcrController, streamTextMessageController, textMessageController } from '../controllers/messageController.js';

const messageRouter = express.Router()

messageRouter.post('/text', protect, textMessageController)
messageRouter.post('/text/stream', protect, streamTextMessageController)
messageRouter.post('/ocr/stream', protect, uploadRateLimiter, uploadImageMiddleware, streamImageOcrController)
messageRouter.post('/image', protect, imageMessageController)

export default messageRouter