import React, { useState } from 'react'
import { useAppContext } from '../context/AppContext'
import { assets } from '../assets/assets'
import moment from 'moment'
import toast from 'react-hot-toast'

const SideBar = ({isMenuOpen, setIsMenuOpen})=>{ 

  const {chats, selectedChat, setSelectedChat, theme, setTheme, user, navigate, createNewChat, axios, setChats, fetchUsersChats, setToken, token}= useAppContext()
  const [search ,setSearch]=useState('')
  const [editingChatId, setEditingChatId] = useState(null)
  const [editingName, setEditingName] = useState('')
  const [savingRename, setSavingRename] = useState(false)

  const getChatDisplayName = (chat) => {
    if (chat.name && chat.name !== 'New Chat') return chat.name
    return chat.messages.length > 0 ? chat.messages[0].content.slice(0, 32) : chat.name
  }

  const startRename = (e, chat) => {
    e.stopPropagation()
    setEditingChatId(chat._id)
    setEditingName(getChatDisplayName(chat))
  }

  const cancelRename = (e) => {
    e?.stopPropagation()
    setEditingChatId(null)
    setEditingName('')
  }

  const saveRename = async (e, chat) => {
    e?.stopPropagation()
    if (savingRename) return

    const trimmed = editingName.trim()
    if (!trimmed) {
      toast.error('Chat name cannot be empty')
      return
    }

    if (trimmed === getChatDisplayName(chat)) {
      cancelRename()
      return
    }

    try {
      setSavingRename(true)
      const { data } = await axios.post(
        '/api/chat/rename',
        { chatId: chat._id, name: trimmed },
        { headers: { Authorization: `Bearer ${token}` } }
      )

      if (data.success && data.chat) {
        setChats(prev => prev.map(item => (item._id === chat._id ? { ...item, name: data.chat.name, updatedAt: data.chat.updatedAt } : item)))
        if (selectedChat?._id === chat._id) {
          setSelectedChat(prev => (prev ? { ...prev, name: data.chat.name, updatedAt: data.chat.updatedAt } : prev))
        }
        toast.success('Chat renamed')
        cancelRename()
      } else {
        toast.error(data.message || 'Failed to rename chat')
      }
    } catch (error) {
      toast.error(error.response?.data?.message || error.message)
    } finally {
      setSavingRename(false)
    }
  }

  const logout = () =>{
    localStorage.removeItem('token')
    setToken(null)
    toast.success('Logged out successfully')
  }

  const deleteChat = async (e, chatId) => {
    try{
      e.stopPropagation()
      const confirm = window.confirm('Are you sure you want to delete this chat?')

      if(!confirm) return
      const {data} = await axios.post('/api/chat/delete',{chatId},{headers: {Authorization: token}})

      if(data.success){
        setChats(prev => prev.filter(chat => chat._id !== chatId))
        await fetchUsersChats()
        toast.success(data.message)
      }
    }
    catch(error){
      toast.error(error.message);
    }
  }

  return (
    <div className={`flex flex-col h-screen min-w-72 p-5 dark:bg-linear-to-b from-[#242124]/30 to-[#000000]/30 border-r border-[80609F]/30 backdrop-blur-3xl transition-all duration-500 max-md:absolute left-0 z-1 fixed ${!isMenuOpen && 'max-md:-translate-x-full'}`}>

      {/* Logo */}
      <img 
        src={theme === 'dark' ? assets.logo_full : assets.logo_full_dark} 
        alt="" 
        className='w-full max-w-55 pl-5'
      />

      {/* New Chat Button */}
      <button onClick={createNewChat} className='flex justify-center items-center w-full py-2 mt-10 text-white bg-linear-to-r from-[#A456F7] to-[#3D81F6] text-sm rounded-md cursor-pointer'>
        <span className='mr-2 text-xl'>+</span> New Chat
      </button>

      {/* Search conversation */}
      <div className='flex items-center gap-2 p-3 mt-4 border border-gray-400 dark:border-white/20 rounded-md'>
        <img src={assets.search_icon} className='w-4 not-dark:invert' alt="" />
        <input 
          onChange={(e)=>{setSearch(e.target.value)}} 
          type="text" 
          placeholder='Search Conversations' 
          className='text-xs placeholder:text-gray-400 outline-none' 
        />
      </div>

      {/* Recent Chats */}
      {chats?.length > 0 && <p className='mt-4 text-sm'>Recent Chats</p>}

      <div className='flex-1 overflow-y-scroll mt-3 text-sm space-y-3'>
        {
          chats?.filter(chat => {
            const q = search.toLowerCase()
            const titleMatch = getChatDisplayName(chat).toLowerCase().includes(q)
            const msgMatch = chat.messages[0]?.content?.toLowerCase().includes(q)
            return titleMatch || msgMatch
          }).map(chat => {
            const isEditing = editingChatId === chat._id
            return (
              <div 
                onClick={()=>{
                  if (isEditing) return
                  navigate('/')
                  setSelectedChat(chat)
                  setIsMenuOpen(false)
                }}
                key={chat._id} 
                className='p-2 px-4 dark:bg-[#57317C]/10 border border-gray-300 dark:border-[#80609F]/15 rounded-md cursor-pointer flex items-center justify-between gap-2 group'
              >
                <div className='min-w-0 flex-1'>
                  {isEditing ? (
                    <input
                      autoFocus
                      type='text'
                      value={editingName}
                      maxLength={80}
                      disabled={savingRename}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => setEditingName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          saveRename(e, chat)
                        } else if (e.key === 'Escape') {
                          cancelRename(e)
                        }
                      }}
                      className='w-full text-sm px-1.5 py-0.5 rounded border border-purple-400 dark:border-[#80609F] bg-white dark:bg-[#2a1f36] text-gray-900 dark:text-white outline-none'
                    />
                  ) : (
                    <>
                      <p className='truncate w-full'>
                        {getChatDisplayName(chat)}
                      </p>
                      <p className='text-xs text-gray-500 dark:text-[#B1A6C0]'>
                        {moment(chat.updatedAt).fromNow()}
                      </p>
                    </>
                  )}
                </div>

                <div className='flex items-center gap-2 shrink-0'>
                  {isEditing ? (
                    <>
                      <button
                        type='button'
                        title='Save name'
                        disabled={savingRename}
                        onClick={(e) => saveRename(e, chat)}
                        className='text-emerald-600 dark:text-emerald-400 hover:opacity-80 cursor-pointer'
                      >
                        <svg className='w-4 h-4' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2.2' strokeLinecap='round' strokeLinejoin='round'>
                          <polyline points='20 6 9 17 4 12' />
                        </svg>
                      </button>
                      <button
                        type='button'
                        title='Cancel rename'
                        disabled={savingRename}
                        onClick={cancelRename}
                        className='text-gray-500 dark:text-[#B1A6C0] hover:text-gray-800 dark:hover:text-white cursor-pointer'
                      >
                        <svg className='w-4 h-4' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2' strokeLinecap='round' strokeLinejoin='round'>
                          <line x1='18' y1='6' x2='6' y2='18' />
                          <line x1='6' y1='6' x2='18' y2='18' />
                        </svg>
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type='button'
                        title='Rename chat'
                        onClick={(e) => startRename(e, chat)}
                        className='text-gray-500 dark:text-[#C8B9DC] hover:text-purple-600 dark:hover:text-white cursor-pointer'
                      >
                        <svg className='w-3.5 h-3.5' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2' strokeLinecap='round' strokeLinejoin='round'>
                          <path d='M12 20h9' />
                          <path d='M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4Z' />
                        </svg>
                      </button>
                      <img 
                        onClick={e => toast.promise(deleteChat(e, chat._id), {loading: 'deleting...'})}
                        src={assets.bin_icon} 
                        className='w-4 cursor-pointer not-dark:invert'
                        alt="Delete chat" 
                      />
                    </>
                  )}
                </div>
              </div>
            );
          })
        }
      </div>

      {/* Credit purchase Image */}
      <div onClick={()=>{navigate('/credits');setIsMenuOpen(false)}} className='flex items-center gap-2 p-3 mt-4 border border-gray-300 dark:border-white/15 rounded-md cursor-pointer hover:scale-103 transition-all'>
        <img src={assets.diamond_icon} className='w-4.5 dark:invert' alt="" />
        <div className='flex flex-col text-sm'>
          <p>Credits : {user?.credits}</p>
          <p className='text-xs text-shadow-gray-400'>Purchase credits to use BharatGPT</p>
        </div>
      </div>

      {/* Dark Mode Toggle */ }
      <div className='flex items-center justify-between gap-2 p-3 mt-4 border border-gray-300 dark:border-white/15 rounded-md '>
        <div className='flex items-center gap-2 text-sm'>
          <img src={assets.theme_icon} className='w-4 not-dark:invert' alt="" />
          <p>Dark Mode</p>
        </div>

        <label className='relative inline-flex cursor-pointer'>
          <input 
            onChange={()=> setTheme(theme === 'dark'? 'light' : 'dark')} 
            type="checkbox" 
            className='sr-only peer' 
            checked={theme === 'dark'} 
          />

          <div className='w-9 h-5 bg-gray-400 rounded-full peer-checked:bg-purple-600 transition-all'></div>
          <span className='absolute left-1 top-1 w-3 h-3 bg-white rounded-full transition-transform peer-checked:translate-x-4'></span>
        </label>
      </div>

      {/* User Account */}
      <div className='flex items-center gap-3 p-3 mt-4 border border-gray-300 dark:border-white/15 rounded-md'>
        <img src={assets.user_icon} className='w-7 rounded-full'/>
        <p className='flex-1 text-sm dark:text-primary truncate'>
          {user ? user.name : "Login your account"}
        </p>

        {user && (
          <img
            onClick={logout}
            src={assets.logout_icon}
            className='h-5 cursor-pointer !block !opacity-100 !visible'
          />
        )}
      </div>

    </div>   
  )
}

export default SideBar