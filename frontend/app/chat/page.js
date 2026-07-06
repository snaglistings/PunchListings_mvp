'use client';

import { useEffect, useState, useRef, useCallback, useMemo, Suspense } from 'react';
import { useRouter } from 'next/navigation';
import Header from '@/components/Header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Send, MessageSquare, Search, ArrowLeft, Paperclip, X,
  FileText, Image as ImageIcon, Download, Reply, Mail, Smartphone,
  Info, ChevronDown, Check, CheckCheck, Archive, ArchiveRestore,
} from 'lucide-react';
import { toast } from 'sonner';

/* ─── helpers ─────────────────────────────────────────────────────────── */
const fmt = (d) => d ? new Date(d).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
const fmtDate = (d) => {
  if (!d) return '';
  const now = new Date(); const dt = new Date(d);
  const diff = now - dt;
  if (diff < 86400000) return 'Today';
  if (diff < 172800000) return 'Yesterday';
  return dt.toLocaleDateString([], { month: 'short', day: 'numeric' });
};
const fileIcon = (type = '') =>
  type.startsWith('image/') ? <ImageIcon className="h-4 w-4" /> : <FileText className="h-4 w-4" />;
const fileSize = (bytes) => bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(0)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

/* ─── Attachment preview card (in message bubble) ─────────────────────── */
function AttachmentBubble({ attachment, isOwn }) {
  if (!attachment) return null;
  const isImage = attachment.type?.startsWith('image/');
  if (isImage) return (
    <div className="mt-1 max-w-[240px]">
      <img src={attachment.dataUrl} alt={attachment.name}
        className="rounded-xl w-full object-cover max-h-48 border border-white/20" />
      <div className={`text-[10px] mt-0.5 truncate ${isOwn ? 'text-white/60' : 'text-muted-foreground'}`}>{attachment.name}</div>
    </div>
  );
  return (
    <a href={attachment.dataUrl} download={attachment.name} onClick={e => e.stopPropagation()}
      className={`mt-1 flex items-center gap-2 rounded-xl px-3 py-2 text-xs border transition-colors hover:opacity-80 ${isOwn ? 'border-white/20 bg-white/10' : 'border-border bg-muted'}`}>
      <div className="h-8 w-8 rounded-lg flex items-center justify-center shrink-0"
        style={{ background: isOwn ? 'rgba(255,255,255,0.2)' : 'hsl(var(--secondary))' }}>
        <FileText className="h-4 w-4" style={{ color: isOwn ? 'white' : 'hsl(var(--primary))' }} />
      </div>
      <div className="flex-1 min-w-0">
        <div className={`font-medium truncate ${isOwn ? 'text-white' : ''}`}>{attachment.name}</div>
        <div className={isOwn ? 'text-white/60' : 'text-muted-foreground'}>{fileSize(attachment.size || 0)}</div>
      </div>
      <Download className="h-3.5 w-3.5 shrink-0 opacity-60" />
    </a>
  );
}

/* ─── Reply-to quote preview ──────────────────────────────────────────── */
function ReplyQuote({ parentMsg, isOwn }) {
  if (!parentMsg) return null;
  return (
    <div className={`mb-1 pl-2.5 border-l-2 rounded text-xs opacity-80 ${isOwn ? 'border-white/50' : ''}`}
      style={{ borderColor: isOwn ? 'rgba(255,255,255,0.5)' : 'hsl(var(--primary))' }}>
      <div className={`font-semibold ${isOwn ? 'text-white/80' : ''}`} style={!isOwn ? { color: 'hsl(var(--primary))' } : {}}>
        {parentMsg.senderName}
      </div>
      <div className={`truncate ${isOwn ? 'text-white/60' : 'text-muted-foreground'}`}>
        {parentMsg.text || ((parentMsg.attachments?.[0] || parentMsg.attachment) ? `📎 ${(parentMsg.attachments?.[0] || parentMsg.attachment)?.name}` : '...')}
      </div>
    </div>
  );
}

