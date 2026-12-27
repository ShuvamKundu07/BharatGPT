import axios from "axios"
import crypto from "crypto"
import Chat from "../models/Chat.js"
import User from "../models/User.js"
import imagekit from "../configs/imageKit.js"
import openai from "../configs/openai.js"
import { buildImageOcrMessages } from "../services/ocr/ocrService.js"


// Text-based AI Chat Message Controller

export const textMessageController = async(req, res) => {
    try {
        const userId = req.user._id;
        const { chatId, prompt } = req.body;

        // 1. Check credits
        if (req.user.credits < 1) {
            return res.json({ success: false, message: "You don't have enough credits to use this feature" });
        }

        // 2. Find Chat
        const chat = await Chat.findOne({ userId, _id: chatId });
        if (!chat) {
            return res.json({ success: false, message: "Chat session not found" });
        }

        // 3. Push user message locally
        chat.messages.push({ role: "user", content: prompt, timestamp: Date.now(), isImage: false });

        // 4. BULLETPROOF OAI MAPPING: Ensure roles are strictly user/assistant/system 
        // and content is explicitly cast to a clean string. Skip any corrupted items.
        const cleanMessages = chat.messages
            .filter(m => m.role && m.content)
            .map(m => ({
                role: m.role === "user" ? "user" : "assistant", 
                content: String(m.content)
            }));

        // 5. Fetch from OpenAI
        const response = await openai.chat.completions.create({
            model: "gemini-2.5-flash",
            messages: cleanMessages,
        });

        // 6. Structure response safely
        const aiMessage = response.choices[0].message;
        const reply = {
            role: aiMessage.role || "assistant",
            content: aiMessage.content || "",
            timestamp: Date.now(),
            isImage: false
        };

        // 7. Push response to database array
        chat.messages.push(reply);
        
        // 8. Execute all database writes FIRST
        await chat.save();
        await User.updateOne({ _id: userId }, { $inc: { credits: -1 } }); 

        // 9. Send response to frontend ONLY after DB writes succeed flawlessly!
        return res.json({ success: true, reply });

    } catch (error) {
        console.error("Text Controller Absolute Failure:", error.message);
        return res.json({ success: false, message: error.message });
    }
}

// Streaming Text-based AI Chat Message Controller (SSE)
export const streamTextMessageController = async (req, res) => {
    const userId = req.user._id;
    const { chatId, prompt } = req.body;

    try {
        if (!prompt || !String(prompt).trim()) {
            return res.status(400).json({ success: false, message: "Prompt cannot be empty" });
        }

        if (req.user.credits < 1) {
            return res.status(402).json({ success: false, message: "You don't have enough credits to use this feature" });
        }

        const chat = await Chat.findOne({ userId, _id: chatId });
        if (!chat) {
            return res.status(404).json({ success: false, message: "Chat session not found" });
        }

        const cleanPrompt = String(prompt).trim();
        const userMessage = { role: "user", content: cleanPrompt, timestamp: Date.now(), isImage: false };

        const cleanMessages = [...chat.messages, userMessage]
            .filter(m => m.role && m.content)
            .map(m => ({
                role: m.role === "user" ? "user" : "assistant",
                content: String(m.content)
            }));

        // Configure SSE headers for real-time streaming (Vercel & Nginx compatible)
        res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
        res.setHeader("Cache-Control", "no-cache, no-transform");
        res.setHeader("Connection", "keep-alive");
        res.setHeader("X-Accel-Buffering", "no");
        res.flushHeaders?.();

        let clientClosed = false;
        res.on("close", () => {
            if (!res.writableEnded) {
                clientClosed = true;
            }
        });

        const sendEvent = (payload) => {
            if (clientClosed || res.writableEnded) return;
            res.write(`data: ${JSON.stringify(payload)}\n\n`);
        };

        const stream = await openai.chat.completions.create({
            model: "gemini-2.5-flash",
            messages: cleanMessages,
            stream: true,
        });

        let fullText = "";

        for await (const chunk of stream) {
            if (clientClosed) break;
            const delta = chunk.choices?.[0]?.delta?.content || "";
            if (delta) {
                fullText += delta;
                sendEvent({ type: "delta", text: delta });
            }
        }

        if (clientClosed) {
            return res.end();
        }

        const finalContent = fullText.trim();
        if (!finalContent) {
            sendEvent({ type: "error", message: "Received an empty response from the AI model." });
            return res.end();
        }

        const reply = {
            role: "assistant",
            content: finalContent,
            timestamp: Date.now(),
            isImage: false
        };

        const creditUpdate = await User.updateOne(
            { _id: userId, credits: { $gte: 1 } },
            { $inc: { credits: -1 } }
        );

        if (creditUpdate.modifiedCount === 0) {
            sendEvent({ type: "error", message: "You don't have enough credits to use this feature" });
            return res.end();
        }

        chat.messages.push(userMessage);
        chat.messages.push(reply);
        await chat.save();

        sendEvent({ type: "done", reply });
        return res.end();
    } catch (error) {
        console.error("Stream Text Controller Failure:", error.message);
        if (!res.headersSent) {
            return res.status(500).json({ success: false, message: error.message });
        }
        if (!res.writableEnded) {
            res.write(`data: ${JSON.stringify({ type: "error", message: error.message || "Streaming failed." })}\n\n`);
            return res.end();
        }
    }
}


