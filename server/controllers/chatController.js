import mongoose from "mongoose"
import Chat from "../models/Chat.js"

//API Controller for creating a new chat
export const createChat = async (req, res) =>{
    try{
        const userId = req.user._id

        const chatData = {
            userId,
            messages: [],
            name: "New Chat",
            userName: req.user.name
        }

        await Chat.create(chatData)
        res.json({success: true, message: "Chat created"})

    }catch(error){
        res.json({success: false, message: error.message});
    }
}

// API Controller for getting all chats
export const getChat = async (req, res) =>{
    try{
        const userId = req.user._id
        const chats = await Chat.find({userId}).sort({updatedAt: -1})

        res.json({success: true, chats})

    }catch(error){
        res.json({success: false, message: error.message});
    }
}


// API Controller for deleting a chat
export const deleteChat = async (req, res) =>{
    try{
        const userId = req.user._id
        const {chatId} = req.body

        await Chat.deleteOne({_id: chatId, userId})

        res.json({success: true, message: "Chat Deleted"})

    }catch(error){
        res.json({success: false, message: error.message});
    }
}

// API Controller for renaming a chat
export const renameChat = async (req, res) => {
    try {
        const userId = req.user._id
        const { chatId, name } = req.body

        if (!mongoose.Types.ObjectId.isValid(chatId)) {
            return res.status(400).json({ success: false, message: "Invalid chat ID" })
        }

        const trimmedName = String(name || "").trim()
        if (!trimmedName) {
            return res.status(400).json({ success: false, message: "Chat name cannot be empty" })
        }

        if (trimmedName.length > 80) {
            return res.status(400).json({ success: false, message: "Chat name must be 80 characters or fewer" })
        }

        const chat = await Chat.findOneAndUpdate(
            { _id: chatId, userId },
            { $set: { name: trimmedName } },
            { new: true }
        )

        if (!chat) {
            return res.status(404).json({ success: false, message: "Chat not found" })
        }

        return res.json({ success: true, message: "Chat renamed", chat })
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message })
    }
}
