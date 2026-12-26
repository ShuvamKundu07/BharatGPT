import { createContext, useContext, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { dummyChats, dummyUserData } from "../assets/assets";
import axios from 'axios';
import toast from "react-hot-toast";

axios.defaults.baseURL = import.meta.env.VITE_SERVER_URL;

const AppContext = createContext()

export const AppContextProvider =({children})=>{
    const navigate = useNavigate()
    const [user, setUser]=useState(null);
    const [chats, setChats]=useState([]);
    const [selectedChat, setSelectedChat]=useState(null);
    const [documents, setDocuments]=useState([]);
    const [activeDocument, setActiveDocument]=useState(null);
    const [theme, setTheme]=useState(localStorage.getItem('theme') || 'light');
    const [token, setToken] = useState(localStorage.getItem('token') || null);
    const [loadingUser, setLoadingUser] = useState(true)

const fetchUser = async () => {
    // 1. Guard Clause: If there is no token, or it's a "garbage" string, STOP. 
    // Don't even bother calling the backend.
    if (!token || token === 'null' || token === 'undefined') {
        setLoadingUser(false);
        return;
    }

    try {
        // 2. Safely send the request with the formatted Bearer token
        const { data } = await axios.get('/api/user/data', {
            headers: { Authorization: `Bearer ${token}` }
        });

        if (data.success) {
            setUser(data.user);
        } else {
            // If the backend returns success: false, the token is dead. Clean up!
            localStorage.removeItem('token');
            setToken(null);
            toast.error(data.message);
        }
    }
    catch (error) {
        // 3. If a 401 occurs, wipe the local state so the app doesn't loop
        localStorage.removeItem('token');
        setToken(null);
        console.error("Auth fetch failed:", error.message);
    } finally {
        setLoadingUser(false);
    }
};

const createNewChat = async()=>{
    try{
        if(!user) return toast('Login to create a chat')
            navigate('/')

        await axios.get('/api/chat/create', {headers: {Authorization: `Bearer ${token}`}})
        await fetchUsersChats()

    }catch(error){
        toast.error(error.message)
    }
}

    const fetchUsersChats= async()=> {
        try {
            const {data} = await axios.get('/api/chat/get', {headers: {Authorization: `Bearer ${token}`}})

            if(data.success){
                setChats(data.chats)

                //If the user has no chat, create one 
                if(data.chats.length === 0){
                    await createNewChat();
                    return fetchUsersChats();
                }
                else{
                    setSelectedChat(data.chats[0]);
                }
            }
            else{
                toast.error(data.message)
            }
        } 
        catch (error) {
            toast.error(error.message)
        }
    }

    useEffect(()=>{
        if(theme == 'dark'){
            document.documentElement.classList.add('dark');
        }
        else{
            document.documentElement.classList.remove('dark');
        }
        localStorage.setItem('theme',theme)
    },[theme])

    const fetchDocuments = async () => {
        if (!token) return;
        try {
            const { data } = await axios.get('/api/documents', {
                headers: { Authorization: `Bearer ${token}` }
            });
            if (data.success) {
                setDocuments(data.documents);
                setActiveDocument(prev => {
                    if (!prev) return null;
                    return data.documents.find(doc => doc._id === prev._id) || null;
                });
            }
        } catch (error) {
            console.error("Failed to fetch documents:", error.message);
        }
    };

    const deleteDocument = async (documentId) => {
        try {
            const { data } = await axios.delete(`/api/documents/${documentId}`, {
                headers: { Authorization: `Bearer ${token}` }
            });
            if (data.success) {
                setDocuments(prev => prev.filter(doc => doc._id !== documentId));
                setActiveDocument(prev => (prev?._id === documentId ? null : prev));
                toast.success(data.message);
            } else {
                toast.error(data.message);
            }
        } catch (error) {
            toast.error(error.response?.data?.message || error.message);
        }
    };

    useEffect(()=>{
        if(user){
            fetchUsersChats();
            fetchDocuments();
        }
        else{
            setChats([]);
            setSelectedChat(null);
            setDocuments([]);
            setActiveDocument(null);
        }
    },[user])

    // Poll processing documents until they reach a terminal state
    useEffect(() => {
        const hasPending = documents.some(
            doc => doc.status === 'pending' || doc.status === 'processing'
        );
        if (!user || !token || !hasPending) return;

        const interval = setInterval(async () => {
            const processingDocs = documents.filter(
                doc => doc.status === 'pending' || doc.status === 'processing'
            );

            for (const doc of processingDocs) {
                try {
                    const { data } = await axios.get(`/api/documents/${doc._id}`, {
                        headers: { Authorization: `Bearer ${token}` }
                    });
                    if (data.success && data.document) {
                        const updated = data.document;
                        setDocuments(prev =>
                            prev.map(item => (item._id === updated._id ? updated : item))
                        );
                        setActiveDocument(prev =>
                            prev?._id === updated._id ? updated : prev
                        );
                        if (updated.status === 'ready' && doc.status !== 'ready') {
                            toast.success(`${updated.originalName} is ready for questions!`);
                        } else if (updated.status === 'ocr_required' && doc.status !== 'ocr_required') {
                            toast.error(`${updated.originalName}: OCR is required for this scanned PDF.`);
                        } else if (updated.status === 'failed' && doc.status !== 'failed') {
                            toast.error(updated.errorMessage || `Failed to process ${updated.originalName}`);
                        }
                    }
                } catch (error) {
                    console.error("Status poll failed:", error.message);
                }
            }
        }, 3000);

        return () => clearInterval(interval);
    }, [documents, user, token])

    useEffect(()=>{
        if(token) {
            fetchUser()
        }
        else{
            setUser(null);
            setLoadingUser(false);
        }
    },[token])

    const value={
        navigate, user, setUser, fetchUser, chats, setChats, selectedChat, setSelectedChat,
        documents, setDocuments, activeDocument, setActiveDocument, fetchDocuments, deleteDocument,
        theme, setTheme, createNewChat, loadingUser, fetchUsersChats, token, setToken, axios
    }
    return(
        <AppContext.Provider value={value}>
            {children}
        </AppContext.Provider>
    )
}

export const useAppContext = ()=> useContext(AppContext)