const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const fetchGeneratedImage = async (generatedImageUrl, maxWaitMs = 50000) => {
    const startedAt = Date.now();
    const maxAttempts = 4;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        const remainingMs = maxWaitMs - (Date.now() - startedAt);
        if (remainingMs <= 1000) break;

        const response = await axios.get(generatedImageUrl, {
            responseType: "arraybuffer",
            timeout: Math.min(25000, remainingMs),
        });

        const contentType = String(response.headers["content-type"] || "").toLowerCase();
        const isIntermediate =
            String(response.headers["is-intermediate-response"] || "").toLowerCase() === "true";

        if (!isIntermediate && contentType.startsWith("image/") && response.data?.byteLength > 0) {
            return {
                buffer: Buffer.from(response.data),
                contentType: contentType.split(";")[0].trim(),
            };
        }

        // ImageKit caches intermediate "being prepared" responses for s-maxage=10s
        if (attempt < maxAttempts) {
            const waitMs = Math.min(11000, maxWaitMs - (Date.now() - startedAt) - 1000);
            if (waitMs <= 0) break;
            await sleep(waitMs);
        }
    }

    throw new Error("Image is taking longer than expected to generate. Please try again in a few seconds.");
};

// Image Generation Message Controller 
export const imageMessageController = async (req, res) => {
    try {
        const userId = req.user._id;

        // 1. Check credits
        if (req.user.credits < 2) {
            return res.json({ success: false, message: "You don't have enough credits to use this feature" });
        }
        const { prompt, chatId, isPublished } = req.body;

        // 2. Find Chat
        const chat = await Chat.findOne({ userId, _id: chatId });
        if (!chat) {
            return res.json({ success: false, message: "Chat session not found" });
        }

        // 3. Push user message locally
        chat.messages.push({
            role: "user",
            content: prompt,
            timestamp: Date.now(),
            isImage: false
        });

        // 4. Encode prompt & construct generation URL
        const encodedPrompt = encodeURIComponent(prompt);
        const timestamp = Date.now();
        const generatedImageUrl = `${process.env.IMAGEKIT_URL_ENDPOINT}/ik-genimg-prompt-${encodedPrompt}/bharatgpt/${timestamp}.png?tr=w-800,h-800`;

        // 5. Fetch real generated image (polling past ImageKit's intermediate "being prepared" response)
        const { buffer: imageBuffer, contentType } = await fetchGeneratedImage(generatedImageUrl);

        // 6. Convert real image bytes to Base64 using actual MIME type
        const ext = contentType === "image/jpeg" ? "jpg" : contentType === "image/webp" ? "webp" : "png";
        const base64Image = `data:${contentType};base64,${imageBuffer.toString('base64')}`;

        // 7. Upload to ImageKit Media Library
        const uploadResponse = await imagekit.upload({
            file: base64Image,
            fileName: `${timestamp}.${ext}`,
            folder: "bharatgpt"
        });

        const reply = {
            role: 'assistant',
            content: uploadResponse.url,
            timestamp: Date.now(),
            isImage: true,
            isPublished
        };

        // 8. PUSH & SAVE TO DATABASE FIRST!
        chat.messages.push(reply);
        await chat.save();
        await User.updateOne({ _id: userId }, { $inc: { credits: -2 } });

        // 9. Now safely respond to the frontend
        return res.json({ success: true, reply });

    } catch (error) {
        console.error("Image Controller Failure:", error.message);
        if (error.status === 429) {
            return res.json({
                success: false,
                message: "AI is busy. Please wait a few seconds."
            });
        }
        return res.json({ success: false, message: error.message });
    }
}