/* ─── Single message bubble ───────────────────────────────────────────── */
function MessageBubble({ msg, isOwn, msgMap, onReply, isLast }) {
  const [hover, setHover] = useState(false);
  const parent = msg.replyToId ? msgMap[msg.replyToId] : null;
  // Support both `attachments` array and legacy `attachment` single
  const attachments = Array.isArray(msg.attachments) ? msg.attachments
    : msg.attachment ? [msg.attachment] : [];
  const firstAttachment = attachments[0] || null;

  return (
    <div className={`flex items-end gap-1.5 group ${isOwn ? 'justify-end' : 'justify-start'}`}
      onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
      data-testid={`message-${msg.id}`}>

      {/* Avatar (other person only) */}
      {!isOwn && (
        <div className="h-7 w-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 mb-0.5 bg-secondary">
          {msg.senderName?.[0]?.toUpperCase() || '?'}
        </div>
      )}

      {/* Reply button (shows on hover) */}
      {!isOwn && (
        <button onClick={() => onReply(msg)}
          className={`transition-opacity mb-1 p-1 rounded-full hover:bg-muted ${hover ? 'opacity-100' : 'opacity-0'}`}
          data-testid="reply-btn" title="Reply">
          <Reply className="h-3.5 w-3.5 text-muted-foreground" />
        </button>
      )}

      {/* Bubble */}
      <div className={`max-w-[72%] flex flex-col ${isOwn ? 'items-end' : 'items-start'}`}>
        {!isOwn && <div className="text-[11px] font-semibold text-muted-foreground mb-0.5 ml-1">{msg.senderName}</div>}
        <div className={`rounded-2xl px-3 py-2 text-sm ${isOwn ? 'text-white rounded-br-none' : 'bg-muted rounded-bl-none'}`}
          style={isOwn ? { background: 'hsl(var(--primary))' } : {}}>
          <ReplyQuote parentMsg={parent} isOwn={isOwn} />
          {msg.text && <div className="whitespace-pre-wrap break-words">{msg.text}</div>}
          <AttachmentBubble attachment={firstAttachment} isOwn={isOwn} />
          <div className={`flex items-center gap-1 mt-1 ${isOwn ? 'justify-end' : ''}`}>
            <span className={`text-[10px] ${isOwn ? 'text-white/60' : 'text-muted-foreground'}`}>{fmt(msg.createdAt)}</span>
            {isOwn && (
              msg.readBy?.length > 1
                ? <CheckCheck className="h-3 w-3 text-sky-300" />
                : <Check className="h-3 w-3 text-white/40" />
            )}
          </div>
        </div>
      </div>

      {/* Reply button (own messages) */}
      {isOwn && (
        <button onClick={() => onReply(msg)}
          className={`transition-opacity mb-1 p-1 rounded-full hover:bg-muted ${hover ? 'opacity-100' : 'opacity-0'}`}
          data-testid="reply-btn-own" title="Reply">
          <Reply className="h-3.5 w-3.5 text-muted-foreground" />
        </button>
      )}
    </div>
  );
}

/* ─── Attachment input preview ────────────────────────────────────────── */
function AttachPreview({ attachment, onRemove }) {
  if (!attachment) return null;
  const isImage = attachment.type?.startsWith('image/');
  return (
    <div className="flex items-center gap-2 px-3 py-2 border-t bg-muted/40" data-testid="attach-preview">
      {isImage
        ? <img src={attachment.dataUrl} alt="" className="h-10 w-10 rounded-lg object-cover border" />
        : <div className="h-10 w-10 rounded-lg flex items-center justify-center border bg-background text-primary"><FileText className="h-5 w-5" /></div>
      }
      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium truncate">{attachment.name}</div>
        <div className="text-xs text-muted-foreground">{fileSize(attachment.size || 0)}</div>
      </div>
      <button onClick={onRemove} className="p-1.5 rounded-full hover:bg-muted transition-colors" data-testid="remove-attach">
        <X className="h-3.5 w-3.5 text-muted-foreground" />
      </button>
    </div>
  );
}

/* ─── Reply context bar ───────────────────────────────────────────────── */
function ReplyBar({ replyingTo, onCancel }) {
  if (!replyingTo) return null;
  return (
    <div className="flex items-center gap-2 px-3 py-2 border-t bg-primary/5 animate-in slide-in-from-bottom-1 duration-150"
      data-testid="reply-bar">
      <div className="w-0.5 self-stretch rounded-full bg-primary" />
      <Reply className="h-3.5 w-3.5 shrink-0 text-primary" />
      <div className="flex-1 min-w-0">
        <div className="text-[11px] font-semibold text-primary">
          Replying to {replyingTo.senderName}
        </div>
        <div className="text-xs text-muted-foreground truncate">
          {replyingTo.text || (replyingTo.attachment ? `📎 ${replyingTo.attachment.name}` : '...')}
        </div>
      </div>
      <button onClick={onCancel} className="p-1 rounded-full hover:bg-muted transition-colors" data-testid="cancel-reply">
        <X className="h-3.5 w-3.5 text-muted-foreground" />
      </button>
    </div>
  );
}

