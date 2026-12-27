import { useState, useRef, useEffect } from 'react'
import { Waves, Search, MoreVertical, Edit, MessageSquare, CircleDashed, Phone, Settings, Pin, BellOff, Trash2, Plus, X, Star, CheckCheck, LogOut, Users, Video, ArrowDownLeft, ArrowUpRight, Laptop, Disc } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useChat } from '../../context/ChatContext'
import { useCall } from '../../context/CallContext'
import { supabase } from '../../lib/supabase'
import { listRecordings, RECORDINGS_CHANGED_EVENT } from '../../lib/callRecordingStore'
import Avatar from '../ui/Avatar'
import StatusTab from './StatusTab'
import CallRecordingsList from './CallRecordingsList'
import { format, isToday, isYesterday } from 'date-fns'

function formatTime(dateStr) {
  if (!dateStr) return ''
  const date = new Date(dateStr)
  if (isToday(date)) return format(date, 'HH:mm')
  if (isYesterday(date)) return 'Yesterday'
  return format(date, 'dd/MM/yy')
}

function formatCallDateTime(dateStr) {
  if (!dateStr) return ''
  const date = new Date(dateStr)
  if (isNaN(date.getTime())) return ''
  if (isToday(date)) return `Today, ${format(date, 'HH:mm')}`
  if (isYesterday(date)) return `Yesterday, ${format(date, 'HH:mm')}`
  return format(date, 'dd/MM/yy, HH:mm')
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

export default function Sidebar({ activeTab, setActiveTab, onNewChat, onNewGroup, onOpenSettings, onOpenLinkedDevices, onOpenStarred }) {
  const { user, profile, signOut } = useAuth()
  const { conversations, activeConversation, setActiveConversation, searchQuery, setSearchQuery, togglePinConversation, mutedConvIds, toggleMuteConversation, fetchConversations, markAllAsRead, deleteConversations, onlineUsers } = useChat()
  const { startCall } = useCall()
  const [contextMenu, setContextMenu] = useState(null)
  const [headerMenu, setHeaderMenu] = useState(false)
  const [callHistory, setCallHistory] = useState([])
  const [loadingCalls, setLoadingCalls] = useState(false)
  const [callsSubTab, setCallsSubTab] = useState('history') // 'history' | 'recordings'
  const [recordingsCount, setRecordingsCount] = useState(0)
  const [openCallMenuId, setOpenCallMenuId] = useState(null)
  const [sidebarError, setSidebarError] = useState('')
  const contextMenuRef = useRef()
  const headerMenuRef = useRef()

  useEffect(() => {
    const handler = (e) => {
      if (contextMenuRef.current && !contextMenuRef.current.contains(e.target)) setContextMenu(null)
      if (headerMenuRef.current && !headerMenuRef.current.contains(e.target)) setHeaderMenu(false)
      if (!e.target.closest?.('.call-log-menu-wrap')) setOpenCallMenuId(null)
    }
    document.addEventListener('pointerdown', handler)
    return () => document.removeEventListener('pointerdown', handler)
  }, [])

  useEffect(() => {
    if (activeTab === 'calls') {
      fetchCallHistory()
      refreshRecordingsCount()
    }
  }, [activeTab, user?.id])

  useEffect(() => {
    if (!user?.id) return
    const onChanged = () => refreshRecordingsCount()
    window.addEventListener(RECORDINGS_CHANGED_EVENT, onChanged)
    return () => window.removeEventListener(RECORDINGS_CHANGED_EVENT, onChanged)
  }, [user?.id])

  async function refreshRecordingsCount() {
    if (!user?.id) { setRecordingsCount(0); return }
    try {
      const list = await listRecordings(user.id)
      setRecordingsCount(list.length)
    } catch {
      setRecordingsCount(0)
    }
  }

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
    const { error } = await supabase.from('calls').delete().eq('id', callId)
    if (error) { setSidebarError('Could not delete call record.'); return }
    setCallHistory(prev => prev.filter(c => c.id !== callId))
  }

  async function clearAllCallHistory() {
    const { error } = await supabase.from('calls').delete().or(`caller_id.eq.${user.id},receiver_id.eq.${user.id}`)
    if (error) { setSidebarError('Could not clear call history.'); return }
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
    const res = await deleteConversations([convId])
    if (res?.error) setSidebarError('Could not delete chat.')
    setContextMenu(null)
  }

  async function handleMarkAllRead() {
    const res = await markAllAsRead()
    if (res?.error) setSidebarError('Could not mark chats as read.')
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
                <div className="dropdown-item" onClick={() => { onOpenLinkedDevices?.(); setHeaderMenu(false) }}>
                  <Laptop size={15} /> Linked devices
                </div>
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
      <div className="nav-tabs" role="tablist">
        {tabs.map(tab => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            className={`nav-tab ${activeTab === tab.id ? 'active' : ''}`}
            onClick={() => setActiveTab(tab.id)}
          >
            <tab.icon size={18} /><span>{tab.label}</span>
          </button>
        ))}
      </div>

      {/* Search - only for chats */}
      {activeTab === 'chats' && (
        <div className="search-container">
          <div className="search-input-wrap">
            <Search size={15} color="var(--text-muted)" />
            <input placeholder="Search chats or messages..." value={searchQuery} onChange={e => setSearchQuery(e.target.value)} />
            {searchQuery && (
              <button type="button" className="icon-btn" style={{ width: 28, height: 28, minWidth: 28, minHeight: 28 }} onClick={() => setSearchQuery('')} title="Clear search"><X size={15} /></button>
            )}
          </div>
        </div>
      )}

      {/* Content */}
      <div className="chat-list" style={{ position: 'relative', paddingBottom: (activeTab === 'chats' || activeTab === 'calls') ? 84 : 16 }}>
        {sidebarError && (
          <div style={{
            margin: '8px 12px', padding: '8px 10px', borderRadius: 8,
            background: 'rgba(239,68,68,0.12)', color: 'var(--danger)',
            fontSize: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          }}>
            <span>{sidebarError}</span>
            <button type="button" className="icon-btn" style={{ width: 28, height: 28, minWidth: 28, minHeight: 28 }} onClick={() => setSidebarError('')} title="Dismiss"><X size={14} /></button>
          </div>
        )}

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
              const hidePhoto = !conv.is_group && conv.other_user?.privacy_profile_photo === 'nobody'
              const avatarUrl = conv.is_group ? conv.group_avatar_url : (hidePhoto ? null : conv.other_user?.avatar_url)
              const isOnline = onlineUsers.has(conv.other_user?.id)
              const isActive = activeConversation?.id === conv.id
              const isMuted = mutedConvIds?.has(conv.id)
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
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        {isMuted && <BellOff size={12} style={{ opacity: 0.5 }} />}
                        {conv.unread_count > 0 && (
                          <span className="unread-badge">{conv.unread_count > 99 ? '99+' : conv.unread_count}</span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )
            })}
          </>
        )}

        {/* ── STATUS TAB ── */}
        {activeTab === 'status' && (
          <StatusTab profile={profile} wavechatUserId={user?.id || ''} />
        )}

        {/* ── CALLS TAB (WhatsApp-style) ── */}
        {activeTab === 'calls' && (
          <div className="calls-tab-root">
            <div className="calls-subnav" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={callsSubTab === 'history'}
                className={`calls-subnav-btn${callsSubTab === 'history' ? ' active' : ''}`}
                onClick={() => setCallsSubTab('history')}
              >
                <Phone size={14} />
                <span>Recent</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={callsSubTab === 'recordings'}
                className={`calls-subnav-btn${callsSubTab === 'recordings' ? ' active' : ''}`}
                onClick={() => setCallsSubTab('recordings')}
              >
                <Disc size={14} />
                <span>Recordings</span>
                {recordingsCount > 0 && (
                  <span className="calls-subnav-badge">{recordingsCount > 99 ? '99+' : recordingsCount}</span>
                )}
              </button>
            </div>

            {callsSubTab === 'recordings' ? (
              <CallRecordingsList userId={user?.id} />
            ) : (
              <>
                {loadingCalls && (
                  <div style={{ display: 'flex', justifyContent: 'center', padding: 40 }}>
                    <div className="spinner" />
                  </div>
                )}

                {!loadingCalls && callHistory.length === 0 && (
                  <div className="empty-state" style={{ paddingTop: '56px' }}>
                    <div className="empty-state-icon"><Phone size={32} /></div>
                    <div className="empty-state-title">No recent calls</div>
                    <div className="empty-state-sub">Start a voice or video call from any chat</div>
                  </div>
                )}

                {!loadingCalls && callHistory.length > 0 && (
                  <>
                    <div className="calls-section-header">
                      <span>Recent</span>
                      <button
                        type="button"
                        className="calls-clear-link"
                        onClick={clearAllCallHistory}
                      >
                        Clear all
                      </button>
                    </div>
                    {callHistory.map(call => {
                      const isOutgoing = call.caller_id === user.id
                      const other = isOutgoing ? call.receiver : call.caller
                      const isMissed = call.status === 'missed'
                      const isDeclined = call.status === 'declined'
                      const isMissedIncoming = isMissed && !isOutgoing
                      const isVideo = call.call_type === 'video'
                      const durationLabel = call.status === 'completed' ? formatDuration(call.duration_seconds) : ''
                      const statusText = isMissed
                        ? 'Missed'
                        : isDeclined
                          ? 'Declined'
                          : durationLabel || (call.status || '')

                      const startThisCall = (typeOverride) => {
                        const conv = conversations.find(c => c.id === call.conversation_id)
                        if (conv && other) {
                          startCall(other, call.conversation_id, typeOverride || call.call_type)
                        } else if (other && call.conversation_id) {
                          startCall(other, call.conversation_id, typeOverride || call.call_type)
                        }
                        setOpenCallMenuId(null)
                      }

                      return (
                        <div key={call.id} className="call-log-row">
                          <Avatar src={other?.avatar_url} name={other?.display_name} size={12} />
                          <div className="call-log-info">
                            <div className={`call-log-name${isMissedIncoming ? ' missed' : ''}`}>
                              {other?.display_name || 'Unknown'}
                            </div>
                            <div className="call-log-meta">
                              {isOutgoing
                                ? <ArrowUpRight size={14} className="call-dir-icon out" />
                                : <ArrowDownLeft size={14} className={`call-dir-icon${isMissedIncoming || isDeclined ? ' missed' : ' in'}`} />
                              }
                              <span className="call-log-meta-text">
                                {formatCallDateTime(call.created_at)}
                                {statusText ? ` · ${statusText}` : ''}
                              </span>
                            </div>
                          </div>

                          <div className="call-log-actions">
                            <button
                              type="button"
                              className="call-log-callback-btn"
                              title={isVideo ? 'Video call' : 'Voice call'}
                              aria-label={isVideo ? `Video call ${other?.display_name || ''}` : `Voice call ${other?.display_name || ''}`}
                              onClick={() => startThisCall(call.call_type)}
                            >
                              {isVideo ? <Video size={20} /> : <Phone size={19} />}
                            </button>

                            <div className="call-log-menu-wrap">
                              <button
                                type="button"
                                className="call-log-more-btn"
                                title="More options"
                                aria-label="Call options"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  setOpenCallMenuId(prev => prev === call.id ? null : call.id)
                                }}
                              >
                                <MoreVertical size={17} />
                              </button>
                              {openCallMenuId === call.id && (
                                <div className="dropdown call-log-dropdown">
                                  <button type="button" className="dropdown-item" onClick={() => startThisCall('audio')}>
                                    <Phone size={14} /> Voice call
                                  </button>
                                  <button type="button" className="dropdown-item" onClick={() => startThisCall('video')}>
                                    <Video size={14} /> Video call
                                  </button>
                                  <div style={{ height: 1, background: 'var(--border)', margin: '4px 0' }} />
                                  <button
                                    type="button"
                                    className="dropdown-item danger"
                                    onClick={() => {
                                      setOpenCallMenuId(null)
                                      deleteCallRecord(call.id)
                                    }}
                                  >
                                    <Trash2 size={14} /> Delete call
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* Pinned FAB (Chats: New chat, Calls: Start call) */}
      {(activeTab === 'chats' || (activeTab === 'calls' && callsSubTab === 'history')) && (
        <button
          type="button"
          className="fab"
          onClick={onNewChat}
          title={activeTab === 'calls' ? 'New call' : 'New chat'}
          aria-label={activeTab === 'calls' ? 'New call' : 'New chat'}
        >
          {activeTab === 'calls' ? <Phone size={22} /> : <Plus size={24} />}
        </button>
      )}

      {/* Right-click context menu */}
      {contextMenu && (
        <div ref={contextMenuRef} className="dropdown" style={{ top: contextMenu.y, left: contextMenu.x, position: 'fixed' }}>
          <div className="dropdown-item" onClick={() => { togglePinConversation(contextMenu.conv.id, contextMenu.conv.pinned); setContextMenu(null) }}>
            <Pin size={14} /> {contextMenu.conv.pinned ? 'Unpin' : 'Pin chat'}
          </div>
          <div className="dropdown-item" onClick={() => { toggleMuteConversation(contextMenu.conv.id); setContextMenu(null) }}>
            <BellOff size={14} /> {mutedConvIds?.has(contextMenu.conv.id) ? 'Unmute notifications' : 'Mute notifications'}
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