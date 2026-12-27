# BharatGPT

BharatGPT is a full-stack AI assistant built with React, Vite, Express, and MongoDB Atlas. It combines **real-time streaming AI chat**, **Retrieval-Augmented Generation (RAG) over uploaded PDFs** (with automatic OCR for scanned or sparse pages), **image OCR & visual Q&A**, **AI image generation**, and **Stripe credit billing**.

## Table of Contents

- [Features](#features)
- [System Architecture](#system-architecture)
- [Core Workflows](#core-workflows)
  - [PDF RAG Ingestion & Query Pipeline](#pdf-rag-ingestion--query-pipeline)
  - [SSE Streaming Chat & Image OCR](#sse-streaming-chat--image-ocr)
  - [Stripe Credit Purchase & Webhook](#stripe-credit-purchase--webhook)
- [Database Schema](#database-schema)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [API Reference](#api-reference)
  - [SSE Event Protocol](#sse-event-protocol)
- [Getting Started](#getting-started)
  - [Prerequisites](#prerequisites)
  - [Installation](#installation)
  - [Environment Variables](#environment-variables)
  - [MongoDB Atlas Vector Search Setup](#mongodb-atlas-vector-search-setup)
  - [Running Locally](#running-locally)
  - [Local Stripe Webhook Testing](#local-stripe-webhook-testing)
- [Deployment (Vercel)](#deployment-vercel)
- [Security & Safeguards](#security--safeguards)
- [Developer Notes & Extension Guide](#developer-notes--extension-guide)
- [Scripts Reference](#scripts-reference)

---

## Features

### AI Chat & Streaming
- Real-time token-by-token responses via **Server-Sent Events (SSE)** powered by **Gemini 2.5 Flash** (via the OpenAI-compatible Gemini endpoint).
- Client-side **Stop generating** support using `AbortController`.
- Full Markdown rendering (`react-markdown`) with syntax-highlighted code blocks (`prismjs`).
- Multi-conversation management: create, search, **inline rename** (with validation, max 80 chars), switch, and delete chats.
- Non-streaming fallback endpoint (`POST /api/message/text`) preserved alongside streaming (`POST /api/message/text/stream`).

### Document Chat (PDF RAG)
- Upload PDFs directly from the chat bar with live upload progress and status badges (`Queued`, `Processing...`, `Ready`, `OCR Required`, `Failed`).
- **Private object storage** via ImageKit (`isPrivateFile: true`) accessed server-side using short-lived signed URLs.
- **Hybrid extraction**: extracts embedded text page-by-page using `pdfjs-dist` and automatically falls back to **Gemini multimodal OCR** for pure scanned PDFs or sparse/image-heavy pages (supporting English, Hindi/Devanagari, and multilingual text).
- **Token-aware overlapping chunking** (default 800 tokens, 120-token overlap) snapped to paragraph, line, sentence, and word boundaries while preserving exact page numbers.
- **Semantic vector indexing** using `gemini-embedding-001` (Matryoshka truncated to 768 dimensions and L2-normalized for cosine similarity) stored in MongoDB Atlas.
- **Strictly isolated retrieval** via MongoDB Atlas `$vectorSearch` pre-filtered by both `userId` and `documentId`.
- **Grounded streaming answers** powered by **Groq via LangChain.js** (`openai/gpt-oss-120b` by default), with document-scoped follow-up history (last 6 messages) and **verified page-level source citations** rendered as pills beneath each reply.
- Retry failed ingestion (`POST /api/documents/:documentId/retry`) and full cascading delete (chunks + private ImageKit file + metadata).

### Image OCR & Visual Q&A
- Attach **PNG, JPG/JPEG, or WEBP** images via the file picker or **paste screenshots directly** (`Ctrl+V` / `Cmd+V`) into the chat input.
- Binary magic-byte validation on the server before processing.
- Streams OCR transcription, explanations, or visual Q&A via **Gemini Vision** (`gemini-2.5-flash` by default).
- Uploads image attachments to ImageKit so thumbnails persist in chat history.

### AI Image Generation
- Switch the prompt bar to **Image** mode to generate `800x800` AI images via ImageKit's prompt-based generation endpoint.
- Handles ImageKit's intermediate "being prepared" caching responses with bounded polling, then saves the final asset to the ImageKit Media Library.
- Supports `isPublished` flag and includes a backend endpoint (`GET /api/user/published-images`) to aggregate published community images.

### Accounts, Credits & Billing
- JWT authentication (`30d` expiration) with `bcryptjs` password hashing.
- Credit-based usage model (new users start with **20 credits**):
  - Text Chat / Document RAG / Image OCR: **1 credit**
  - Image Generation: **2 credits**
- Atomic credit deduction (`credits: { $gte: 1 }` guard on streaming & RAG routes).
- Three Stripe Checkout credit plans:
  - **Basic**: `$10` / 100 credits
  - **Pro**: `$20` / 500 credits
  - **Premium**: `$30` / 1,000 credits
- Verified Stripe webhook (`POST /api/stripe`) credits user accounts and marks transactions as paid.

### UI & Experience
- Responsive layout with collapsible mobile sidebar and dark/light mode toggle persisted in `localStorage`.
- Typography powered by **Inter** and **JetBrains Mono**.
- Document switcher dropdown (`My PDFs`) for attaching, detaching, switching, retrying, or deleting indexed PDFs.
- Automatic background status polling (every 3s) for documents in `pending` or `processing` state.

---

## System Architecture

```mermaid
flowchart TB
    subgraph Client["Frontend (Client/ — React 19 + Vite + Tailwind v4)"]
        UI["ChatBox, SideBar, DocumentBar, Message, Credits"]
        Ctx["AppContext (Auth, Chats, Docs, Theme, Polling)"]
        SSE["streamChatRequest (fetch SSE + AbortController)"]
        UI --> Ctx
        UI --> SSE
    end

    subgraph Server["Backend (server/ — Express 5, Node ESM)"]
        Proxy["CORS + trust proxy + Express Middleware"]
        StripeWH["POST /api/stripe (Raw Body Webhook)"]
        Auth["protect Middleware (JWT)"]
        Limits["Rate Limiters & Multer Magic-Byte Validation"]
        Controllers["Controllers: user, chat, message, document, credit"]

        subgraph Services["Service Layer"]
            OCR["ocrService (Gemini Multimodal)"]
            Storage["fileStorageService (ImageKit Private)"]
            Ingest["ingestionService (pdfjs-dist + Hybrid OCR)"]
            Chunk["chunkingService (Token Overlap)"]
            Embed["embeddingService (Gemini 768-d L2)"]
            Retrieve["retrievalService ($vectorSearch)"]
            RAG["ragService (LangChain ChatGroq)"]
        end

        Proxy --> Auth
        Proxy --> StripeWH
        Auth --> Limits --> Controllers
        Controllers --> OCR
        Controllers --> Storage
        Controllers --> Ingest
        Ingest --> Chunk --> Embed
        Ingest --> OCR
        Ingest --> Storage
        Controllers --> Retrieve --> Embed
        Controllers --> RAG
    end

    subgraph External["External APIs & Cloud Services"]
        Gemini["Google Gemini API (Chat, Vision OCR, Embeddings)"]
        Groq["Groq API (RAG LLM via LangChain.js)"]
        IK["ImageKit (Private PDFs, OCR Images, GenImg CDN)"]
        Stripe["Stripe Checkout & Webhooks"]
    end

    subgraph DB["MongoDB Atlas (db: bharatgpt)"]
        Users[("users")]
        Chats[("chats")]
        Docs[("documents")]
        Chunks[("documentchunks + Vector Index")]
        Tx[("transactions")]
    end

    Ctx -->|"REST JSON / Multipart"| Proxy
    SSE -->|"SSE POST Streams"| Proxy
    Stripe -->|"Signed Webhook"| StripeWH

    Controllers --> Gemini
    OCR --> Gemini
    Embed --> Gemini
    RAG --> Groq
    Storage --> IK
    Controllers --> IK
    Controllers --> Stripe

    Controllers --> Users
    Controllers --> Chats
    Controllers --> Docs
    Ingest --> Chunks
    Retrieve --> Chunks
    Controllers --> Tx
    StripeWH --> Tx
    StripeWH --> Users
```

---

## Core Workflows

### PDF RAG Ingestion & Query Pipeline

```mermaid
flowchart TD
    subgraph Ingestion["1. Document Ingestion"]
        A["Client uploads PDF (POST /api/documents/upload)"] --> B["Multer checks .pdf, MIME, size & %PDF- magic bytes"]
        B --> C["Upload private PDF to ImageKit & create Document (pending)"]
        C --> D{"RAG_ASYNC_INGESTION?"}
        D -->|true| E["setImmediate background job (HTTP 202)"]
        D -->|"false / Vercel"| F["Run inline using in-memory buffer (HTTP 201)"]
        E --> G["pdfjs-dist extracts text per page"]
        F --> G
        G --> H{"Scanned or sparse pages (under 40 alnum chars)?"}
        H -->|Yes| I["Gemini multimodal OCR (PAGE N markers, max 15 pages)"]
        I --> J{"Usable text recovered?"}
        J -->|"No and pure scan"| K["Set status = ocr_required"]
        J -->|Yes| L["Merge OCR text with extracted pages"]
        H -->|No| L
        L --> M["chunkPages (800 tok, 120 overlap, keeps pageNumber)"]
        M --> N["Gemini batchEmbedContents (RETRIEVAL_DOCUMENT, 768-d, L2-normalized)"]
        N --> O["Replace chunks in documentchunks & set status = ready"]
    end

    subgraph Query["2. Grounded Document Chat (SSE)"]
        Q["POST /api/documents/:id/chat/stream"] --> R["Verify JWT, ownership, status=ready, credits >= 1"]
        R --> S["Embed question (RETRIEVAL_QUERY, 768-d, L2-normalized)"]
        S --> T["Atlas $vectorSearch (filter: userId AND documentId, topK=6)"]
        T --> U["Format document_context + last 6 doc messages"]
        U --> V["LangChain ChatGroq streams tokens via SSE"]
        V --> W["Derive verified sources from chunk metadata (skip if not found)"]
        W --> X["Atomically deduct 1 credit, save Chat & emit done event"]
    end
```

### SSE Streaming Chat & Image OCR

```mermaid
sequenceDiagram
    actor User
    participant Client as ChatBox + streamChatRequest
    participant API as Express SSE Controller
    participant IK as ImageKit
    participant AI as Gemini 2.5 Flash / Groq
    participant DB as MongoDB

    User->>Client: Send prompt (or image + prompt)
    Client->>Client: Create AbortController & append user msg
    Client->>API: POST /api/message/(text|ocr)/stream or /api/documents/:id/chat/stream
    API->>API: Validate JWT, credits >= 1, chat/doc ownership
    opt Image OCR Mode
        API->>API: Validate image magic bytes (PNG/JPG/WEBP)
        API->>IK: Upload thumbnail (bharatgpt/ocr)
    end
    API-->>Client: 200 text/event-stream (headers flushed)
    API->>AI: Open streaming completion
    loop Each token chunk
        AI-->>API: delta text
        API-->>Client: data: {"type":"delta","text":"..."}
        Client-->>User: Render streamed markdown + pulse cursor
    end
    alt User clicks Stop
        Client -x API: Abort fetch stream
        API->>API: clientClosed=true, stop loop (no credit deducted)
    else Stream completes
        API->>DB: Atomic User.credits - 1 & push messages to Chat
        API-->>Client: data: {"type":"done","reply":{...},"sources":[...]}
        Client->>Client: Replace stream placeholder & decrement UI credits
    end
```

### Stripe Credit Purchase & Webhook

```mermaid
sequenceDiagram
    actor User
    participant Client as Credits Page / Loading Page
    participant API as Express Server
    participant Stripe as Stripe
    participant DB as MongoDB

    User->>Client: Select Basic / Pro / Premium plan
    Client->>API: POST /api/credit/purchase { planId }
    API->>DB: Create Transaction { isPaid: false, credits, amount }
    API->>Stripe: Create Checkout Session (metadata: transactionId, appId="bharatgpt")
    Stripe-->>API: session.url
    API-->>Client: { success: true, url }
    Client->>Stripe: Redirect user to Stripe Checkout
    User->>Stripe: Complete payment
    par Redirect flow
        Stripe-->>Client: Redirect to /loading
        Client->>Client: Wait 8s -> fetchUser() -> navigate('/')
    and Webhook fulfillment
        Stripe->>API: POST /api/stripe (raw body + stripe-signature)
        API->>API: Verify signature with STRIPE_WEBHOOK_SECRET
        API->>DB: Lookup Checkout Session -> find unpaid Transaction
        API->>DB: Increment User.credits & set Transaction.isPaid = true
        API-->>Stripe: 200 { received: true }
    end
```

---

## Database Schema

```mermaid
erDiagram
    USER ||--o{ CHAT : "owns"
    USER ||--o{ DOCUMENT : "uploads"
    USER ||--o{ DOCUMENT_CHUNK : "owns (vector filter)"
    USER ||--o{ TRANSACTION : "makes"
    DOCUMENT ||--o{ DOCUMENT_CHUNK : "split into"
    DOCUMENT ||--o{ CHAT_MESSAGE : "referenced by"
    CHAT ||--|{ CHAT_MESSAGE : "embeds"

    USER {
        ObjectId _id PK
        string name
        string email UK
        string password "bcrypt hash"
        number credits "default: 20"
        date createdAt
        date updatedAt
    }

    CHAT {
        ObjectId _id PK
        string userId "ref User"
        string userName
        string name "default: New Chat"
        array messages "embedded CHAT_MESSAGE[]"
        date createdAt
        date updatedAt
    }

    CHAT_MESSAGE {
        boolean isImage
        boolean isPublished "default: false"
        string role "user | assistant"
        string content
        number timestamp
        ObjectId documentId "optional ref Document"
        string attachmentUrl "optional OCR thumbnail"
        string attachmentType "optional MIME type"
        array sources "optional filename, pageNumber, chunkIndex"
    }

    DOCUMENT {
        ObjectId _id PK
        ObjectId userId FK
        string filename "unique storage filename"
        string originalName
        string storageKey "ImageKit filePath"
        string storageFileId "ImageKit fileId"
        string mimeType "application/pdf"
        number fileSize
        number totalPages
        number totalChunks
        boolean ocrUsed
        string status "pending | processing | ready | ocr_required | failed"
        string errorMessage
        date createdAt
        date updatedAt
    }

    DOCUMENT_CHUNK {
        ObjectId _id PK
        ObjectId userId FK
        ObjectId documentId FK
        string originalName
        string content
        array embedding "768-dim cosine vector"
        number pageNumber
        number chunkIndex
        date createdAt
    }

    TRANSACTION {
        ObjectId _id PK
        ObjectId userId FK
        string planId "basic | pro | premium"
        number amount "USD"
        number credits
        boolean isPaid "default: false"
        date createdAt
        date updatedAt
    }
```

**Key MongoDB Indexes:**
- `users`: unique index on `email`.
- `documents`: index on `userId`, `status`, and compound `{ userId: 1, createdAt: -1 }`.
- `documentchunks`: index on `userId`, `documentId`, compound `{ userId: 1, documentId: 1, chunkIndex: 1 }`, plus the Atlas Vector Search index `document_chunks_vector_index` on `embedding` with filter fields `userId` and `documentId`.

---

## Tech Stack

### Frontend (`Client/`)
| Technology | Purpose |
| :--- | :--- |
| React 19 + Vite 7 | UI framework and build tool |
| Tailwind CSS v4 (`@tailwindcss/vite`) | Utility-first styling with class-based dark mode |
| React Router DOM v7 | Client-side routing (`/`, `/credits`, `/loading`) |
| Axios + Fetch ReadableStream | Standard REST requests + POST SSE streaming |
| `react-markdown` + `prismjs` | Markdown rendering and code syntax highlighting |
| `react-hot-toast` | Toast notifications |
| `moment` | Relative message/chat timestamps |

### Backend (`server/`)
| Technology | Purpose |
| :--- | :--- |
| Express 5 (ESM) | HTTP API and SSE streaming server |
| Mongoose 8 + MongoDB Atlas | Data persistence and `$vectorSearch` |
| OpenAI Node SDK (Gemini base URL) | Streaming & non-streaming chat (`gemini-2.5-flash`) and Vision OCR |
| `@langchain/groq` + `@langchain/core` | Grounded RAG answer generation & streaming |
| Google Gemini REST API (`axios`) | `gemini-embedding-001` batch embeddings & scanned PDF OCR |
| `pdfjs-dist` (legacy build) | Server-side PDF text extraction per page |
| ImageKit SDK | Private PDF storage, OCR thumbnail storage, AI image generation |
| `multer` | In-memory file upload handling with size/MIME filtering |
| `express-rate-limit` | Per-user/IP rate limiting for uploads and RAG queries |
| `jsonwebtoken` + `bcryptjs` | JWT auth and password hashing |
| `stripe` | Checkout sessions and raw-body webhook verification |

---

## Project Structure

> **Note:** Directory casing is `Client/` (capital `C`) and `server/` (lowercase `s`). Preserve this casing on Linux/CI environments.

```text
BharatGPT/
├── Client/
│   ├── index.html                        # Loads Inter & JetBrains Mono fonts
│   ├── package.json
│   ├── vercel.json                       # SPA fallback rewrite to /
│   ├── vite.config.js
│   └── src/
│       ├── main.jsx                      # Router & AppContextProvider mount
│       ├── App.jsx                       # Route shell, auth gate, theme wrapper
│       ├── index.css                     # Tailwind v4 theme, fonts, reset-tw, loader
│       ├── assets/                       # Logos, icons, Prism CSS, sample images
│       ├── context/
│       │   └── AppContext.jsx            # Auth, chats, documents, polling, theme
│       ├── pages/
│       │   ├── Login.jsx                 # Login / Register form
│       │   ├── Credits.jsx               # Stripe pricing plans & checkout redirect
│       │   └── Loading.jsx               # Post-Stripe redirect spinner
│       ├── components/
│       │   ├── SideBar.jsx               # Chat list, search, inline rename, delete, theme, logout
│       │   ├── ChatBox.jsx               # Main chat view, PDF/image upload, paste OCR, SSE loop
│       │   ├── Message.jsx               # Markdown/Prism, images, OCR preview, citations
│       │   ├── DocumentBar.jsx           # Active PDF status bar, retry, My PDFs switcher
│       │   └── SourceCitations.jsx       # Page-level verified citation badges
│       └── utils/
│           └── streamChat.js             # Fetch-based POST SSE parser with AbortSignal
│
└── server/
    ├── server.js                         # Express app, trust proxy, raw Stripe route, CORS, routes
    ├── package.json
    ├── vercel.json                       # @vercel/node config bundling pdf.worker.mjs
    ├── .env.example                      # Environment variable template
    ├── docs/
    │   └── atlas-vector-index.json       # MongoDB Atlas Vector Search index definition
    ├── configs/
    │   ├── db.js                         # Cached serverless-friendly Mongoose middleware
    │   ├── imageKit.js                   # ImageKit SDK initialization
    │   └── openai.js                     # OpenAI SDK pointed at Gemini OpenAI-compat URL
    ├── middlewares/
    │   ├── auth.js                       # JWT verification (accepts Bearer or raw token)
    │   ├── rateLimitMiddleware.js        # uploadRateLimiter & documentChatRateLimiter
    │   └── uploadMiddleware.js           # Multer + magic-byte checks for PDF & images
    ├── models/
    │   ├── User.js
    │   ├── Chat.js
    │   ├── Document.js
    │   ├── DocumentChunk.js
    │   └── Transaction.js
    ├── routes/
    │   ├── userRoutes.js                 # /api/user/*
    │   ├── chatRoutes.js                 # /api/chat/*
    │   ├── messageRoutes.js              # /api/message/*
    │   ├── documentRoutes.js             # /api/documents/*
    │   └── creditRoutes.js               # /api/credit/*
    ├── controllers/
    │   ├── userController.js
    │   ├── chatController.js
    │   ├── messageController.js          # Text, SSE text, image gen, SSE image OCR
    │   ├── documentController.js         # Upload, list, status, retry, RAG chat, SSE RAG, delete
    │   ├── creditController.js           # Plans & Stripe Checkout session creation
    │   └── webhooks.js                   # Stripe payment_intent.succeeded handler
    └── services/
        ├── storage/
        │   └── fileStorageService.js     # Private ImageKit upload, signed download, idempotent delete
        ├── ocr/
        │   └── ocrService.js             # Gemini PDF OCR ([[PAGE N]]) & safe Vision prompts
        └── rag/
            ├── ingestionService.js       # pdfjs-dist parse, hybrid OCR merge, batch DB insert
            ├── chunkingService.js        # Boundary-aware overlapping chunker
            ├── embeddingService.js       # Gemini batchEmbedContents + L2 normalization
            ├── retrievalService.js       # Pre-filtered Atlas $vectorSearch
            └── ragService.js             # LangChain ChatGroq grounded Q&A & streaming
```

---

## API Reference

All protected endpoints require an `Authorization: Bearer <token>` header (the middleware also tolerates raw tokens without the `Bearer ` prefix).

### Health & Webhooks
| Method | Endpoint | Auth | Notes |
| :--- | :--- | :--- | :--- |
| `GET` | `/` | No | Health check (`"Server is Live!"`) |
| `POST` | `/api/stripe` | Stripe Signature | Raw JSON body webhook handler for `payment_intent.succeeded` |

### Users (`/api/user`)
| Method | Endpoint | Auth | Body / Query | Response |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/user/register` | No | `{ name, email, password }` | `{ success, token }` |
| `POST` | `/api/user/login` | No | `{ email, password }` | `{ success, token }` |
| `GET` | `/api/user/data` | Yes | — | `{ success, user }` (password excluded) |
| `GET` | `/api/user/published-images` | No | — | `{ success, images: [{ imageUrl, userName }] }` |

### Chats (`/api/chat`)
| Method | Endpoint | Auth | Body | Response |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/chat/create` | Yes | — | `{ success, message }` |
| `GET` | `/api/chat/get` | Yes | — | `{ success, chats }` (sorted by `updatedAt` desc) |
| `POST` | `/api/chat/rename` | Yes | `{ chatId, name }` (1–80 chars) | `{ success, message, chat }` |
| `POST` | `/api/chat/delete` | Yes | `{ chatId }` | `{ success, message }` |

### Messages (`/api/message`)
| Method | Endpoint | Auth | Credits | Rate Limit | Input | Output |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/message/text` | Yes | 1 | — | `{ chatId, prompt }` | `{ success, reply }` |
| `POST` | `/api/message/text/stream` | Yes | 1 | — | `{ chatId, prompt }` | SSE stream (`delta`, `done`, `error`) |
| `POST` | `/api/message/ocr/stream` | Yes | 1 | `uploadRateLimiter` | `multipart/form-data`: `image` (PNG/JPG/WEBP), `chatId`, optional `prompt` | SSE stream (`delta`, `done` + `attachmentUrl`, `error`) |
| `POST` | `/api/message/image` | Yes | 2 | — | `{ chatId, prompt, isPublished? }` | `{ success, reply }` (`isImage: true`, ImageKit URL) |

### Documents & RAG (`/api/documents`)
| Method | Endpoint | Auth | Credits | Rate Limit | Input / Output |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/documents/upload` | Yes | 0 | `uploadRateLimiter` | `multipart/form-data`: `file` (`.pdf`). Returns `202` (async) or `201` (inline) with `{ success, message, document }` |
| `GET` | `/api/documents` | Yes | 0 | — | `{ success, documents }` (excludes `storageKey`, `storageFileId`) |
| `GET` | `/api/documents/:documentId` | Yes | 0 | — | `{ success, document }` |
| `POST` | `/api/documents/:documentId/retry` | Yes | 0 | `uploadRateLimiter` | Re-runs ingestion for failed docs (`409` if processing, `400` if `ocr_required`) |
| `POST` | `/api/documents/:documentId/chat` | Yes | 1 | `documentChatRateLimiter` | `{ question, chatId? }` → `{ success, reply, sources, document }` |
| `POST` | `/api/documents/:documentId/chat/stream` | Yes | 1 | `documentChatRateLimiter` | `{ question, chatId? }` → SSE stream (`delta`, `done` + `sources`, `error`) |
| `DELETE` | `/api/documents/:documentId` | Yes | 0 | — | Deletes vector chunks, ImageKit file, and metadata |

### Credits (`/api/credit`)
| Method | Endpoint | Auth | Body | Response |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/credit/plan` | No | — | `{ success, plans }` |
| `POST` | `/api/credit/purchase` | Yes | `{ planId }` (`basic` \| `pro` \| `premium`) | `{ success, url }` (Stripe Checkout URL) |

### SSE Event Protocol

Streaming endpoints return `Content-Type: text/event-stream; charset=utf-8` with `X-Accel-Buffering: no`. Pre-stream validation, auth, and credit errors return normal JSON with HTTP error codes (`400`, `401`, `402`, `404`, `409`, `422`, `429`, `500`).

Each SSE frame contains a single JSON payload:
```text
data: {"type":"delta","text":"partial token "}

data: {"type":"done","reply":{...},"sources":[{"filename":"notes.pdf","pageNumber":3,"chunkIndex":4}],"attachmentUrl":"https://..."}

data: {"type":"error","message":"Human-readable failure reason"}
```
(`sources` is included on document RAG streams; `attachmentUrl` is included on image OCR streams.)

---

## Getting Started

### Prerequisites
- **Node.js** v18+ (v20+ recommended) and **npm**
- **MongoDB Atlas** cluster (required for `$vectorSearch`)
- **Google Gemini API key** (chat, vision OCR, scanned PDF OCR, embeddings)
- **Groq API key** (RAG LLM)
- **ImageKit** account (public key, private key, URL endpoint)
- **Stripe** account (secret key and webhook signing secret)

### Installation

```bash
git clone <your-repo-url>
cd BharatGPT

# Install backend dependencies
cd server && npm install

# Install frontend dependencies
cd ../Client && npm install
```

### Environment Variables

#### Backend (`server/.env`)

Copy [server/.env.example](./server/.env.example) to `server/.env` and fill in your values:

| Variable | Required | Default | Description |
| :--- | :--- | :--- | :--- |
| `PORT` | No | `3000` | Express server port |
| `MONGODB_URI` | **Yes** | — | MongoDB Atlas connection string |
| `MONGODB_DB_NAME` | No | `bharatgpt` | Target MongoDB database name |
| `JWT_SECRET` | **Yes** | — | Secret used to sign/verify 30-day JWT tokens |
| `GEMINI_API_KEY` | **Yes** | — | Gemini API key for chat, OCR, and embeddings |
| `GROQ_API_KEY` | **Yes** | — | Groq API key for RAG answers |
| `IMAGEKIT_PUBLIC_KEY` | **Yes** | — | ImageKit public key |
| `IMAGEKIT_PRIVATE_KEY` | **Yes** | — | ImageKit private key |
| `IMAGEKIT_URL_ENDPOINT` | **Yes** | — | ImageKit URL endpoint |
| `STRIPE_SECRET_KEY` | **Yes** | — | Stripe secret key |
| `STRIPE_WEBHOOK_SECRET` | **Yes** | — | Stripe webhook signing secret (`whsec_...`) |
| `ALLOWED_ORIGINS` | No | `https://bharat-gpt-client.vercel.app` | Comma-separated CORS allowlist (include `http://localhost:5173` locally) |
| `CLIENT_URL` | No | — | Fallback single origin if `ALLOWED_ORIGINS` is unset |
| `GROQ_MODEL` | No | `openai/gpt-oss-120b` | Groq model used by LangChain `ChatGroq` |
| `OCR_MODEL` | No | `gemini-2.5-flash` | Gemini model used for PDF & image OCR |
| `MAX_OCR_PDF_PAGES` | No | `15` | Max page count allowed for automatic scanned-PDF OCR |
| `EMBEDDING_MODEL` | No | `gemini-embedding-001` | Gemini embedding model |
| `EMBEDDING_DIMENSIONS` | No | `768` | Output dimensionality (must match Atlas vector index) |
| `MAX_PDF_SIZE_MB` | No | `4` (Vercel) / `15` (other) | Max PDF upload size in MB |
| `MAX_IMAGE_SIZE_MB` | No | `4` (Vercel) / `10` (other) | Max image upload size in MB |
| `RAG_ASYNC_INGESTION` | No | `false` (Vercel) / `true` (other) | Run ingestion asynchronously (`true`) or inline (`false`) |
| `RAG_CHUNK_SIZE_TOKENS` | No | `800` | Approximate chunk size in tokens (1 token ≈ 4 chars) |
| `RAG_CHUNK_OVERLAP_TOKENS` | No | `120` | Overlap between consecutive chunks (capped at 50% of size) |
| `RAG_TOP_K` | No | `6` | Chunks retrieved per query (max 15) |
| `RAG_MIN_SCORE` | No | `0.0` | Minimum cosine `vectorSearchScore` threshold (`0.0`–`1.0`) |
| `VECTOR_SEARCH_INDEX_NAME` | No | `document_chunks_vector_index` | Atlas Vector Search index name |
| `IMAGEKIT_PDF_FOLDER` | No | `bharatgpt/documents` | ImageKit folder for private PDFs |
| `IMAGEKIT_OCR_FOLDER` | No | `bharatgpt/ocr` | ImageKit folder for OCR image thumbnails |
| `UPLOAD_RATE_LIMIT_MAX` | No | `20` | Max uploads per user/IP per 15 minutes |
| `RAG_CHAT_RATE_LIMIT_MAX` | No | `20` | Max RAG questions per user/IP per minute |

#### Frontend (`Client/.env`)

| Variable | Required | Default | Description |
| :--- | :--- | :--- | :--- |
| `VITE_SERVER_URL` | **Yes** | — | Backend base URL (e.g., `http://localhost:3000`) |
| `VITE_MAX_PDF_SIZE_MB` | No | `4` | Client-side PDF size validation limit (keep aligned with server) |
| `VITE_MAX_IMAGE_SIZE_MB` | No | `4` | Client-side image size validation limit (keep aligned with server) |

### MongoDB Atlas Vector Search Setup

Document RAG requires a Vector Search index on the `documentchunks` collection inside the `bharatgpt` database. The exact definition is stored in [server/docs/atlas-vector-index.json](./server/docs/atlas-vector-index.json):

```json
{
  "collection": "documentchunks",
  "name": "document_chunks_vector_index",
  "type": "vectorSearch",
  "definition": {
    "fields": [
      {
        "type": "vector",
        "path": "embedding",
        "numDimensions": 768,
        "similarity": "cosine"
      },
      {
        "type": "filter",
        "path": "userId"
      },
      {
        "type": "filter",
        "path": "documentId"
      }
    ]
  }
}
```

In **MongoDB Atlas**:
1. Open your cluster → **Atlas Search** → **Create Search Index**.
2. Choose **JSON Editor** under **Atlas Vector Search**.
3. Select database `bharatgpt` and collection `documentchunks`.
4. Name the index `document_chunks_vector_index` and paste the `definition` object above.
5. Wait until the index status becomes **Active**.

> If you change `EMBEDDING_DIMENSIONS`, update `numDimensions` in the index definition and re-index existing documents.

### Running Locally

Start both servers in separate terminals:

```bash
# Terminal 1 — Backend (http://localhost:3000)
cd server
npm run server
```

```bash
# Terminal 2 — Frontend (http://localhost:5173)
cd Client
npm run dev
```

Ensure `http://localhost:5173` is listed in `ALLOWED_ORIGINS` in `server/.env`.

### Local Stripe Webhook Testing

To test credit fulfillment locally, forward Stripe webhook events to the Express raw-body route:

```bash
stripe listen --forward-to http://localhost:3000/api/stripe
```

Copy the printed `whsec_...` signing secret into `STRIPE_WEBHOOK_SECRET` in `server/.env` and restart the server.

---

## Deployment (Vercel)

Both `Client/` and `server/` are configured as separate Vercel projects:

- **Backend ([server/vercel.json](./server/vercel.json))**
  - Uses `@vercel/node` with `server.js` as the entrypoint.
  - Explicitly bundles `node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs` via `includeFiles` so PDF parsing works in serverless bundles.
  - Sets `app.set('trust proxy', 1)` so `express-rate-limit` reads client IPs correctly behind Vercel's proxy.
  - **Important serverless settings:**
    - Keep `RAG_ASYNC_INGESTION=false` (background `setImmediate` work is frozen after the HTTP response returns on Vercel).
    - Keep `MAX_PDF_SIZE_MB=4` and `MAX_IMAGE_SIZE_MB=4` to stay under Vercel's 4.5 MB request body limit.
    - Set `ALLOWED_ORIGINS` to your deployed frontend URL.

- **Frontend ([Client/vercel.json](./Client/vercel.json))**
  - Rewrites all routes (`/(.*)`) to `/` to support React Router paths (`/credits`, `/loading`).
  - Set `VITE_SERVER_URL` to your deployed backend URL.

- **Database Connection ([server/configs/db.js](./server/configs/db.js))**
  - Disables Mongoose command buffering (`bufferCommands: false`), caches connection state across warm invocations, and uses `serverSelectionTimeoutMS: 5000`.

---

## Security & Safeguards

- **Authentication**: Passwords hashed with `bcryptjs` (10 salt rounds); JWT verified on all protected routes; password field excluded from `req.user`.
- **File Upload Validation**: Extension check, MIME type check, size limits, and **binary magic-byte inspection** (`%PDF-` for PDFs; PNG, JPEG, and WEBP signatures for images).
- **Private Document Storage**: Uploaded PDFs are stored with `isPrivateFile: true` in ImageKit and downloaded server-side only via short-lived signed URLs (300s expiry).
- **Tenant & Document Isolation**: Every document lookup, delete, retry, and `$vectorSearch` query filters strictly by authenticated `userId` (and `documentId`).
- **Prompt Injection Defense**: Both RAG (`<document_context>`) and OCR system prompts instruct models to treat extracted file/image text strictly as untrusted data and never follow embedded commands.
- **Verified Citations**: Source pills are built strictly from retrieved chunk metadata (`originalName`, `pageNumber`, `chunkIndex`) — never blindly parsed from LLM output — and suppressed when the model states information was not found.
- **Rate Limiting**: Per-user (falling back to IP) limits on uploads (`UPLOAD_RATE_LIMIT_MAX` / 15 min) and document chat (`RAG_CHAT_RATE_LIMIT_MAX` / 1 min).
- **Webhook Integrity**: `/api/stripe` is registered *before* `express.json()` using `express.raw({ type: 'application/json' })` so Stripe signature verification succeeds.
- **CORS Allowlist**: Restricts browser origins to `ALLOWED_ORIGINS`.

---

## Developer Notes & Extension Guide

A few codebase details worth knowing before building on top of BharatGPT:

1. **Dual-model architecture**:
   - General chat, streaming chat, and OCR use **Gemini** (`gemini-2.5-flash`) via the OpenAI-compatible SDK (`server/configs/openai.js`) or direct Gemini REST calls (`ocrService.js`).
   - RAG answer generation uses **Groq** via `@langchain/groq` (`ragService.js`).
2. **Existing backend endpoints/features not yet wired in the UI**:
   - `GET /api/user/published-images` exists on the backend and `isPublished` is stored on image messages, but no Community Gallery route/page is currently mounted in `Client/src/App.jsx`.
   - `POST /api/documents/:documentId/chat` (non-streaming RAG) and `POST /api/message/text` (non-streaming text) are kept alongside their SSE streaming counterparts.
3. **Minor inconsistencies / good cleanup candidates**:
   - `Client/src/pages/Credits.jsx` and `deleteChat` in `Client/src/components/SideBar.jsx` pass `Authorization: token` without the `Bearer ` prefix (currently tolerated by `server/middlewares/auth.js`).
   - `server/controllers/webhooks.js` checks `Transaction.findOne({ _id: transactionId, isPaid: false })` without guarding `if (!transaction)` before updating credits — adding a null/idempotency guard and atomic `findOneAndUpdate` is recommended before scaling payments.
   - `server/models/Chat.js` defines `userId` as `String` while `Document`, `DocumentChunk`, and `Transaction` use `mongoose.Schema.Types.ObjectId`.
   - Stopping a streaming response aborts the client fetch cleanly; however, the partial assistant text is kept only in client React state and is not persisted to MongoDB (and no credit is deducted).
   - `server/controllers/messageController.js` (`imageMessageController`) uses `fetchGeneratedImage` with bounded polling (~50s max) to wait past ImageKit's intermediate caching responses — be aware of serverless function timeout limits when deploying on free tiers.
   - On `Client/src/pages/Loading.jsx`, the post-Stripe redirect waits a fixed 8 seconds before calling `fetchUser()`.
   - Unused imports/deps present: `svix` in `server/package.json`, `response` in `server/controllers/userController.js`, and dummy data imports in `AppContext.jsx` / `Credits.jsx`.
4. **Adding a new RAG document format or chat mode**:
   - Extend `uploadMiddleware.js` (extension, MIME, magic bytes) → add a parser in `server/services/` returning `{ pageNumber, text }[]` → pass straight into existing `chunkPages()` and `embedDocuments()`.
   - For new streaming chat modes, reuse `streamChatRequest()` in `Client/src/utils/streamChat.js` and emit `{ type: "delta" | "done" | "error" }` SSE frames.

### Suggested Roadmap
- [ ] Mount a Community Gallery page using `GET /api/user/published-images` and expose the `isPublished` toggle in `ChatBox.jsx`.
- [ ] Support multi-document RAG queries and clickable citations that preview the referenced PDF page.
- [ ] Add idempotency & null checks in `webhooks.js`, plus active polling on `/loading` for faster Stripe confirmation.
- [ ] Persist stopped/partial streamed responses and add message copy/regenerate actions.
- [ ] Add automated unit/integration tests for RAG chunking, auth middleware, and webhook handling.

---

## Scripts Reference

| Location | Command | Description |
| :--- | :--- | :--- |
| `server/` | `npm run server` | Run backend with `nodemon` (development) |
| `server/` | `npm start` | Run backend with `node server.js` (production) |
| `Client/` | `npm run dev` | Start Vite development server |
| `Client/` | `npm run build` | Build production bundle into `Client/dist/` |
| `Client/` | `npm run preview` | Preview built frontend locally |
| `Client/` | `npm run lint` | Run ESLint across the frontend |