/* ─── Notify toggles panel ────────────────────────────────────────────── */
function NotifyPanel({ notifySMS, notifyEmail, onToggleSMS, onToggleEmail, onClose }) {
  return (
    <div className="absolute top-full right-0 mt-1 w-64 bg-popover border rounded-xl shadow-xl z-20 p-3 animate-in fade-in zoom-in-95 duration-150"
      data-testid="notify-panel">
      <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-2">Also notify via</div>
      <button onClick={onToggleSMS}
        className="w-full flex items-center gap-2.5 p-2 rounded-lg hover:bg-muted transition-colors text-sm mb-1"
        data-testid="toggle-sms">
        <div className={`h-8 w-8 rounded-lg flex items-center justify-center ${notifySMS ? 'bg-green-100' : 'bg-muted'}`}>
          <Smartphone className={`h-4 w-4 ${notifySMS ? 'text-green-600' : 'text-muted-foreground'}`} />
        </div>
        <div className="flex-1 text-left">
          <div className="font-medium">SMS</div>
          <div className="text-xs text-muted-foreground">Text message to phone</div>
        </div>
        <div className={`h-5 w-9 rounded-full transition-colors ${notifySMS ? 'bg-green-500' : 'bg-muted-foreground/30'}`}>
          <div className={`h-4 w-4 rounded-full bg-white shadow mt-0.5 transition-transform ${notifySMS ? 'ml-4' : 'ml-0.5'}`} />
        </div>
      </button>
      <button onClick={onToggleEmail}
        className="w-full flex items-center gap-2.5 p-2 rounded-lg hover:bg-muted transition-colors text-sm"
        data-testid="toggle-email">
        <div className={`h-8 w-8 rounded-lg flex items-center justify-center ${notifyEmail ? 'bg-blue-100 dark:bg-blue-900/30' : 'bg-muted'}`}>
          <Mail className={`h-4 w-4 ${notifyEmail ? 'text-blue-600' : 'text-muted-foreground'}`} />
        </div>
        <div className="flex-1 text-left">
          <div className="font-medium">Email</div>
          <div className="text-xs text-muted-foreground">Delivered to inbox</div>
        </div>
        <div className={`h-5 w-9 rounded-full transition-colors ${notifyEmail ? 'bg-blue-500' : 'bg-muted-foreground/30'}`}>
          <div className={`h-4 w-4 rounded-full bg-white shadow mt-0.5 transition-transform ${notifyEmail ? 'ml-4' : 'ml-0.5'}`} />
        </div>
      </button>
      <p className="text-[11px] text-muted-foreground mt-2 px-1">SMS &amp; email delivery coming soon — your settings are saved.</p>
    </div>
  );
}

/* ─── Date divider ────────────────────────────────────────────────────── */
function DateDivider({ label }) {
  return (
    <div className="flex items-center gap-2 my-2">
      <div className="flex-1 h-px bg-border" />
      <span className="text-[11px] text-muted-foreground font-medium px-2">{label}</span>
      <div className="flex-1 h-px bg-border" />
    </div>
  );
}

