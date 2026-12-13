import { useState, useRef, useEffect } from 'react'
import { Waves, Search, MoreVertical, Edit, MessageSquare, CircleDashed, Phone, Settings, Pin, BellOff, Trash2, Plus, X, Star, CheckCheck, LogOut, Users, Video, PhoneIncoming, PhoneMissed, PhoneOutgoing } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useChat } from '../../context/ChatContext'
import { useCall } from '../../context/CallContext'
import { supabase } from '../../lib/supabase'
import Avatar from '../ui/Avatar'
import { format, isToday, isYesterday } from 'date-fns'

function formatTime(dateStr) {
  if (!dateStr) return ''
  const date = new Date(dateStr)
  if (isToday(date)) return format(date, 'HH:mm')
  if (isYesterday(date)) return 'Yesterday'
  return format(date, 'dd/MM/yy')
}

function getPreview(msg) {
  if (!msg) return 'No messages yet'
  if (msg.deleted_at) return '🚫 This message was deleted'
  if (msg.message_type === 'image') return '📷 Photo'
  if (msg.message_type === 'video') return '🎥 Video'
  if (msg.message_type === 'voice') return '🎙️ Voice note'
  if (msg.message_type === 'document') return '📄 Document'
  return msg.content || ''
}

function formatDuration(sec) {
  if (!sec || sec === 0) return ''
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return m > 0 ? `${m}m ${s}s` : `${s}s`
}

