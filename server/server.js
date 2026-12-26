import dotenv from 'dotenv'
dotenv.config()
import express from 'express'
import cors from 'cors'
import connectDB from './configs/db.js'
import userRouter from './routes/userRoutes.js'
import chatRouter from './routes/chatRoutes.js'
import messageRouter from './routes/messageRoutes.js'
import creditRouter from './routes/creditRoutes.js'
import documentRouter from './routes/documentRoutes.js'
import { stripeWebhooks } from './controllers/webhooks.js'


const app = express()

// Respect X-Forwarded-For behind Vercel's proxy (required by express-rate-limit)
app.set('trust proxy', 1)

//Stripe Webhooks
app.post('/api/stripe',express.raw({type: 'application/json'}),stripeWebhooks)

// console.log("JWT SECRET =", process.env.JWT_SECRET);

// console.log("JWT =", process.env.JWT_SECRET);
// console.log("PUBLIC =", process.env.IMAGEKIT_PUBLIC_KEY);


//Middleware
const allowedOrigins = (process.env.ALLOWED_ORIGINS || process.env.CLIENT_URL || 'https://bharat-gpt-client.vercel.app')
    .split(',')
    .map(origin => origin.trim())
    .filter(Boolean);

app.use(cors({
    origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes(origin)) {
            return callback(null, true);
        }
        return callback(new Error('Not allowed by CORS'));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS']
}));
app.use(express.json())


app.use(connectDB);

// Routes
app.get('/', (req, res)=> res.send('Server is Live!'))
app.use('/api/user', userRouter) 
app.use('/api/chat', chatRouter)
app.use('/api/message', messageRouter)
app.use('/api/credit', creditRouter)
app.use('/api/documents', documentRouter)


const PORT = process.env.PORT || 3000 

app.listen(PORT, ()=>{
    console.log(`Server is running on port ${PORT}`)
})

export default app