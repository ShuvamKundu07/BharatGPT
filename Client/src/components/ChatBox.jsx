import React, { useEffect, useRef, useState } from 'react'
import { useAppContext } from '../context/AppContext'
import { assets } from '../assets/assets';
import Message from './Message';
import DocumentBar from './DocumentBar';
import { streamChatRequest } from '../utils/streamChat';
import toast from 'react-hot-toast';

const MAX_PDF_SIZE_MB = Number(import.meta.env.VITE_MAX_PDF_SIZE_MB) || 4;
const MAX_IMAGE_SIZE_MB = Number(import.meta.env.VITE_MAX_IMAGE_SIZE_MB) || 4;
const ALLOWED_IMAGE_MIME = ['image/png', 'image/jpeg', 'image/webp'];
const DEFAULT_OCR_PROMPT = 'Extract all text from this image and explain or summarize it clearly.';

function ChatBox() {

  const containerRef = useRef(null)
  const fileInputRef = useRef(null)
  const abortControllerRef = useRef(null)

  const {
    selectedChat,
    theme,
    user,
    axios,
    token,
    setUser,
    documents,
    setDocuments,
    activeDocument,
    setActiveDocument,
    deleteDocument,
  } = useAppContext();

  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(false);

  const [prompt, setPrompt] = useState('');
  const [mode, setMode] = useState('text');

  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadingFileName, setUploadingFileName] = useState('');

  // Staged image for OCR + visual Q&A
  const [selectedImage, setSelectedImage] = useState(null); // { file, previewUrl, name, size }

  const isDocumentMode = Boolean(activeDocument && activeDocument.status === 'ready');

  const clearSelectedImage = (revoke = true) => {
    setSelectedImage((prev) => {
      if (revoke && prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
  };

  const stageImageFile = (file) => {
    if (!ALLOWED_IMAGE_MIME.includes(file.type)) {
      toast.error('Only PNG, JPG/JPEG, and WEBP images are supported for OCR.');
      return;
    }
    if (file.size > MAX_IMAGE_SIZE_MB * 1024 * 1024) {
      toast.error(`Image must be smaller than ${MAX_IMAGE_SIZE_MB} MB.`);
      return;
    }
    // Detach any active PDF when staging an image for OCR
    setActiveDocument(null);
    clearSelectedImage();
    setMode('text');
    setSelectedImage({
      file,
      previewUrl: URL.createObjectURL(file),
      name: file.name || 'pasted-image.png',
      size: file.size,
    });
  };

  const handlePaste = (e) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.type?.startsWith('image/')) {
        const pastedFile = item.getAsFile();
        if (pastedFile) {
          e.preventDefault();
          const ext = pastedFile.type === 'image/jpeg' ? 'jpg' : pastedFile.type === 'image/webp' ? 'webp' : 'png';
          const namedFile = pastedFile.name
            ? pastedFile
            : new File([pastedFile], `screenshot-${Date.now()}.${ext}`, { type: pastedFile.type });
          stageImageFile(namedFile);
          toast.success('Image attached for OCR! Ask a question or press Send.');
          break;
        }
      }
    }
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!user) return toast('Login to upload a file');

    const isImage =
      ALLOWED_IMAGE_MIME.includes(file.type) ||
      /\.(png|jpe?g|webp)$/i.test(file.name || '');

    if (isImage) {
      stageImageFile(file);
      return;
    }

    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      return toast.error('Please select a PDF (.pdf) or an image (PNG, JPG, WEBP).');
    }

    if (file.size > MAX_PDF_SIZE_MB * 1024 * 1024) {
      return toast.error(`PDF must be smaller than ${MAX_PDF_SIZE_MB} MB.`);
    }

    clearSelectedImage();
    const formData = new FormData();
    formData.append('file', file);

    setUploading(true);
    setUploadProgress(0);
    setUploadingFileName(file.name);

    try {
      const { data } = await axios.post('/api/documents/upload', formData, {
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'multipart/form-data',
        },
        onUploadProgress: (progressEvent) => {
          if (progressEvent.total) {
            const percent = Math.round((progressEvent.loaded * 100) / progressEvent.total);
            setUploadProgress(percent);
          }
        },
      });

      if (data.success && data.document) {
        const uploadedDoc = data.document;
        setDocuments((prev) => [uploadedDoc, ...prev]);
        setActiveDocument(uploadedDoc);

        if (uploadedDoc.status === 'ready') {
          toast.success(`${uploadedDoc.originalName} is ready for questions!`);
        } else if (uploadedDoc.status === 'ocr_required') {
          toast.error(uploadedDoc.errorMessage || 'This scanned PDF requires OCR before indexing.');
        } else if (uploadedDoc.status === 'failed') {
          toast.error(uploadedDoc.errorMessage || 'Failed to process the uploaded PDF.');
        } else {
          toast.success('PDF uploaded! Processing document...');
        }
      } else {
        toast.error(data.message || 'Upload failed.');
      }
    } catch (error) {
      toast.error(error.response?.data?.message || error.message || 'Failed to upload PDF.');
    } finally {
      setUploading(false);
      setUploadProgress(0);
      setUploadingFileName('');
    }
  };

  const handleRetryDocument = async (documentId) => {
    try {
      const { data } = await axios.post(
        `/api/documents/${documentId}/retry`,
        {},
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (data.success && data.document) {
        const updatedDoc = data.document;
        setDocuments((prev) =>
          prev.map((doc) => (doc._id === documentId ? updatedDoc : doc))
        );
        setActiveDocument(updatedDoc);

        if (updatedDoc.status === 'ready') {
          toast.success(`${updatedDoc.originalName} is ready for questions!`);
        } else if (updatedDoc.status === 'ocr_required') {
          toast.error(updatedDoc.errorMessage || 'This scanned PDF requires OCR.');
        } else if (updatedDoc.status === 'failed') {
          toast.error(updatedDoc.errorMessage || 'Reprocessing failed.');
        } else {
          toast.success('Reprocessing document...');
        }
      } else {
        toast.error(data.message);
      }
    } catch (error) {
      toast.error(error.response?.data?.message || error.message);
    }
  };

  const handleDeleteDocument = async (documentId) => {
    const confirmed = window.confirm(
      'Delete this PDF, its stored file, and all indexed embeddings?'
    );
    if (!confirmed) return;
    await deleteDocument(documentId);
  };

  const stopStreaming = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
  };

  const onSubmit = async(e) => {
    e.preventDefault();
    if (loading) {
      stopStreaming();
      return;
    }

    const rawPrompt = prompt.trim();
    if (!rawPrompt && !selectedImage) return;
    if (!user) return toast('Login to send message');

    const promptCopy = rawPrompt || (selectedImage ? DEFAULT_OCR_PROMPT : '');

    // Guard when a document is attached but still indexing or errored
    if (!selectedImage && activeDocument && activeDocument.status !== 'ready') {
      if (activeDocument.status === 'ocr_required') {
        return toast.error('This PDF is scanned and requires OCR. Remove or detach it to chat normally.');
      }
      if (activeDocument.status === 'failed') {
        return toast.error('Document processing failed. Retry or detach it to chat normally.');
      }
      return toast('Document is still processing. Please wait until it is ready.');
    }

    let succeeded = false;
    let streamedAnyToken = false;
    const streamingMessageId = `stream-${Date.now()}`;
    const ocrImageCopy = selectedImage;

    try {
      setLoading(true);
      setPrompt('');

      if (ocrImageCopy) {
        const controller = new AbortController();
        abortControllerRef.current = controller;

        const userMessageId = `user-ocr-${Date.now()}`;
        setMessages((prev) => [
          ...prev,
          {
            _localId: userMessageId,
            role: 'user',
            content: promptCopy,
            timestamp: Date.now(),
            isImage: false,
            attachmentUrl: ocrImageCopy.previewUrl,
          },
        ]);

        const formData = new FormData();
        formData.append('image', ocrImageCopy.file);
        formData.append('chatId', selectedChat._id);
        formData.append('prompt', promptCopy);

        const donePayload = await streamChatRequest({
          path: '/api/message/ocr/stream',
          body: formData,
          token,
          signal: controller.signal,
          onDelta: (delta) => {
            if (!streamedAnyToken) {
              streamedAnyToken = true;
              setMessages((prev) => [
                ...prev,
                {
                  _streamId: streamingMessageId,
                  role: 'assistant',
                  content: delta,
                  timestamp: Date.now(),
                  isImage: false,
                  isStreaming: true,
                },
              ]);
            } else {
              setMessages((prev) =>
                prev.map((msg) =>
                  msg._streamId === streamingMessageId
                    ? { ...msg, content: msg.content + delta }
                    : msg
                )
              );
            }
          },
        });

        succeeded = true;
        setMessages((prev) => {
          const updated = prev.map((msg) => {
            if (msg._localId === userMessageId && donePayload.attachmentUrl) {
              return { ...msg, attachmentUrl: donePayload.attachmentUrl };
            }
            if (msg._streamId === streamingMessageId) {
              return donePayload.reply;
            }
            return msg;
          });
          if (!updated.some((msg) => msg === donePayload.reply)) {
            updated.push(donePayload.reply);
          }
          return updated;
        });
        clearSelectedImage(Boolean(donePayload.attachmentUrl));
        setUser((prev) => ({ ...prev, credits: prev.credits - 1 }));
      } else if (isDocumentMode || mode === 'text') {
        const controller = new AbortController();
        abortControllerRef.current = controller;

        const userMessage = {
          role: 'user',
          content: promptCopy,
          timestamp: Date.now(),
          isImage: false,
          ...(isDocumentMode ? { documentId: activeDocument._id } : {}),
        };
        setMessages((prev) => [...prev, userMessage]);

        const streamPath = isDocumentMode
          ? `/api/documents/${activeDocument._id}/chat/stream`
          : '/api/message/text/stream';

        const streamBody = isDocumentMode
          ? { question: promptCopy, chatId: selectedChat?._id }
          : { chatId: selectedChat._id, prompt: promptCopy };

        const donePayload = await streamChatRequest({
          path: streamPath,
          body: streamBody,
          token,
          signal: controller.signal,
          onDelta: (delta) => {
            if (!streamedAnyToken) {
              streamedAnyToken = true;
              setMessages((prev) => [
                ...prev,
                {
                  _streamId: streamingMessageId,
                  role: 'assistant',
                  content: delta,
                  timestamp: Date.now(),
                  isImage: false,
                  isStreaming: true,
                  ...(isDocumentMode ? { documentId: activeDocument._id } : {}),
                },
              ]);
            } else {
              setMessages((prev) =>
                prev.map((msg) =>
                  msg._streamId === streamingMessageId
                    ? { ...msg, content: msg.content + delta }
                    : msg
                )
              );
            }
          },
        });

        succeeded = true;
        setMessages((prev) => {
          const exists = prev.some((msg) => msg._streamId === streamingMessageId);
          if (exists) {
            return prev.map((msg) =>
              msg._streamId === streamingMessageId ? donePayload.reply : msg
            );
          }
          return [...prev, donePayload.reply];
        });
        setUser((prev) => ({ ...prev, credits: prev.credits - 1 }));
      } else {
        setMessages(prev => [...prev, {role: 'user', content: promptCopy, timestamp: Date.now(), isImage: false}])

        const {data} = await axios.post(`/api/message/${mode}`, {chatId: selectedChat._id, prompt: promptCopy}, {headers: {Authorization: `Bearer ${token}`}})

        if(data.success){
          succeeded = true;
          setMessages(prev => [...prev, data.reply])
          
          //decrease credit
          if(mode === 'image'){
            setUser(prev => ({...prev, credits: prev.credits-2}))
          }
          else{
            setUser(prev => ({...prev, credits: prev.credits-1}))
          }
        }
        else{
          toast.error(data.message)
          setMessages((prev) => prev.slice(0, -1));
        }
      }
    } 
    catch (error) {
      if (error.name === 'AbortError') {
        succeeded = true;
        setMessages((prev) =>
          prev.map((msg) =>
            msg._streamId === streamingMessageId
              ? { ...msg, isStreaming: false }
              : msg
          )
        );
      } else {
        toast.error(error.response?.data?.message || error.message);
        if (streamedAnyToken) {
          setMessages((prev) =>
            prev.filter((msg) => msg._streamId !== streamingMessageId)
          );
        }
        setMessages((prev) => prev.slice(0, -1));
      }
    }
    finally{
      abortControllerRef.current = null;
      if (!succeeded) {
        setPrompt(promptCopy);
      }
      setLoading(false);
    }
  }

  useEffect(()=>{
    if(selectedChat){
      setMessages(selectedChat.messages)
    }
  },[selectedChat])

  useEffect(()=>{
    if(containerRef.current){
      containerRef.current.scrollTo({
        top: containerRef.current.scrollHeight,
        behavior : 'smooth',
      })
    }
  },[messages])

  return (
    <div className="flex-1 ml-20 max-md:ml-0 p-5 flex flex-col h-screen">

      {/* Chat Messages */}
      <div ref={containerRef} className='flex-1 mb-5 overflow-y-scroll'>
        {messages.length === 0 && (
          <div className='flex flex-col items-center justify-center gap-3 text-primary h-full'> 
            <img src={theme === 'dark'? assets.logo_full : assets.logo_full_dark } className='w-full max-w-56 sm:max-w-68' alt="" />

            <p className='mt-5 text-4xl sm:text-center text-gray-400 dark:text-white'>
              {isDocumentMode ? 'Ask about your PDF.' : 'Ask me anything.'}
            </p>
            {isDocumentMode && (
              <p className='text-sm text-gray-500 dark:text-[#C8B9DC] text-center max-w-md'>
                Chatting with <span className='font-medium'>{activeDocument.originalName}</span> ({activeDocument.totalPages} pages indexed)
              </p>
            )}
          </div>
        )}

        {messages.map((message,index)=> <Message key={index} message={message}/>)}

        {/* Three Dots Loading (only shown until first streamed token arrives) */}
        {
          loading && !messages.some((m) => m.isStreaming) && <div className='loader flex items-center gap-1.5 '>
            <div className='w-1.5 h-1.5 rounded-full bg-gray-500 dark:bg-white animate-bounce'></div>
            <div className='w-1.5 h-1.5 rounded-full bg-gray-500 dark:bg-white animate-bounce'></div>
            <div className='w-1.5 h-1.5 rounded-full bg-gray-500 dark:bg-white animate-bounce'></div>
          </div>
        }
      </div>

      {/* Staged Image Preview for OCR */}
      {selectedImage && (
        <div className='w-full max-w-2xl mx-auto mb-2.5 p-2 px-3 rounded-xl bg-primary/15 dark:bg-[#583C79]/25 border border-primary dark:border-[#80609F]/35 flex items-center justify-between gap-3'>
          <div className='flex items-center gap-3 min-w-0'>
            <img
              src={selectedImage.previewUrl}
              alt={selectedImage.name}
              className='w-11 h-11 rounded-lg object-cover border border-purple-300 dark:border-[#80609F]/40 shrink-0'
            />
            <div className='min-w-0'>
              <p className='text-xs font-medium truncate text-gray-800 dark:text-primary'>
                {selectedImage.name}
              </p>
              <p className='text-[11px] text-gray-500 dark:text-[#B1A6C0]'>
                {Math.max(1, Math.round(selectedImage.size / 1024))} KB · Image OCR Ready
              </p>
            </div>
          </div>
          <button
            type='button'
            title='Remove image'
            onClick={() => clearSelectedImage(true)}
            className='p-1 text-gray-500 hover:text-gray-800 dark:text-[#B1A6C0] dark:hover:text-white cursor-pointer shrink-0'
          >
            <svg className='w-4 h-4' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2' strokeLinecap='round' strokeLinejoin='round'>
              <line x1='18' y1='6' x2='6' y2='18' />
              <line x1='6' y1='6' x2='18' y2='18' />
            </svg>
          </button>
        </div>
      )}

      {/* Uploaded Document Status & Switcher */}
      <DocumentBar
        documents={documents}
        activeDocument={activeDocument}
        uploading={uploading}
        uploadProgress={uploadProgress}
        uploadingFileName={uploadingFileName}
        onSelectDocument={(doc) => {
          clearSelectedImage(true);
          setActiveDocument(doc);
        }}
        onDetachDocument={() => setActiveDocument(null)}
        onDeleteDocument={handleDeleteDocument}
        onRetryDocument={handleRetryDocument}
      />

      {/* Hidden PDF / Image File Input */}
      <input
        ref={fileInputRef}
        type='file'
        accept='.pdf,application/pdf,image/png,image/jpeg,image/webp'
        className='hidden'
        onChange={handleFileChange}
      />

      {/* Prompt Input Box */}
      <form onSubmit={onSubmit} className='bg-primary/20 dark:bg-[#583C79]/30 border border-primary dark:border-[#80609F]/30 rounded-full w-full max-w-2xl p-3 pl-4 mx-auto flex gap-3 items-center'>
        <button
          type='button'
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading}
          title='Upload PDF or Image (OCR)'
          aria-label='Upload PDF or Image for OCR'
          className='flex items-center justify-center w-8 h-8 rounded-full hover:bg-purple-200/70 dark:hover:bg-[#80609F]/40 text-purple-700 dark:text-primary transition-colors cursor-pointer shrink-0 disabled:opacity-50'
        >
          <svg className='w-4.5 h-4.5' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2' strokeLinecap='round' strokeLinejoin='round'>
            <path d='M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48' />
          </svg>
        </button>

        {selectedImage ? (
          <span className='text-xs font-medium px-2.5 py-1 rounded-full bg-purple-200/80 text-purple-900 dark:bg-[#80609F]/40 dark:text-[#E6CCFF] shrink-0'>
            OCR
          </span>
        ) : isDocumentMode ? (
          <span className='text-xs font-medium px-2.5 py-1 rounded-full bg-purple-200/80 text-purple-900 dark:bg-[#80609F]/40 dark:text-[#E6CCFF] shrink-0'>
            PDF
          </span>
        ) : (
          <select onChange={(e)=>setMode(e.target.value)} value={mode} className='text-sm pl-1 pr-2 outline-none'>
            <option value="text" className='dark:bg-purple-900'>Text</option>
            <option value="image" className='dark:bg-purple-900'>Image</option>
          </select>
        )}

        <input
          onChange={(e)=>setPrompt(e.target.value)}
          onPaste={handlePaste}
          value={prompt}
          type="text"
          placeholder={
            selectedImage
              ? 'Ask about this image (or press Send to extract text)...'
              : isDocumentMode
                ? 'Ask anything about your document...'
                : 'Type your prompt or paste an image...'
          }
          className='flex-1 w-full text-sm outline-none'
          required={!selectedImage}
        />
        <button
          type={loading ? "button" : "submit"}
          onClick={loading ? stopStreaming : undefined}
          title={loading ? "Stop generating" : "Send"}
        >
          <img src={loading ? assets.stop_icon : assets.send_icon} className='w-8 cursor-pointer' alt={loading ? "Stop" : "Send"} />
        </button>
      </form>
    </div>
  )
}

export default ChatBox