export default function Sidebar({ activeTab, setActiveTab, onNewChat, onNewGroup, onOpenSettings, onOpenStarred }) {
  const { user, signOut } = useAuth()
  const { conversations, activeConversation, setActiveConversation, searchQuery, setSearchQuery, togglePinConversation, fetchConversations, onlineUsers } = useChat()
  const { startCall } = useCall()
  const [contextMenu, setContextMenu] = useState(null)
  const [headerMenu, setHeaderMenu] = useState(false)
  const [callHistory, setCallHistory] = useState([])
  const [loadingCalls, setLoadingCalls] = useState(false)
  const contextMenuRef = useRef()
  const headerMenuRef = useRef()

  useEffect(() => {
    const handler = (e) => {
      if (contextMenuRef.current && !contextMenuRef.current.contains(e.target)) setContextMenu(null)
      if (headerMenuRef.current && !headerMenuRef.current.contains(e.target)) setHeaderMenu(false)
    }
    document.addEventListener('pointerdown', handler)
    return () => document.removeEventListener('pointerdown', handler)
  }, [])

  useEffect(() => {
    if (activeTab === 'calls') fetchCallHistory()
  }, [activeTab])

  async function fetchCallHistory() {
    if (!user) return
    setLoadingCalls(true)
    const { data: calls } = await supabase
      .from('calls')
      .select('*')
      .or(`caller_id.eq.${user.id},receiver_id.eq.${user.id}`)
      .order('created_at', { ascending: false })
      .limit(50)

    const raw = calls || []
    const userIds = new Set()
    raw.forEach(c => {
      if (c.caller_id) userIds.add(c.caller_id)
      if (c.receiver_id) userIds.add(c.receiver_id)
    })

    let profMap = {}
    if (userIds.size > 0) {
      const { data: profs } = await supabase
        .from('profiles')
        .select('id, display_name, avatar_url')
        .in('id', Array.from(userIds))
      if (profs) profMap = Object.fromEntries(profs.map(p => [p.id, p]))
    }

    const populated = raw.map(c => ({
      ...c,
      caller: profMap[c.caller_id] || null,
      receiver: profMap[c.receiver_id] || null,
    }))

    setCallHistory(populated)
    setLoadingCalls(false)
  }

  async function deleteCallRecord(callId) {
    await supabase.from('calls').delete().eq('id', callId)
    setCallHistory(prev => prev.filter(c => c.id !== callId))
  }

  async function clearAllCallHistory() {
    await supabase.from('calls').delete().or(`caller_id.eq.${user.id},receiver_id.eq.${user.id}`)
    setCallHistory([])
    setHeaderMenu(false)
  }

  const filtered = conversations.filter(conv => {
    if (!searchQuery) return true
    const name = conv.is_group ? conv.name : conv.other_user?.display_name || ''
    return name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (conv.last_message?.content || '').toLowerCase().includes(searchQuery.toLowerCase())
  })

  async function handleDeleteConversation(convId) {
    await supabase.from('conversation_members').delete().eq('conversation_id', convId).eq('user_id', user.id)
    fetchConversations()
    if (activeConversation?.id === convId) setActiveConversation(null)
    setContextMenu(null)
  }

  async function handleMarkAllRead() {
    const now = new Date().toISOString()
    await Promise.all(conversations.map(conv =>
      supabase.from('conversation_members').update({ last_read_at: now })
        .eq('conversation_id', conv.id).eq('user_id', user.id)
    ))
    fetchConversations()
    setHeaderMenu(false)
  }

  const tabs = [
    { id: 'chats', icon: MessageSquare, label: 'Chats' },
    { id: 'status', icon: CircleDashed, label: 'Status' },
    { id: 'calls', icon: Phone, label: 'Calls' },
  ]

  return (
    <div className="sidebar">
      {/* Header */}
      <div className="sidebar-header">
        <div className="sidebar-logo">
          <div className="sidebar-logo-icon"><Waves size={20} color="white" /></div>
          <span className="sidebar-logo-text">WaveChat</span>
        </div>
        <div className="sidebar-header-actions">
          {activeTab === 'chats' && (
            <button className="icon-btn" onClick={onNewChat} title="New chat"><Edit size={18} /></button>
          )}
          <div style={{ position: 'relative' }} ref={headerMenuRef}>
            <button className="icon-btn" onClick={() => setHeaderMenu(p => !p)}><MoreVertical size={18} /></button>
            {headerMenu && (
              <div className="dropdown" style={{ right: 0, top: '36px', minWidth: '210px' }}>
                <div className="dropdown-item" onClick={() => { onNewGroup(); setHeaderMenu(false) }}>
                  <Users size={15} /> New group
                </div>
                <div className="dropdown-item" onClick={() => { onOpenStarred(); setHeaderMenu(false) }}>
                  <Star size={15} /> Starred messages
                </div>
                <div className="dropdown-item" onClick={handleMarkAllRead}>
                  <CheckCheck size={15} /> Mark all as read
                </div>
                {activeTab === 'calls' && callHistory.length > 0 && (
                  <div className="dropdown-item danger" onClick={clearAllCallHistory}>
                    <Trash2 size={15} /> Clear call history
                  </div>
                )}
                <div className="dropdown-item" onClick={() => { onOpenSettings(); setHeaderMenu(false) }}>
                  <Settings size={15} /> Settings
                </div>
                <div style={{ height: 1, background: 'var(--border)', margin: '4px 0' }} />
                <div className="dropdown-item danger" onClick={() => { signOut(); setHeaderMenu(false) }}>
                  <LogOut size={15} /> Log out
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Nav Tabs */}
      <div className="nav-tabs">
        {tabs.map(tab => (
          <div key={tab.id} className={`nav-tab ${activeTab === tab.id ? 'active' : ''}`}
            onClick={() => setActiveTab(tab.id)}>
            <tab.icon size={18} /><span>{tab.label}</span>
          </div>
        ))}
      </div>

      {/* Search - only for chats */}
      {activeTab === 'chats' && (
        <div className="search-container">
          <div className="search-input-wrap">
            <Search size={15} color="var(--text-muted)" />
            <input placeholder="Search chats or messages..." value={searchQuery} onChange={e => setSearchQuery(e.target.value)} />
            {searchQuery && (
              <button className="icon-btn" style={{ width: 20, height: 20 }} onClick={() => setSearchQuery('')}><X size={14} /></button>
            )}
          </div>
        </div>
      )}

      {/* Content */}
      <div className="chat-list" style={{ position: 'relative' }}>

        {/* ── CHATS TAB ── */}
        {activeTab === 'chats' && (
          <>
            {filtered.length === 0 && (
              <div style={{ padding: '40px 20px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '13px' }}>
                {searchQuery ? 'No results found' : 'No conversations yet'}
              </div>
            )}
            {filtered.map(conv => {
              const name = conv.is_group ? conv.name : conv.other_user?.display_name || 'Unknown'
              const avatarUrl = conv.is_group ? conv.group_avatar_url : conv.other_user?.avatar_url
              const isOnline = onlineUsers.has(conv.other_user?.id)
              const isActive = activeConversation?.id === conv.id
              return (
                <div key={conv.id}
                  className={`chat-item ${isActive ? 'active' : ''} ${conv.pinned ? 'pinned' : ''}`}
                  onClick={() => setActiveConversation(conv)}
                  onContextMenu={e => { e.preventDefault(); setContextMenu({ conv, x: e.clientX, y: e.clientY }) }}>
                  <Avatar src={avatarUrl} name={name} size={12} showOnline={!conv.is_group} isOnline={isOnline} />
                  <div className="chat-item-info">
                    <div className="chat-item-top">
                      <span className="chat-item-name truncate">
                        {conv.pinned && <Pin size={11} style={{ display: 'inline', marginRight: 4, opacity: 0.5 }} />}
                        {name}
                      </span>
                      <span className="chat-item-time">{formatTime(conv.last_message?.created_at || conv.created_at)}</span>
                    </div>
                    <div className="chat-item-bottom">
                      <span className="chat-item-preview">{getPreview(conv.last_message)}</span>
                      {conv.unread_count > 0 && (
                        <span className="unread-badge">{conv.unread_count > 99 ? '99+' : conv.unread_count}</span>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
            <div className="fab" onClick={onNewChat} title="New chat"><Plus size={22} /></div>
          </>
        )}

        {/* ── STATUS TAB ── */}
        {activeTab === 'status' && (
          <div className="empty-state" style={{ paddingTop: '60px' }}>
            <div className="empty-state-icon"><CircleDashed size={32} /></div>
            <div className="empty-state-title">Status</div>
            <div className="empty-state-sub">Status updates will appear here</div>
          </div>
        )}

        {/* ── CALLS TAB ── */}
        {activeTab === 'calls' && (
          <>
            {loadingCalls && (
              <div style={{ display: 'flex', justifyContent: 'center', padding: 40 }}>
                <div className="spinner" />
              </div>
            )}
            {!loadingCalls && callHistory.length === 0 && (
              <div className="empty-state" style={{ paddingTop: '60px' }}>
                <div className="empty-state-icon"><Phone size={32} /></div>
                <div className="empty-state-title">No recent calls</div>
                <div className="empty-state-sub">Call history will appear here</div>
              </div>
            )}
            {!loadingCalls && callHistory.map(call => {
              const isOutgoing = call.caller_id === user.id
              const other = isOutgoing ? call.receiver : call.caller
              const isMissed = call.status === 'missed'
              const isDeclined = call.status === 'declined'

              return (
                <div key={call.id} className="chat-item" style={{ alignItems: 'center' }}>
                  <Avatar src={other?.avatar_url} name={other?.display_name} size={12} />
                  <div className="chat-item-info">
                    <div className="chat-item-top">
                      <span className="chat-item-name" style={{ color: isMissed && !isOutgoing ? 'var(--danger)' : 'var(--text-primary)' }}>
                        {other?.display_name || 'Unknown'}
                      </span>
                      <span className="chat-item-time">{formatTime(call.created_at)}</span>
                    </div>
                    <div className="chat-item-bottom" style={{ gap: 6 }}>
                      {/* Direction icon */}
                      {isOutgoing
                        ? <PhoneOutgoing size={13} color="var(--accent)" />
                        : isMissed
                          ? <PhoneMissed size={13} color="var(--danger)" />
                          : <PhoneIncoming size={13} color="var(--online)" />
                      }
                      <span className="chat-item-preview" style={{ color: isMissed && !isOutgoing ? 'var(--danger)' : undefined }}>
                        {call.call_type === 'video' ? '📹' : '📞'}
                        {' '}
                        {isMissed ? 'Missed' : isDeclined ? 'Declined' : call.status === 'completed' ? formatDuration(call.duration_seconds) : call.status}
                      </span>
                    </div>
                  </div>
                  {/* Action buttons */}
                  <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                    <button
                      className="icon-btn"
                      title={`${call.call_type} call`}
                      onClick={() => {
                        const conv = conversations.find(c => c.id === call.conversation_id)
                        if (conv && other) startCall(other, call.conversation_id, call.call_type)
                      }}
                    >
                      {call.call_type === 'video' ? <Video size={16} color="var(--accent)" /> : <Phone size={16} color="var(--accent)" />}
                    </button>
                    <button
                      className="icon-btn"
                      title="Delete"
                      onClick={() => deleteCallRecord(call.id)}
                    >
                      <Trash2 size={15} color="var(--danger)" />
                    </button>
                  </div>
                </div>
              )
            })}
          </>
        )}
      </div>

      {/* Right-click context menu */}
      {contextMenu && (
        <div ref={contextMenuRef} className="dropdown" style={{ top: contextMenu.y, left: contextMenu.x, position: 'fixed' }}>
          <div className="dropdown-item" onClick={() => { togglePinConversation(contextMenu.conv.id, contextMenu.conv.pinned); setContextMenu(null) }}>
            <Pin size={14} /> {contextMenu.conv.pinned ? 'Unpin' : 'Pin chat'}
          </div>
          <div className="dropdown-item" onClick={() => setContextMenu(null)}>
            <BellOff size={14} /> Mute notifications
          </div>
          <div className="dropdown-item" onClick={() => { onOpenStarred(); setContextMenu(null) }}>
            <Star size={14} /> Starred messages
          </div>
          <div style={{ height: 1, background: 'var(--border)', margin: '4px 0' }} />
          <div className="dropdown-item danger" onClick={() => handleDeleteConversation(contextMenu.conv.id)}>
            <Trash2 size={14} /> Delete chat
          </div>
        </div>
      )}
    </div>
  )
}