/* ─── Main chat inner component ───────────────────────────────────────── */
function ChatInner() {
  const router = useRouter();
  const [user, setUser]             = useState(null);
  const [rooms, setRooms]           = useState([]);
  const [activeRoom, setActiveRoom] = useState(null);
  const [messages, setMessages]     = useState([]);
  const [text, setText]             = useState('');
  const [loading, setLoading]       = useState(false);
  const [search, setSearch]         = useState('');
  const [showRooms, setShowRooms]   = useState(true);
  const [view, setView]             = useState('active'); // 'active' | 'archived'
  const [replyingTo, setReplyingTo]   = useState(null);
  const [attachment, setAttachment]   = useState(null);
  const [notifySMS, setNotifySMS]     = useState(true);
  const [notifyEmail, setNotifyEmail] = useState(true);
  const [showNotify, setShowNotify]   = useState(false);
  const [unlockNeeded, setUnlockNeeded] = useState(null); // {leadId, proId, cost, balance}
  // SSE / real-time state
  const [sseStatus, setSseStatus]     = useState('idle'); // 'idle'|'connecting'|'live'|'fallback'
  const [typingUsers, setTypingUsers] = useState([]);     // [{ userId, userName }]

  const messagesEndRef  = useRef(null);
  const sseRef          = useRef(null);    // EventSource instance
  const typingTimers    = useRef({});      // userId → clearTimeout handle
  const typingDebounce  = useRef(null);
  const fileInputRef    = useRef(null);
  const notifyRef       = useRef(null);
  const inputRef        = useRef(null);
  const activeRoomRef   = useRef(null);   // track active room without stale closure
  const userRef         = useRef(null);

  // Build id→message map for thread lookups
  const msgMap = useMemo(() => Object.fromEntries(messages.map(m => [m.id, m])), [messages]);

  useEffect(() => {
    const u = JSON.parse(localStorage.getItem('pl_user') || 'null');
    if (!u) { router.push('/login'); return; }
    setUser(u);
    userRef.current = u;
    loadRooms(u);
    try {
      const prefs = JSON.parse(localStorage.getItem('pl_notify_prefs') || '{}');
      if (prefs.sms  !== undefined) setNotifySMS(prefs.sms);
      if (prefs.email !== undefined) setNotifyEmail(prefs.email);
    } catch {}
  }, []);

  // Close notify panel on outside click
  useEffect(() => {
    const handler = (e) => { if (notifyRef.current && !notifyRef.current.contains(e.target)) setShowNotify(false); };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  // Cleanup SSE on unmount
  useEffect(() => () => {
    sseRef.current?.close();
    Object.values(typingTimers.current).forEach(clearTimeout);
  }, []);

  const saveNotifyPrefs = (sms, email) => {
    localStorage.setItem('pl_notify_prefs', JSON.stringify({ sms, email }));
  };
  const toggleSMS   = () => { const v = !notifySMS;   setNotifySMS(v);   saveNotifyPrefs(v, notifyEmail); };
  const toggleEmail = () => { const v = !notifyEmail; setNotifyEmail(v); saveNotifyPrefs(notifySMS, v); };

  const loadRooms = async (u, viewParam) => {
    const v = viewParam || view;
    const archivedFlag = v === 'archived' ? 'true' : 'false';
    const r = await fetch(`/api/chat/rooms?userId=${u.id}&archived=${archivedFlag}`);
    if (r.ok) {
      const data = await r.json();
      setRooms(data);
      const roomId = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('room') : null;
      if (roomId) {
        const found = data.find(r => r.id === roomId);
        if (found) { openRoom(found, u); setShowRooms(false); }
      }
    }
  };

  const switchView = (v) => {
    setView(v);
    if (user) loadRooms(user, v);
    setActiveRoom(null);
    activeRoomRef.current = null;
    setShowRooms(true);
  };

  const toggleArchive = async (room, archived) => {
    if (!room || !user) return;
    const res = await fetch(`/api/chat/rooms/${room.id}/archive`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: user.id, archived }),
    });
    if (res.ok) {
      toast.success(archived ? 'Conversation archived' : 'Conversation restored');
      loadRooms(user, view);
      if (activeRoom?.id === room.id) {
        setActiveRoom(null);
        activeRoomRef.current = null;
        setShowRooms(true);
      }
    } else {
      toast.error('Failed to update');
    }
  };

  /* ─── Connect SSE stream for a room ─────────────────────────────────── */
  const connectSSE = useCallback((room, u) => {
    // Close any existing connection
    if (sseRef.current) {
      sseRef.current.close();
      sseRef.current = null;
    }
    setSseStatus('connecting');
    const userId = u?.id || userRef.current?.id || '';
    const url = `/api/chat/rooms/${room.id}/stream?userId=${userId}`;

    const es = new EventSource(url);
    sseRef.current = es;

    es.onopen = () => setSseStatus('live');

    es.onmessage = (e) => {
      try {
        const payload = JSON.parse(e.data);
        if (payload.type === 'connected') {
          setSseStatus('live');
        } else if (payload.type === 'message') {
          const incoming = payload.message;
          // Normalize attachments field
          const normalized = {
            ...incoming,
            attachments: Array.isArray(incoming.attachments)
              ? incoming.attachments
              : incoming.attachment ? [incoming.attachment] : [],
          };
          setMessages(prev => {
            if (prev.find(m => m.id === normalized.id)) return prev; // dedupe
            return [...prev, normalized];
          });
          // Mark as read if we're the recipient
          const currentRoom = activeRoomRef.current;
          if (currentRoom && incoming.senderId !== (userRef.current?.id)) {
            fetch(`/api/chat/rooms/${currentRoom.id}/messages?userId=${userRef.current?.id}`, { method: 'GET' })
              .catch(() => {});
          }
        } else if (payload.type === 'typing') {
          const { userId: tUid, userName } = payload;
          if (tUid === (userRef.current?.id)) return;
          setTypingUsers(prev => prev.find(x => x.userId === tUid) ? prev : [...prev, { userId: tUid, userName }]);
          // Auto-clear after 3 s
          clearTimeout(typingTimers.current[tUid]);
          typingTimers.current[tUid] = setTimeout(() => {
            setTypingUsers(prev => prev.filter(x => x.userId !== tUid));
          }, 3000);
        } else if (payload.type === 'stop_typing') {
          const { userId: tUid } = payload;
          clearTimeout(typingTimers.current[tUid]);
          setTypingUsers(prev => prev.filter(x => x.userId !== tUid));
        }
      } catch { /* malformed event */ }
    };

    es.onerror = () => {
      setSseStatus('fallback');
      // EventSource auto-reconnects; if it fails repeatedly, fall back to polling
    };
  }, []);

  const openRoom = useCallback(async (room, u) => {
    setActiveRoom(room);
    activeRoomRef.current = room;
    setShowRooms(false);
    setReplyingTo(null);
    setAttachment(null);
    setTypingUsers([]);

    // Load existing messages
    const userId = u?.id || userRef.current?.id;
    if (room?.id && userId) {
      const r = await fetch(`/api/chat/rooms/${room.id}/messages?userId=${userId}`);
      if (r.ok) setMessages(await r.json());
    }

    // Switch to SSE for real-time updates
    connectSSE(room, u || userRef.current);
  }, [connectSSE]);

  useEffect(() => { messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages]);

  /* ── File selection ── */
  const handleFileSelect = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { toast.error('Max file size is 5 MB'); return; }
    const reader = new FileReader();
    reader.onload = () => {
      setAttachment({ name: file.name, type: file.type, size: file.size, dataUrl: reader.result });
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  /* ── Typing indicator — debounced broadcast ── */
  const handleTextChange = (e) => {
    setText(e.target.value);
    if (!activeRoom || !user) return;
    // Broadcast "typing" on first keystroke
    clearTimeout(typingDebounce.current);
    fetch(`/api/chat/rooms/${activeRoom.id}/typing`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: user.id, userName: user.name, typing: true }),
    }).catch(() => {});
    // Broadcast "stop_typing" after 2 s of inactivity
    typingDebounce.current = setTimeout(() => {
      fetch(`/api/chat/rooms/${activeRoom.id}/typing`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: user.id, userName: user.name, typing: false }),
      }).catch(() => {});
    }, 2000);
  };

  /* ── Send ── */
  const sendMessage = async () => {
    if ((!text.trim() && !attachment) || !activeRoom || !user) return;
    setLoading(true);
    // Stop typing indicator immediately
    clearTimeout(typingDebounce.current);
    fetch(`/api/chat/rooms/${activeRoom.id}/typing`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: user.id, userName: user.name, typing: false }),
    }).catch(() => {});

    const notifyVia = [...(notifySMS ? ['sms'] : []), ...(notifyEmail ? ['email'] : [])];
    try {
      const res = await fetch('/api/chat/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomId: activeRoom.id,
          senderId: user.id,
          senderName: user.name,
          senderRole: user.role,
          text: text.trim(),
          replyToId: replyingTo?.id || null,
          attachment: attachment || null,
          notifyVia,
        }),
      });
      if (res.ok) {
        setText('');
        setAttachment(null);
        setReplyingTo(null);
        if (notifyVia.length > 0) {
          toast.success('Sent', { description: `Also notified via ${notifyVia.join(' & ')}` });
        }
        // If SSE isn't live (fallback mode), manually refresh messages
        if (sseStatus !== 'live') {
          const r = await fetch(`/api/chat/rooms/${activeRoom.id}/messages?userId=${user.id}`);
          if (r.ok) setMessages(await r.json());
        }
      } else if (res.status === 402) {
        // Lead-unlock gate: surface inline CTA, do not clear text
        const d = await res.json().catch(() => ({}));
        setUnlockNeeded({ leadId: d.leadId, proId: d.proId, cost: d.cost, balance: d.proBalance });
      } else toast.error('Failed to send');
    } catch {
      toast.error('Network error');
    } finally {
      setLoading(false);
    }
  };

  // ── Reveal-then-retry flow when a pro tries to send before unlocking ──
  const unlockAndRetry = async () => {
    if (!unlockNeeded) return;
    setLoading(true);
    try {
      const r = await fetch(`/api/leads/${unlockNeeded.leadId}/reveal`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ proId: unlockNeeded.proId }),
      });
      const d = await r.json();
      if (!r.ok) {
        toast.error(d.error || 'Reveal failed');
        return;
      }
      toast.success(`Lead unlocked (–${unlockNeeded.cost} credits)`);
      setUnlockNeeded(null);
      // Replay the original send
      await sendMessage();
    } finally {
      setLoading(false);
    }
  };

  const handleReply = (msg) => {
    setReplyingTo(msg);
    inputRef.current?.focus();
  };

  const handleKey = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
  };

  const getRoomName = (room) => room?.otherProfile?.businessName || room?.otherUser?.name || 'Unknown';

  const filteredRooms = rooms.filter(r =>
    !search || getRoomName(r).toLowerCase().includes(search.toLowerCase())
  );

  /* ── Group messages by date for dividers ── */
  const groupedMessages = useMemo(() => {
    const groups = [];
    let lastDate = '';
    messages.forEach(msg => {
      const d = fmtDate(msg.createdAt);
      if (d !== lastDate) { groups.push({ type: 'divider', label: d }); lastDate = d; }
      groups.push({ type: 'message', msg });
    });
    return groups;
  }, [messages]);

  if (!user) return (
    <div className="min-h-screen"><Header />
      <div className="flex items-center justify-center py-20">
        <MessageSquare className="h-10 w-10 mx-auto mb-3 text-muted-foreground opacity-40" />
      </div>
    </div>
  );

  const notifyCount = (notifySMS ? 1 : 0) + (notifyEmail ? 1 : 0);

  return (
    <div className="min-h-screen flex flex-col">
      <Header />
      <div className="flex-1 container mx-auto px-0 md:px-4 py-0 md:py-6 max-w-6xl">
        <div className="flex h-[calc(100vh-80px)] md:h-[calc(100vh-144px)] border rounded-none md:rounded-2xl overflow-hidden">

          {/* ─── Sidebar ─── */}
          <div className={`${showRooms ? 'flex' : 'hidden md:flex'} flex-col w-full md:w-72 border-r bg-background`}
            data-testid="chat-sidebar">
            <div className="p-4 border-b">
              <h2 className="font-black text-base mb-3 font-outfit">Messages</h2>
              <div className="flex gap-1 mb-3" data-testid="chat-view-tabs">
                <button
                  onClick={() => switchView('active')}
                  className={`flex-1 text-xs font-medium py-1.5 rounded-lg transition-colors ${view === 'active' ? 'text-white' : 'bg-muted text-muted-foreground'}`}
                  style={view === 'active' ? { background: 'hsl(var(--primary))' } : {}}
                  data-testid="tab-active-rooms"
                >
                  Active
                </button>
                <button
                  onClick={() => switchView('archived')}
                  className={`flex-1 text-xs font-medium py-1.5 rounded-lg transition-colors flex items-center justify-center gap-1 ${view === 'archived' ? 'text-white' : 'bg-muted text-muted-foreground'}`}
                  style={view === 'archived' ? { background: 'hsl(var(--primary))' } : {}}
                  data-testid="tab-archived-rooms"
                >
                  <Archive className="h-3 w-3" />Archived
                </button>
              </div>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                <Input value={search} onChange={e => setSearch(e.target.value)}
                  placeholder="Search conversations" className="pl-8 text-sm" data-testid="chat-search" />
              </div>
            </div>
            <div className="flex-1 overflow-auto">
              {filteredRooms.length === 0 && (
                <div className="p-6 text-center text-sm text-muted-foreground">
                  <MessageSquare className="h-8 w-8 mx-auto mb-2 opacity-40" />
                  {rooms.length === 0 ? 'No conversations yet. Browse pros and start chatting!' : 'No results'}
                </div>
              )}
              {filteredRooms.map(room => (
                <div key={room.id} className={`group relative border-b ${activeRoom?.id === room.id ? 'bg-primary/5 border-l-2' : ''}`}
                  style={activeRoom?.id === room.id ? { borderLeftColor: 'hsl(var(--primary))' } : {}}
                  data-testid={`room-${room.id}`}>
                  <button onClick={() => openRoom(room, user)}
                    className="w-full text-left p-4 pr-10 hover:bg-muted/50 transition-colors">
                    <div className="flex items-center gap-3">
                      <div className="h-10 w-10 rounded-full flex items-center justify-center text-sm font-bold shrink-0 bg-secondary text-secondary-foreground">
                        {getRoomName(room)[0]?.toUpperCase() || '?'}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between">
                          <div className="font-medium text-sm truncate">{getRoomName(room)}</div>
                          {room.unreadCount > 0 && view === 'active' && (
                            <Badge className="shrink-0 ml-2 h-5 min-w-5 flex items-center justify-center text-[10px] bg-primary text-white">{room.unreadCount}</Badge>
                          )}
                        </div>
                        <div className="text-xs text-muted-foreground truncate">
                          {room.lastMessage?.startsWith('📎') ? room.lastMessage : (room.lastMessage || 'No messages')}
                        </div>
                      </div>
                    </div>
                  </button>
                  <button
                    onClick={(e) => { e.stopPropagation(); toggleArchive(room, view === 'active'); }}
                    className="absolute top-1/2 -translate-y-1/2 right-2 p-1.5 rounded-md hover:bg-muted text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity"
                    title={view === 'active' ? 'Archive' : 'Restore'}
                    data-testid={`archive-btn-${room.id}`}
                  >
                    {view === 'active' ? <Archive className="h-3.5 w-3.5" /> : <ArchiveRestore className="h-3.5 w-3.5" />}
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* ─── Chat panel ─── */}
          <div className={`${!showRooms ? 'flex' : 'hidden md:flex'} flex-1 flex-col bg-background`}>

            {!activeRoom ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center p-8">
                <MessageSquare className="h-12 w-12 mb-4 opacity-30" />
                <h3 className="font-bold text-lg mb-1">Your messages</h3>
                <p className="text-sm text-muted-foreground">Select a conversation or browse pros to start chatting.</p>
              </div>
            ) : (
              <>
                {/* Chat header */}
                <div className="px-4 py-3 border-b flex items-center gap-3">
                  <Button variant="ghost" size="icon" className="md:hidden -ml-1" onClick={() => setShowRooms(true)}>
                    <ArrowLeft className="h-4 w-4" />
                  </Button>
                  <div className="h-9 w-9 rounded-full flex items-center justify-center font-bold shrink-0 bg-secondary">
                    {getRoomName(activeRoom)[0]?.toUpperCase() || '?'}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-semibold text-sm leading-tight">{getRoomName(activeRoom)}</div>
                    <div className="flex items-center gap-1.5">
                      {/* SSE connection status dot */}
                      <span
                        data-testid="sse-status"
                        className={`inline-block h-2 w-2 rounded-full transition-colors ${
                          sseStatus === 'live' ? 'bg-green-500 animate-pulse' :
                          sseStatus === 'connecting' ? 'bg-yellow-400 animate-pulse' :
                          sseStatus === 'fallback' ? 'bg-orange-400' : 'bg-muted-foreground/30'
                        }`}
                        title={sseStatus === 'live' ? 'Real-time connected' : sseStatus === 'connecting' ? 'Connecting…' : sseStatus === 'fallback' ? 'Reconnecting…' : ''}
                      />
                      <span className="text-xs text-muted-foreground">
                        {activeRoom.otherUser?.role === 'pro' ? 'Professional' : 'Client'}
                        {sseStatus === 'live' && <span className="text-green-600 ml-1">· Live</span>}
                        {sseStatus === 'fallback' && <span className="text-orange-500 ml-1">· Reconnecting</span>}
                      </span>
                    </div>
                  </div>

                  {/* Archive toggle (chat header) */}
                  <button
                    onClick={() => toggleArchive(activeRoom, view === 'active')}
                    className="px-2.5 py-1.5 rounded-lg border text-xs font-medium hover:bg-muted transition-colors flex items-center gap-1.5"
                    title={view === 'active' ? 'Archive conversation' : 'Restore conversation'}
                    data-testid="header-archive-btn"
                  >
                    {view === 'active' ? <Archive className="h-3.5 w-3.5" /> : <ArchiveRestore className="h-3.5 w-3.5" />}
                    <span className="hidden sm:inline">{view === 'active' ? 'Archive' : 'Restore'}</span>
                  </button>

                  {/* SMS/Email notify toggle */}
                  <div className="relative" ref={notifyRef}>
                    <button
                      onClick={() => setShowNotify(s => !s)}
                      className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium hover:bg-muted transition-colors"
                      data-testid="notify-toggle-btn">
                      <span className="flex items-center gap-1">
                        {notifySMS && <Smartphone className="h-3.5 w-3.5 text-green-500" />}
                        {notifyEmail && <Mail className="h-3.5 w-3.5 text-blue-500" />}
                        {notifyCount === 0 && <Info className="h-3.5 w-3.5 text-muted-foreground" />}
                      </span>
                      <span className="hidden sm:inline text-muted-foreground">
                        {notifyCount > 0 ? `+${notifyCount} notify` : 'Notify off'}
                      </span>
                      <ChevronDown className="h-3 w-3 text-muted-foreground" />
                    </button>
                    {showNotify && (
                      <NotifyPanel
                        notifySMS={notifySMS} notifyEmail={notifyEmail}
                        onToggleSMS={toggleSMS} onToggleEmail={toggleEmail}
                        onClose={() => setShowNotify(false)}
                      />
                    )}
                  </div>
                </div>

                {/* Messages area */}
                <div className="flex-1 overflow-auto px-4 py-3 space-y-1" data-testid="messages-area">
                  {groupedMessages.length === 0 && (
                    <div className="text-center text-sm text-muted-foreground py-8">No messages yet. Say hello!</div>
                  )}
                  {groupedMessages.map((item, i) =>
                    item.type === 'divider'
                      ? <DateDivider key={`div-${i}`} label={item.label} />
                      : <MessageBubble
                          key={item.msg.id}
                          msg={item.msg}
                          isOwn={item.msg.senderId === user.id}
                          msgMap={msgMap}
                          onReply={handleReply}
                          isLast={i === groupedMessages.length - 1}
                        />
                  )}

                  {/* Typing indicator */}
                  {typingUsers.length > 0 && (
                    <div className="flex items-end gap-1.5" data-testid="typing-indicator">
                      <div className="h-7 w-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 mb-0.5 bg-secondary">
                        {typingUsers[0].userName?.[0]?.toUpperCase() || '?'}
                      </div>
                      <div className="bg-muted rounded-2xl rounded-bl-none px-4 py-2.5 flex items-center gap-1">
                        <span className="h-1.5 w-1.5 bg-muted-foreground/60 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                        <span className="h-1.5 w-1.5 bg-muted-foreground/60 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                        <span className="h-1.5 w-1.5 bg-muted-foreground/60 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
                      </div>
                    </div>
                  )}

                  <div ref={messagesEndRef} />
                </div>

                {/* Input area */}
                <div className="border-t">
                  <ReplyBar replyingTo={replyingTo} onCancel={() => setReplyingTo(null)} />
                  <AttachPreview attachment={attachment} onRemove={() => setAttachment(null)} />
                  {/* Lead-unlock CTA — pros must reveal a lead before sending */}
                  {unlockNeeded && (
                    <div
                      className="m-3 mb-0 p-3 rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-700/60 flex items-center justify-between gap-3 flex-wrap"
                      data-testid="chat-unlock-cta"
                    >
                      <div className="text-xs">
                        <div className="font-semibold text-amber-800 dark:text-amber-200">
                          Unlock the lead to start messaging
                        </div>
                        <div className="text-amber-700 dark:text-amber-300">
                          {unlockNeeded.cost} credits · Your balance: {unlockNeeded.balance}{' '}
                          {unlockNeeded.balance < unlockNeeded.cost && ' — top up first'}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setUnlockNeeded(null)}
                          data-testid="chat-unlock-cancel"
                        >
                          Cancel
                        </Button>
                        <Button
                          size="sm"
                          onClick={unlockAndRetry}
                          disabled={loading || unlockNeeded.balance < unlockNeeded.cost}
                          className="btn-primary"
                          data-testid="chat-unlock-confirm"
                        >
                          Unlock & send ({unlockNeeded.cost} cr.)
                        </Button>
                      </div>
                    </div>
                  )}
                  <div className="flex items-end gap-2 p-3">
                    {/* Attach button */}
                    <input ref={fileInputRef} type="file" className="hidden" data-testid="file-input"
                      accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx,.txt"
                      onChange={handleFileSelect} />
                    <button
                      onClick={() => fileInputRef.current?.click()}
                      className="flex items-center justify-center h-9 w-9 rounded-xl border hover:bg-muted transition-colors shrink-0"
                      data-testid="attach-btn" title="Attach file">
                      <Paperclip className="h-4 w-4 text-muted-foreground" />
                    </button>

                    {/* Text input */}
                    <Input
                      ref={inputRef}
                      value={text}
                      onChange={handleTextChange}
                      onKeyDown={handleKey}
                      placeholder={replyingTo ? `Reply to ${replyingTo.senderName}…` : 'Type a message…'}
                      className="flex-1 rounded-xl"
                      disabled={loading}
                      data-testid="message-input"
                    />

                    {/* Send button */}
                    <Button onClick={sendMessage}
                      disabled={loading || (!text.trim() && !attachment)}
                      className="btn-primary h-9 w-9 rounded-xl p-0 shrink-0"
                      data-testid="send-btn">
                      <Send className="h-4 w-4" />
                    </Button>
                  </div>
                  <p className="text-[11px] text-muted-foreground px-4 pb-2">
                    Enter to send · Shift+Enter new line
                    {sseStatus === 'live' && <span className="ml-2 text-green-600 opacity-80">· Real-time</span>}
                    {(notifySMS || notifyEmail) && (
                      <span className="ml-2 opacity-60">
                        · Also via {[notifySMS && 'SMS', notifyEmail && 'email'].filter(Boolean).join(' & ')}
                      </span>
                    )}
                  </p>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function ChatPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen">
        <div className="p-10 text-center text-muted-foreground">Loading messages…</div>
      </div>
    }>
      <ChatInner />
    </Suspense>
  );
}
