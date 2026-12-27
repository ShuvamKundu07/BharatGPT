import React, { useState } from 'react'

const formatFileSize = (bytes) => {
  if (!bytes || bytes <= 0) return '0 KB'
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

const StatusBadge = ({ status, uploadProgress }) => {
  if (status === 'uploading') {
    const isIndexing = uploadProgress >= 100
    return (
      <span className='inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300 shrink-0'>
        <span className='w-2.5 h-2.5 rounded-full border-2 border-current border-t-transparent animate-spin' />
        {isIndexing ? 'Processing...' : `Uploading ${uploadProgress}%`}
      </span>
    )
  }

  if (status === 'pending' || status === 'processing') {
    return (
      <span className='inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-full bg-purple-100 text-purple-700 dark:bg-purple-500/25 dark:text-purple-200 shrink-0'>
        <span className='w-2.5 h-2.5 rounded-full border-2 border-current border-t-transparent animate-spin' />
        {status === 'pending' ? 'Queued' : 'Processing...'}
      </span>
    )
  }

  if (status === 'ready') {
    return (
      <span className='inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300 shrink-0'>
        ✓ Ready
      </span>
    )
  }

  if (status === 'ocr_required') {
    return (
      <span className='inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300 shrink-0'>
        ⚠ OCR Required
      </span>
    )
  }

  return (
    <span className='inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300 shrink-0'>
      ✕ Failed
    </span>
  )
}

const DocumentBar = ({
  documents,
  activeDocument,
  uploading,
  uploadProgress,
  uploadingFileName,
  onSelectDocument,
  onDetachDocument,
  onDeleteDocument,
  onRetryDocument,
}) => {
  const [showList, setShowList] = useState(false)

  if (!uploading && !activeDocument && (!documents || documents.length === 0)) {
    return null
  }

  return (
    <div className='w-full max-w-2xl mx-auto mb-2.5 relative'>
      {/* Saved Documents Dropdown */}
      {showList && documents.length > 0 && (
        <div className='absolute bottom-full left-0 right-0 mb-2 bg-white dark:bg-[#1f1829] border border-gray-200 dark:border-[#80609F]/40 rounded-xl shadow-xl p-2 z-20 max-h-60 overflow-y-auto'>
          <div className='flex items-center justify-between px-2 py-1 mb-1'>
            <p className='text-xs font-medium text-gray-600 dark:text-[#C8B9DC]'>
              Your Uploaded PDFs ({documents.length})
            </p>
            <button
              type='button'
              onClick={() => setShowList(false)}
              className='text-xs text-gray-400 hover:text-gray-700 dark:hover:text-white cursor-pointer'
            >
              Close
            </button>
          </div>
          <div className='space-y-1'>
            {documents.map((doc) => {
              const isSelected = activeDocument?._id === doc._id
              return (
                <div
                  key={doc._id}
                  onClick={() => {
                    onSelectDocument(doc)
                    setShowList(false)
                  }}
                  className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-purple-100/80 dark:bg-[#57317C]/45 border border-purple-300 dark:border-[#80609F]/60'
                      : 'hover:bg-gray-100 dark:hover:bg-[#57317C]/20 border border-transparent'
                  }`}
                >
                  <div className='min-w-0 flex-1'>
                    <p className='text-xs font-medium truncate text-gray-800 dark:text-primary'>
                      {doc.originalName}
                    </p>
                    <p className='text-[11px] text-gray-500 dark:text-[#B1A6C0]'>
                      {formatFileSize(doc.fileSize)}
                      {doc.totalPages > 0 ? ` · ${doc.totalPages} pages` : ''}
                    </p>
                  </div>
                  <StatusBadge status={doc.status} uploadProgress={0} />
                  <button
                    type='button'
                    title='Delete document'
                    onClick={(e) => {
                      e.stopPropagation()
                      onDeleteDocument(doc._id)
                    }}
                    className='p-1 text-gray-400 hover:text-red-500 cursor-pointer shrink-0'
                  >
                    <svg className='w-3.5 h-3.5' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2' strokeLinecap='round' strokeLinejoin='round'>
                      <polyline points='3 6 5 6 21 6' />
                      <path d='M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6' />
                      <path d='M10 11v6' />
                      <path d='M14 11v6' />
                      <path d='M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2' />
                    </svg>
                  </button>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Active Upload Progress Bar */}
      {uploading ? (
        <div className='p-2.5 px-3.5 rounded-xl bg-primary/15 dark:bg-[#583C79]/25 border border-primary dark:border-[#80609F]/35'>
          <div className='flex items-center justify-between gap-2 mb-1.5'>
            <div className='flex items-center gap-2 min-w-0'>
              <svg className='w-4 h-4 text-purple-600 dark:text-primary shrink-0' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2' strokeLinecap='round' strokeLinejoin='round'>
                <path d='M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z' />
                <polyline points='14 2 14 8 20 8' />
              </svg>
              <span className='text-xs font-medium truncate text-gray-800 dark:text-primary'>
                {uploadingFileName}
              </span>
            </div>
            <StatusBadge status='uploading' uploadProgress={uploadProgress} />
          </div>
          <div className='w-full h-1.5 bg-gray-200 dark:bg-white/10 rounded-full overflow-hidden'>
            <div
              className='h-full bg-linear-to-r from-[#A456F7] to-[#3D81F6] transition-all duration-200'
              style={{ width: `${uploadProgress}%` }}
            />
          </div>
        </div>
      ) : activeDocument ? (
        <div className='p-2.5 px-3.5 rounded-xl bg-primary/15 dark:bg-[#583C79]/25 border border-primary dark:border-[#80609F]/35'>
          <div className='flex items-center justify-between gap-2 flex-wrap'>
            <div className='flex items-center gap-2 min-w-0 flex-1'>
              <svg className='w-4 h-4 text-purple-600 dark:text-primary shrink-0' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2' strokeLinecap='round' strokeLinejoin='round'>
                <path d='M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z' />
                <polyline points='14 2 14 8 20 8' />
              </svg>
              <div className='min-w-0'>
                <p className='text-xs font-medium truncate text-gray-800 dark:text-primary'>
                  {activeDocument.originalName}
                </p>
                <p className='text-[11px] text-gray-500 dark:text-[#B1A6C0]'>
                  {formatFileSize(activeDocument.fileSize)}
                  {activeDocument.totalPages > 0 ? ` · ${activeDocument.totalPages} pages` : ''}
                  {activeDocument.totalChunks > 0 ? ` · ${activeDocument.totalChunks} chunks` : ''}
                  {activeDocument.ocrUsed ? ' · OCR' : ''}
                </p>
              </div>
            </div>

            <div className='flex items-center gap-2 shrink-0'>
              <StatusBadge status={activeDocument.status} uploadProgress={0} />

              {activeDocument.status === 'failed' && (
                <button
                  type='button'
                  onClick={() => onRetryDocument(activeDocument._id)}
                  className='text-[11px] px-2 py-0.5 rounded-md border border-purple-400 text-purple-700 dark:text-primary hover:bg-purple-100 dark:hover:bg-[#80609F]/30 cursor-pointer'
                >
                  Retry
                </button>
              )}

              {documents.length > 1 && (
                <button
                  type='button'
                  onClick={() => setShowList((prev) => !prev)}
                  className='text-[11px] px-2 py-0.5 rounded-md border border-gray-300 dark:border-white/20 text-gray-600 dark:text-[#C8B9DC] hover:bg-gray-100 dark:hover:bg-white/10 cursor-pointer'
                >
                  Switch
                </button>
              )}

              <button
                type='button'
                title='Exit document mode (keep PDF saved)'
                onClick={onDetachDocument}
                className='p-1 text-gray-500 hover:text-gray-800 dark:text-[#B1A6C0] dark:hover:text-white cursor-pointer'
              >
                <svg className='w-3.5 h-3.5' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2' strokeLinecap='round' strokeLinejoin='round'>
                  <line x1='18' y1='6' x2='6' y2='18' />
                  <line x1='6' y1='6' x2='18' y2='18' />
                </svg>
              </button>

              <button
                type='button'
                title='Delete PDF permanently'
                onClick={() => onDeleteDocument(activeDocument._id)}
                className='p-1 text-gray-500 hover:text-red-500 dark:text-[#B1A6C0] dark:hover:text-red-400 cursor-pointer'
              >
                <svg className='w-3.5 h-3.5' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2' strokeLinecap='round' strokeLinejoin='round'>
                  <polyline points='3 6 5 6 21 6' />
                  <path d='M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6' />
                  <path d='M10 11v6' />
                  <path d='M14 11v6' />
                  <path d='M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2' />
                </svg>
              </button>
            </div>
          </div>

          {(activeDocument.status === 'pending' || activeDocument.status === 'processing') && (
            <div className='w-full h-1 bg-gray-200 dark:bg-white/10 rounded-full overflow-hidden mt-2'>
              <div className='h-full w-2/3 bg-linear-to-r from-[#A456F7] to-[#3D81F6] animate-pulse rounded-full' />
            </div>
          )}

          {activeDocument.errorMessage && (
            <p className='text-[11px] mt-1.5 text-amber-700 dark:text-amber-300'>
              {activeDocument.errorMessage}
            </p>
          )}
        </div>
      ) : (
        <div className='flex items-center justify-start'>
          <button
            type='button'
            onClick={() => setShowList((prev) => !prev)}
            className='inline-flex items-center gap-1.5 text-xs px-3 py-1 rounded-full bg-primary/15 dark:bg-[#583C79]/25 border border-primary/60 dark:border-[#80609F]/35 text-gray-700 dark:text-[#E6CCFF] hover:bg-primary/25 dark:hover:bg-[#583C79]/40 transition-colors cursor-pointer'
          >
            <svg className='w-3.5 h-3.5' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2' strokeLinecap='round' strokeLinejoin='round'>
              <path d='M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z' />
              <polyline points='14 2 14 8 20 8' />
            </svg>
            My PDFs ({documents.length}) — Select to chat with a document
          </button>
        </div>
      )}
    </div>
  )
}

export default DocumentBar
