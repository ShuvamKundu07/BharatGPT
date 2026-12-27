# 🇮🇳 BharatGPT

![React](https://img.shields.io/badge/React_19-61DAFB?logo=react&logoColor=black)
![Vite](https://img.shields.io/badge/Vite_7-646CFF?logo=vite&logoColor=white)
![Express](https://img.shields.io/badge/Express_5-000000?logo=express&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB_Atlas-47A248?logo=mongodb&logoColor=white)
![Gemini](https://img.shields.io/badge/Gemini_2.5_Flash-8E75B2?logo=googlegemini&logoColor=white)
![Stripe](https://img.shields.io/badge/Stripe-635BFF?logo=stripe&logoColor=white)

A full-stack AI assistant with **streaming chat**, **PDF question answering (RAG) with OCR**, **image Q&A**, **AI image generation** and **credit billing**.

[Features](#-features) · [Architecture](#️-architecture) · [Workflows](#-workflows) · [Quick Start](#-quick-start) · [API](#-api-reference) · [Deploy](#️-deployment-vercel) · [Security](#-security)

---

## ✨ Features

| Feature | Highlights | Credits |
| :--- | :--- | :---: |
| 💬 **AI Chat** | SSE streaming, stop button, Markdown + code highlighting, create / search / rename / delete chats | 1 |
| 📄 **PDF Chat (RAG)** | Hybrid text extraction + OCR (English, Hindi and more), page-level citations, retry and delete | 1 per question |
| 🖼️ **Image OCR & Q&A** | PNG / JPG / WEBP, file picker or paste (`Ctrl+V` / `Cmd+V`) | 1 |
| 🎨 **Image Generation** | `800x800` images through ImageKit, optional `isPublished` flag | 2 |
| 👤 **Accounts** | JWT (30 days), bcrypt, **20 free credits** for new users | – |
| 🌗 **UI** | Responsive sidebar, dark / light mode, PDF switcher with live status | – |

**Credit plans (Stripe Checkout):** Basic `$10` → 100 · Pro `$20` → 500 · Premium `$30` → 1,000

---

## 🏗️ Architecture

```mermaid
flowchart LR
    UI["💻 React Client<br/>Vite + Tailwind v4"]:::client

    subgraph API["⚙️ Express 5 API"]
        direction TB
        Guard["🔐 JWT, rate limits,<br/>file validation"]:::server
        Ctrl["Controllers"]:::server
        Svc["Services<br/>OCR, RAG, storage"]:::server
        Hook["Stripe webhook"]:::pay
        Guard --> Ctrl --> Svc
    end

    subgraph Cloud["☁️ External Services"]
        direction TB
        Gemini["✨ Gemini<br/>chat, vision, embeddings"]:::ai
        Groq["⚡ Groq<br/>RAG answers"]:::ai
        IK["🗂️ ImageKit<br/>files and images"]:::store
        Stripe["💳 Stripe"]:::pay
    end

    DB[("🍃 MongoDB Atlas<br/>data + vector index")]:::data

    UI -->|"REST + SSE"| Guard
    Ctrl --> DB
    Svc --> DB
    Svc --> Gemini
    Svc --> Groq
    Svc --> IK
    Ctrl --> Gemini
    Ctrl --> IK
    Ctrl --> Stripe
    Stripe -->|"signed event"| Hook
    Hook --> DB

    classDef client fill:#DBEAFE,stroke:#2563EB,color:#1E3A8A
    classDef server fill:#EDE9FE,stroke:#7C3AED,color:#4C1D95
    classDef ai fill:#FCE7F3,stroke:#DB2777,color:#831843
    classDef store fill:#FEF3C7,stroke:#D97706,color:#78350F
    classDef data fill:#DCFCE7,stroke:#16A34A,color:#14532D
    classDef pay fill:#FFE4E6,stroke:#E11D48,color:#881337
```

🔵 Client · 🟣 Server · 🩷 AI · 🟡 Files · 🟢 Database · 🔴 Payments

---

## 🔄 Workflows

### 1. What happens when you send a prompt

```mermaid
flowchart LR
    P(["📝 User prompt"]):::client --> M{"Input type?"}:::choice
    M -->|"Text"| T["Gemini chat<br/>1 credit"]:::ai
    M -->|"Attached PDF"| R["Vector search + Groq<br/>1 credit"]:::data
    M -->|"Attached image"| V["Gemini Vision<br/>1 credit"]:::ai
    M -->|"Image mode"| G["ImageKit generation<br/>2 credits"]:::store
    T --> S(["📡 Streamed reply"]):::client
    R --> S
    V --> S
    G --> I(["🖼️ Saved image"]):::client

    classDef client fill:#DBEAFE,stroke:#2563EB,color:#1E3A8A
    classDef choice fill:#F1F5F9,stroke:#475569,color:#0F172A
    classDef ai fill:#FCE7F3,stroke:#DB2777,color:#831843
    classDef data fill:#DCFCE7,stroke:#16A34A,color:#14532D
    classDef store fill:#FEF3C7,stroke:#D97706,color:#78350F
```

### 2. PDF ingestion

```mermaid
flowchart TD
    A["📤 Upload PDF"]:::client --> B["Validate type, size, magic bytes"]:::server
    B --> C["Store privately, status: pending"]:::store
    C --> D["Extract text per page (pdfjs-dist)"]:::server
    D --> E{"Scanned or sparse page?<br/>under 40 characters"}:::choice
    E -->|"Yes"| F["🔍 Gemini OCR, max 15 pages"]:::ai
    E -->|"No"| H
    F -->|"Pure scan, no text found"| X["⚠️ ocr_required"]:::bad
    F -->|"Text available"| H["✂️ Chunk: 800 tokens, 120 overlap"]:::server
    H --> I["🧠 Embed: 768 dimensions"]:::ai
    I --> J["✅ Save chunks, status: ready"]:::good

    classDef client fill:#DBEAFE,stroke:#2563EB,color:#1E3A8A
    classDef server fill:#EDE9FE,stroke:#7C3AED,color:#4C1D95
    classDef choice fill:#F1F5F9,stroke:#475569,color:#0F172A
    classDef ai fill:#FCE7F3,stroke:#DB2777,color:#831843
    classDef store fill:#FEF3C7,stroke:#D97706,color:#78350F
    classDef good fill:#DCFCE7,stroke:#16A34A,color:#14532D
    classDef bad fill:#FFE4E6,stroke:#E11D48,color:#881337
```

With `RAG_ASYNC_INGESTION=true`, processing runs in the background (`202`). Otherwise it runs inline (`201`).

### 3. Asking a PDF question

```mermaid
sequenceDiagram
    autonumber
    box rgb(219,234,254) Client
        participant U as 💻 Browser
    end
    box rgb(237,233,254) Server
        participant A as ⚙️ API
    end
    box rgb(252,231,243) AI
        participant G as ✨ Gemini
        participant Q as ⚡ Groq
    end
    box rgb(220,252,231) Data
        participant D as 🍃 MongoDB
    end

    U->>A: Question
    A->>A: Check JWT, ownership, ready status, credits
    A->>G: Embed question
    G-->>A: Vector
    A->>D: Vector search (userId + documentId, top 6)
    D-->>A: Matching chunks
    A->>Q: Chunks + last 6 messages
    loop Streaming
        Q-->>A: Token
        A-->>U: delta
    end
    A->>D: Deduct 1 credit, save chat
    A-->>U: done + page citations
```

### 4. Buying credits

```mermaid
sequenceDiagram
    autonumber
    box rgb(219,234,254) Client
        participant U as 💻 Browser
    end
    box rgb(237,233,254) Server
        participant A as ⚙️ API
    end
    box rgb(255,228,230) Payments
        participant S as 💳 Stripe
    end
    box rgb(220,252,231) Data
        participant D as 🍃 MongoDB
    end

    U->>A: Choose plan
    A->>S: Create Checkout session
    A-->>U: Checkout URL
    U->>S: Pay
    S->>A: Signed webhook (payment_intent.succeeded)
    A->>D: Add credits, mark transaction paid
```

---

## 🗃️ Database

```mermaid
erDiagram
    USER ||--o{ CHAT : owns
    USER ||--o{ DOCUMENT : uploads
    USER ||--o{ TRANSACTION : makes
    DOCUMENT ||--o{ DOCUMENT_CHUNK : "split into"
    CHAT ||--|{ MESSAGE : embeds
    DOCUMENT ||--o{ MESSAGE : "referenced by"

    USER {
        string email UK
        string password "bcrypt hash"
        number credits "default 20"
    }
    CHAT {
        string userId
        string name
        array messages
    }
    MESSAGE {
        string role "user or assistant"
        string content
        boolean isImage
        array sources
    }
    DOCUMENT {
        ObjectId userId FK
        string originalName
        string storageKey
        string status "pending, processing, ready, ocr_required, failed"
    }
    DOCUMENT_CHUNK {
        ObjectId userId FK
        ObjectId documentId FK
        string content
        array embedding "768-dim"
        number pageNumber
    }
    TRANSACTION {
        ObjectId userId FK
        string planId "basic, pro, premium"
        number credits
        boolean isPaid
    }
```

**Indexes:** unique `users.email`; `documents` on `userId`, `status`, `{userId, createdAt}`; `documentchunks` on `userId`, `documentId`, `{userId, documentId, chunkIndex}`, plus the vector index below.

---

## 🚀 Quick Start

### Prerequisites
Node.js 18+ (20+ recommended), MongoDB Atlas, and keys for Gemini, Groq, ImageKit and Stripe.

### 1. Install

```bash
git clone <your-repo-url>
cd BharatGPT
(cd server && npm install)
(cd Client && npm install)
```

> ⚠️ Folder names are case-sensitive: `Client/` and `server/`.

### 2. Configure

Copy [`server/.env.example`](./server/.env.example) to `server/.env`:

```env
MONGODB_URI=
JWT_SECRET=
GEMINI_API_KEY=
GROQ_API_KEY=
IMAGEKIT_PUBLIC_KEY=
IMAGEKIT_PRIVATE_KEY=
IMAGEKIT_URL_ENDPOINT=
STRIPE_SECRET_KEY=
STRIPE_WEBHOOK_SECRET=
ALLOWED_ORIGINS=http://localhost:5173
```

Create `Client/.env`:

```env
VITE_SERVER_URL=http://localhost:3000   # required
VITE_MAX_PDF_SIZE_MB=4                  # optional, match server
VITE_MAX_IMAGE_SIZE_MB=4                # optional, match server
```

<details>
<summary><b>⚙️ Optional server variables</b></summary>

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `PORT` | `3000` | Server port |
| `MONGODB_DB_NAME` | `bharatgpt` | Database name |
| `ALLOWED_ORIGINS` | `https://bharat-gpt-client.vercel.app` | CORS allowlist, comma-separated |
| `CLIENT_URL` | – | Single origin used if `ALLOWED_ORIGINS` is unset |
| `GROQ_MODEL` | `openai/gpt-oss-120b` | RAG model |
| `OCR_MODEL` | `gemini-2.5-flash` | PDF and image OCR model |
| `MAX_OCR_PDF_PAGES` | `15` | Page limit for automatic scanned-PDF OCR |
| `EMBEDDING_MODEL` | `gemini-embedding-001` | Embedding model |
| `EMBEDDING_DIMENSIONS` | `768` | Must match the vector index |
| `MAX_PDF_SIZE_MB` | `4` Vercel / `15` other | PDF upload limit |
| `MAX_IMAGE_SIZE_MB` | `4` Vercel / `10` other | Image upload limit |
| `RAG_ASYNC_INGESTION` | `false` Vercel / `true` other | Background ingestion |
| `RAG_CHUNK_SIZE_TOKENS` | `800` | Chunk size (1 token ≈ 4 characters) |
| `RAG_CHUNK_OVERLAP_TOKENS` | `120` | Overlap, capped at 50% of chunk size |
| `RAG_TOP_K` | `6` | Chunks per query (max 15) |
| `RAG_MIN_SCORE` | `0.0` | Minimum vector search score (0.0–1.0) |
| `VECTOR_SEARCH_INDEX_NAME` | `document_chunks_vector_index` | Index name |
| `IMAGEKIT_PDF_FOLDER` | `bharatgpt/documents` | Private PDF folder |
| `IMAGEKIT_OCR_FOLDER` | `bharatgpt/ocr` | OCR thumbnail folder |
| `UPLOAD_RATE_LIMIT_MAX` | `20` | Uploads per 15 minutes |
| `RAG_CHAT_RATE_LIMIT_MAX` | `20` | RAG questions per minute |

</details>

### 3. Create the vector index

In Atlas: **Atlas Search → Create Search Index → Atlas Vector Search (JSON Editor)**. Select `bharatgpt.documentchunks`, name it `document_chunks_vector_index`, paste the definition below, and wait for **Active**.

```json
{
  "fields": [
    { "type": "vector", "path": "embedding", "numDimensions": 768, "similarity": "cosine" },
    { "type": "filter", "path": "userId" },
    { "type": "filter", "path": "documentId" }
  ]
}
```

Source: [`server/docs/atlas-vector-index.json`](./server/docs/atlas-vector-index.json). If you change `EMBEDDING_DIMENSIONS`, update `numDimensions` and re-index existing documents.

### 4. Run

```bash
cd server && npm run server   # Terminal 1: http://localhost:3000
cd Client && npm run dev      # Terminal 2: http://localhost:5173
```

### 5. Test Stripe webhooks locally

```bash
stripe listen --forward-to http://localhost:3000/api/stripe
```

Put the printed `whsec_...` value in `STRIPE_WEBHOOK_SECRET` and restart the server.

---

## 📡 API Reference

Protected routes (🔒) expect `Authorization: Bearer <token>` (a raw token is also accepted).

| Method | Endpoint | 🔒 | Input | Notes |
| :--- | :--- | :---: | :--- | :--- |
| `GET` | `/` | | – | Health check |
| `POST` | `/api/stripe` | | Raw body | Verified by Stripe signature |
| `POST` | `/api/user/register` | | `name, email, password` | Returns token |
| `POST` | `/api/user/login` | | `email, password` | Returns token |
| `GET` | `/api/user/data` | ✅ | – | Current user |
| `GET` | `/api/user/published-images` | | – | Community images |
| `GET` | `/api/chat/create` | ✅ | – | New chat |
| `GET` | `/api/chat/get` | ✅ | – | Latest first |
| `POST` | `/api/chat/rename` | ✅ | `chatId, name` | 1–80 characters |
| `POST` | `/api/chat/delete` | ✅ | `chatId` | |
| `POST` | `/api/message/text` | ✅ | `chatId, prompt` | 1 credit |
| `POST` | `/api/message/text/stream` | ✅ | `chatId, prompt` | 1 credit, SSE |
| `POST` | `/api/message/ocr/stream` | ✅ | multipart: `image, chatId, prompt?` | 1 credit, SSE, upload limit |
| `POST` | `/api/message/image` | ✅ | `chatId, prompt, isPublished?` | 2 credits |
| `POST` | `/api/documents/upload` | ✅ | multipart: `file` | `202` / `201`, upload limit |
| `GET` | `/api/documents` | ✅ | – | List |
| `GET` | `/api/documents/:id` | ✅ | – | Details and status |
| `POST` | `/api/documents/:id/retry` | ✅ | – | `409` processing, `400` ocr_required, upload limit |
| `POST` | `/api/documents/:id/chat` | ✅ | `question, chatId?` | 1 credit, chat limit |
| `POST` | `/api/documents/:id/chat/stream` | ✅ | `question, chatId?` | 1 credit, SSE, chat limit |
| `DELETE` | `/api/documents/:id` | ✅ | – | Removes chunks, file and metadata |
| `GET` | `/api/credit/plan` | | – | List plans |
| `POST` | `/api/credit/purchase` | ✅ | `planId` | Returns Checkout URL |

### SSE events

```text
data: {"type":"delta","text":"partial token "}
data: {"type":"done","reply":{...},"sources":[{"filename":"notes.pdf","pageNumber":3,"chunkIndex":4}],"attachmentUrl":"https://..."}
data: {"type":"error","message":"Human-readable reason"}
```

`sources` appears on PDF streams and `attachmentUrl` on image streams. Errors raised before streaming return JSON with `400`, `401`, `402`, `404`, `409`, `422`, `429` or `500`.

---

## 🧰 Tech Stack & Structure

| Layer | Tools |
| :--- | :--- |
| Frontend | React 19, Vite 7, Tailwind v4, React Router 7, Axios, react-markdown, Prism, react-hot-toast, moment |
| Backend | Express 5 (ESM), Mongoose 8, multer, express-rate-limit, JWT, bcryptjs, pdfjs-dist |
| AI | Gemini (OpenAI SDK + REST), Groq through LangChain.js |
| Services | MongoDB Atlas, ImageKit, Stripe |

```text
BharatGPT/
├── Client/src/
│   ├── components/    # SideBar, ChatBox, Message, DocumentBar, SourceCitations
│   ├── context/       # AppContext (auth, chats, documents, theme)
│   ├── pages/         # Login, Credits, Loading
│   └── utils/         # streamChat.js (SSE parser)
└── server/
    ├── server.js      # App entry, CORS, routes, raw Stripe route
    ├── configs/       # db, imageKit, openai
    ├── middlewares/   # auth, rate limit, upload
    ├── models/        # User, Chat, Document, DocumentChunk, Transaction
    ├── routes/        # user, chat, message, document, credit
    ├── controllers/   # Request handlers + webhooks
    └── services/      # storage/, ocr/, rag/
```

| Command | Folder | Purpose |
| :--- | :--- | :--- |
| `npm run server` / `npm start` | `server/` | Development / production |
| `npm run dev` / `build` / `preview` / `lint` | `Client/` | Develop, build, preview, lint |

---

## ☁️ Deployment (Vercel)

Deploy `Client/` and `server/` as **two separate projects**.

**Backend** ([`vercel.json`](./server/vercel.json) uses `@vercel/node` and bundles `pdf.worker.mjs`):

- Keep `RAG_ASYNC_INGESTION=false`, because background work freezes after the response is sent.
- Keep `MAX_PDF_SIZE_MB=4` and `MAX_IMAGE_SIZE_MB=4` to stay under the 4.5 MB body limit.
- Set `ALLOWED_ORIGINS` to the frontend URL.
- `trust proxy` is enabled for correct client IPs, and the database connection is cached across warm invocations.

**Frontend:** set `VITE_SERVER_URL` to the backend URL. [`vercel.json`](./Client/vercel.json) handles SPA routing.

---

## 🔐 Security

- **Auth:** bcrypt (10 rounds), JWT on protected routes, password excluded from `req.user`.
- **Uploads:** extension, MIME type, size and magic-byte checks.
- **Private PDFs:** stored privately, fetched server-side with 300 s signed URLs.
- **Isolation:** document lookups and vector searches are filtered by `userId` (and `documentId`).
- **Prompt injection:** RAG and OCR prompts treat file text as untrusted data.
- **Citations:** built from chunk metadata, hidden when the answer is not found.
- **Credits:** atomic `credits >= 1` guard on streaming and RAG routes.
- **Limits and origins:** per-user (or IP) rate limits and a CORS allowlist.
- **Webhooks:** raw body is read before `express.json()` so signatures verify.

---

## 🗺️ Roadmap

- [ ] Community Gallery page and `isPublished` toggle in the chat box
- [ ] Multi-PDF questions and clickable page previews
- [ ] Webhook idempotency and null checks, faster payment confirmation
- [ ] Save stopped or partial replies; copy and regenerate buttons
- [ ] Tests for chunking, auth and webhooks