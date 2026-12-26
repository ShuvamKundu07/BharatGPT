import React from 'react'

const SourceCitations = ({ sources }) => {
  if (!Array.isArray(sources) || sources.length === 0) return null

  return (
    <div className='mt-2 pt-2 border-t border-gray-300/60 dark:border-[#80609F]/30'>
      <p className='text-[11px] font-medium text-gray-600 dark:text-[#C8B9DC] mb-1.5'>
        Sources:
      </p>
      <div className='flex flex-wrap gap-1.5'>
        {sources.map((source, idx) => (
          <span
            key={`${source.filename}-${source.pageNumber}-${idx}`}
            className='inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] bg-purple-100/80 text-purple-900 dark:bg-[#80609F]/25 dark:text-[#E6CCFF] border border-purple-200 dark:border-[#80609F]/40'
          >
            <svg className='w-3 h-3 shrink-0 opacity-80' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2' strokeLinecap='round' strokeLinejoin='round'>
              <path d='M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z' />
              <polyline points='14 2 14 8 20 8' />
            </svg>
            <span className='truncate max-w-[180px]'>{source.filename}</span>
            <span className='opacity-75'>— Page {source.pageNumber}</span>
          </span>
        ))}
      </div>
    </div>
  )
}

export default SourceCitations
