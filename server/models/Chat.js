import mongoose from "mongoose";

const ChatSchema = new mongoose.Schema({
    userId: {type: String, ref: 'User', required: true},
    userName: {type: String, required: true},
    name: {type: String, required: true},
    messages: [
        {
            isImage: {type: Boolean, required: true},
            isPublished: {type: Boolean, default: false},
            role: {type: String, required: true},
            content: {type: String, required: true},
            timestamp: {type: Number, required: true},
            documentId: {type: mongoose.Schema.Types.ObjectId, ref: 'Document', default: undefined},
            attachmentUrl: {type: String, default: undefined},
            attachmentType: {type: String, default: undefined},
            sources: {
                type: [
                    {
                        filename: {type: String, required: true},
                        pageNumber: {type: Number, required: true},
                        chunkIndex: {type: Number, default: undefined},
                    }
                ],
                default: undefined,
            },
        }
    ]
},{timestamps: true})

const Chat = mongoose.model('Chat', ChatSchema);

export default Chat;