// Streaming Image OCR + Visual Q&A Controller (SSE using Gemini Vision)
export const streamImageOcrController = async (req, res) => {
    const userId = req.user._id;
    const { chatId, prompt } = req.body;

    try {
        if (req.user.credits < 1) {
            return res.status(402).json({
                success: false,
                message: "You don't have enough credits to use this feature",
            });
        }

        const chat = await Chat.findOne({ userId, _id: chatId });
        if (!chat) {
            return res.status(404).json({
                success: false,
                message: "Chat session not found",
            });
        }

        const file = req.file;
        const mimeType = file.normalizedMimeType || file.mimetype || "image/png";
        const ext = mimeType === "image/jpeg" ? "jpg" : mimeType === "image/webp" ? "webp" : "png";
        const base64Data = file.buffer.toString("base64");
        const cleanPrompt =
            String(prompt || "").trim() ||
            "Extract all text from this image and explain or summarize it clearly.";

        // Store image thumbnail in ImageKit so chat history continues rendering it
        let attachmentUrl = null;
        try {
            const uploadRes = await imagekit.upload({
                file: `data:${mimeType};base64,${base64Data}`,
                fileName: `ocr_${userId}_${crypto.randomUUID()}.${ext}`,
                folder: process.env.IMAGEKIT_OCR_FOLDER || "bharatgpt/ocr",
            });
            attachmentUrl = uploadRes.url;
        } catch (uploadErr) {
            console.error("OCR thumbnail upload failed:", uploadErr.message);
        }

        const visionMessages = buildImageOcrMessages({
            prompt: cleanPrompt,
            mimeType,
            base64Data,
        });

        // Open SSE stream
        res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
        res.setHeader("Cache-Control", "no-cache, no-transform");
        res.setHeader("Connection", "keep-alive");
        res.setHeader("X-Accel-Buffering", "no");
        res.flushHeaders?.();

        let clientClosed = false;
        res.on("close", () => {
            if (!res.writableEnded) {
                clientClosed = true;
            }
        });

        const sendEvent = (payload) => {
            if (clientClosed || res.writableEnded) return;
            res.write(`data: ${JSON.stringify(payload)}\n\n`);
        };

        const stream = await openai.chat.completions.create({
            model: process.env.OCR_MODEL || "gemini-2.5-flash",
            messages: visionMessages,
            stream: true,
        });

        let fullText = "";
        for await (const chunk of stream) {
            if (clientClosed) break;
            const delta = chunk.choices?.[0]?.delta?.content || "";
            if (delta) {
                fullText += delta;
                sendEvent({ type: "delta", text: delta });
            }
        }

        if (clientClosed) {
            return res.end();
        }

        const finalContent = fullText.trim();
        if (!finalContent) {
            sendEvent({ type: "error", message: "Could not extract a response from this image." });
            return res.end();
        }

        const now = Date.now();
        const userMessage = {
            role: "user",
            content: cleanPrompt,
            timestamp: now,
            isImage: false,
            ...(attachmentUrl ? { attachmentUrl, attachmentType: mimeType } : {}),
        };

        const reply = {
            role: "assistant",
            content: finalContent,
            timestamp: now,
            isImage: false,
        };

        const creditUpdate = await User.updateOne(
            { _id: userId, credits: { $gte: 1 } },
            { $inc: { credits: -1 } }
        );

        if (creditUpdate.modifiedCount === 0) {
            sendEvent({ type: "error", message: "You don't have enough credits to use this feature" });
            return res.end();
        }

        chat.messages.push(userMessage);
        chat.messages.push(reply);
        await chat.save();

        sendEvent({ type: "done", reply, attachmentUrl });
        return res.end();
    } catch (error) {
        console.error("Stream Image OCR Failure:", error.message);
        if (!res.headersSent) {
            return res.status(500).json({ success: false, message: error.message || "OCR processing failed." });
        }
        if (!res.writableEnded) {
            res.write(`data: ${JSON.stringify({ type: "error", message: error.message || "OCR streaming failed." })}\n\n`);
            return res.end();
        }
    }
}