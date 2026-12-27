import React, { useEffect } from 'react'
import { assets } from '../assets/assets'
import moment from 'moment'
import Markdown from 'react-markdown'
import Prism from 'prismjs'
import SourceCitations from './SourceCitations'

const Message = ({message}) => {

  useEffect(()=>{
    if (!message.isStreaming) {
      Prism.highlightAll()
    }
  },[message.content, message.isStreaming])

  return (
    <div>
      {message.role === 'user' ? (
        <div className='flex items-start justify-end my-4 gap-2'> 
          <div className='flex flex-col gap-2 p-2 px-4 bg-slate-50 dark:bg-[#57317C]/30 border border-[#80609F]/30 rounded-md max-w-2xl'>
            {message.documentId && (
              <span className='text-[10px] uppercase tracking-wide text-purple-600 dark:text-[#C8B9DC] font-medium'>
                PDF Question
              </span>
            )}
            {message.attachmentUrl && (
              <a href={message.attachmentUrl} target='_blank' rel='noreferrer' className='block'>
                <img
                  src={message.attachmentUrl}
                  alt='Uploaded for OCR'
                  className='max-h-52 w-auto rounded-md border border-gray-200 dark:border-[#80609F]/40 object-contain'
                />
              </a>
            )}
            <p className='text-sm dark:text-primary'>{message.content}</p>
            <span className='text-xs text-gray-400 dark:text-[#B1A6C0]'>{moment(message.timestamp).fromNow()}</span>
          </div>
          <img src={assets.user_icon} className='w-8 rounded-full' alt="" />
        </div>
      )
      :
      (<div className='inline-flex flex-col gap-2 p-2 px-4 max-w-2xl bg-primary/20 dark:bg-[#57317C]/30 border border-[#80609F]/30 rounded-md my-4'>
        {message.isImage ? (
          <img src={message.content} className='w-full max-w-md mt-2 rounded-md' alt="" />
        )
        :
        (
          <>
            <div className='text-sm dark:text-primary reset-tw'>
              <Markdown>{message.content}</Markdown>
              {message.isStreaming && (
                <span className='inline-block w-1.5 h-4 ml-1 align-middle bg-purple-600 dark:bg-primary animate-pulse rounded-xs' />
              )}
            </div>
            <SourceCitations sources={message.sources} />
          </>
        )
        }
        <span className='text-xs text-gray-400 dark:text-[#B1A6C0] '>{message.isStreaming ? 'Generating...' : moment(message.timestamp).fromNow()}</span>
      </div>
      )
    }
    </div>
  )
}

export default Message
