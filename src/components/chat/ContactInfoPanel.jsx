import { useState, useEffect, useRef } from 'react'
import {
  X, Phone, Video, Search, Star, Bell, BellOff, Clock, Trash2, Ban, Flag,
  ChevronRight, Image as ImageIcon, FileText, Film, Edit2, Check, UserPlus,
  Users, Mic, Copy, ShieldCheck,
} from 'lucide-react'
import Avatar from '../ui/Avatar'
import EditContactPanel from './EditContactPanel'
import ContactMediaPanel from './ContactMediaPanel'
import { supabase } from '../../lib/supabase'
import { shareKeyWithNewMember, getConversationKey } from '../../lib/encryption'
import { fingerprint, decryptText } from '../../lib/crypto'
import { useAuth } from '../../context/AuthContext'
import { useChat } from '../../context/ChatContext'
import { useCall } from '../../context/CallContext'
import { getStarredIdsForConversation, STARRED_CHANGED_EVENT } from '../../lib/starredMessages'
import {
  getContactOverride,
  getLocalClearedAt,
  setLocalClearedAt,
  CONTACT_OVERRIDES_CHANGED_EVENT,
} from '../../lib/contactOverrides'
import { format } from 'date-fns'

function safeFingerprint(pubKey) {
  if (!pubKey) return ''
  try {
    return fingerprint(pubKey)
  } catch {
    return ''
  }
}

export default function ContactInfoPanel({ conversation, onClose, onOpenSearch, onOpenStarred }) {
  const { user, profile } = useAuth()
  const {
    fetchConversations, fetchMessages, refreshBlockedUsers,
    mutedConvIds, toggleMuteConversation, disappearingMap, setConversationDisappearing,
  } = useChat()
  const { startCall } = useCall()

  const [mediaFiles, setMediaFiles] = useState([])
  const [mediaCounts, setMediaCounts] = useState({ total: 0, photos: 0, videos: 0, docs: 0, audio: 0 })
  const [showMediaPanel, setShowMediaPanel] = useState(false)
  const [mediaInitialTab, setMediaInitialTab] = useState('photos')
  const [showEditContact, setShowEditContact] = useState(false)
  const [customOverride, setCustomOverride] = useState(null)
  const [nickname, setNickname] = useState(null)
  const [loadingMedia, setLoadingMedia] = useState(false)
  const [showDisappearingMenu, setShowDisappearingMenu] = useState(false)
  const [showEncryptionVerify, setShowEncryptionVerify] = useState(false)
  const [copiedKey, setCopiedKey] = useState(null)
  const [isBlocked, setIsBlocked] = useState(false)
  const [showClearConfirm, setShowClearConfirm] = useState(false)
  const [showBlockConfirm, setShowBlockConfirm] = useState(false)
  const [showReportConfirm, setShowReportConfirm] = useState(false)
  const [busyAction, setBusyAction] = useState(null) // 'clear' | 'block' | 'report' | null
  const [actionNotice, setActionNotice] = useState('')
  const [actionError, setActionError] = useState('')
  const [starredCount, setStarredCount] = useState(0)
  // Add member to group
  const [showAddMember, setShowAddMember] = useState(false)
  const [memberSearch, setMemberSearch] = useState('')
  const [memberResults, setMemberResults] = useState([])
  const [memberLoading, setMemberLoading] = useState(false)
  const [addingMember, setAddingMember] = useState(false)
  const [addMemberSuccess, setAddMemberSuccess] = useState('')
  const [addMemberError, setAddMemberError] = useState('')
  const toastTimerRef = useRef(null)

  const otherUser = conversation?.other_user
  const isGroup = conversation?.is_group

  // Use per-user custom name & phone overrides first, then nickname, then profile defaults
  const name = isGroup
    ? (conversation?.name || 'Group')
    : (customOverride?.displayName || nickname || otherUser?.display_name || 'Unknown')
  const displayPhone = isGroup
    ? ''
    : (customOverride?.phoneNumber || otherUser?.phone_number || '')

  const hideOtherPhoto = !isGroup && otherUser?.privacy_profile_photo === 'nobody'
  const hideOtherLastSeen = !isGroup && otherUser?.privacy_last_seen === 'nobody'
  const avatarUrl = isGroup ? conversation?.group_avatar_url : (hideOtherPhoto ? null : otherUser?.avatar_url)
  const muted = !!(conversation?.id && mutedConvIds?.has(conversation.id))
  const disappearing = (conversation?.id && disappearingMap?.[conversation.id]) || 'off'

  const myCode = safeFingerprint(profile?.public_key)
  const peerCode = safeFingerprint(otherUser?.public_key)

  function showNotice(msg, ms = 3200) {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    setActionError('')
    setActionNotice(msg)
    toastTimerRef.current = setTimeout(() => setActionNotice(''), ms)
  }

  function showError(msg, ms = 4500) {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    setActionNotice('')
    setActionError(msg)
    toastTimerRef.current = setTimeout(() => setActionError(''), ms)
  }

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    }
  }, [])

  useEffect(() => {
    if (!conversation?.id) return
    fetchMedia()
    checkBlocked()
    fetchStarredCount()
    loadOverridesAndNickname()
  }, [conversation?.id, otherUser?.id, user?.id])

  useEffect(() => {
    if (!conversation?.id || !user?.id) return
    const onStarredChanged = () => fetchStarredCount()
    const onOverrideChanged = () => loadOverridesAndNickname()
    window.addEventListener(STARRED_CHANGED_EVENT, onStarredChanged)
    window.addEventListener(CONTACT_OVERRIDES_CHANGED_EVENT, onOverrideChanged)
    return () => {
      window.removeEventListener(STARRED_CHANGED_EVENT, onStarredChanged)
      window.removeEventListener(CONTACT_OVERRIDES_CHANGED_EVENT, onOverrideChanged)
    }
  }, [conversation?.id, otherUser?.id, user?.id])

  async function loadOverridesAndNickname() {
    if (!otherUser?.id || !user?.id) {
      setCustomOverride(null)
      setNickname(null)
      return
    }
    const localOv = getContactOverride(user.id, otherUser.id)
    setCustomOverride(localOv)
    try {
      const { data } = await supabase
        .from('contact_nicknames')
        .select('first_name, last_name')
        .eq('owner_id', user.id)
        .eq('contact_id', otherUser.id)
        .maybeSingle()
      if (data && (data.first_name || data.last_name)) {
        setNickname(`${data.first_name || ''} ${data.last_name || ''}`.trim())
      } else {
        setNickname(null)
      }
    } catch {
      setNickname(null)
    }
  }

  async function fetchMedia() {
    if (!conversation?.id || !user?.id) return
    setLoadingMedia(true)
    try {
      const localCleared = getLocalClearedAt(user.id, conversation.id)
      let remoteCleared = null
      try {
        const { data: mem } = await supabase
          .from('conversation_members')
          .select('cleared_at')
          .eq('conversation_id', conversation.id)
          .eq('user_id', user.id)
          .maybeSingle()
        remoteCleared = mem?.cleared_at || null
      } catch {}
      const clearedCutoff = [localCleared, remoteCleared]
        .filter(Boolean)
        .sort((a, b) => new Date(a).getTime() - new Date(b).getTime())
        .pop() || null

      let query = supabase
        .from('messages')
        .select('id, message_type, storage_path, created_at, content, nonce, mime_type, thumbnail_ciphertext, thumbnail_nonce')
        .eq('conversation_id', conversation.id)
        .in('message_type', ['image', 'video', 'document', 'voice', 'audio'])
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .limit(100)

      if (clearedCutoff) query = query.gt('created_at', clearedCutoff)

      const { data } = await query
      const rows = data || []
      const photos = rows.filter(m => m.message_type === 'image').length
      const videos = rows.filter(m => m.message_type === 'video').length
      const docs = rows.filter(m => m.message_type === 'document').length
      const audio = rows.filter(m => m.message_type === 'voice' || m.message_type === 'audio').length
      setMediaCounts({ total: rows.length, photos, videos, docs, audio })

      let key = null
      try { key = await getConversationKey({ conversationId: conversation.id, myUserId: user.id }) } catch {}
      const previewRows = rows.slice(0, 6).map(m => {
        let thumb = null
        let label = m.content || m.message_type
        if (key) {
          if (m.thumbnail_ciphertext && m.thumbnail_nonce) {
            try { thumb = decryptText(m.thumbnail_ciphertext, m.thumbnail_nonce, key) } catch {}
          }
          if (m.content && m.nonce) {
            try { label = decryptText(m.content, m.nonce, key) || m.message_type } catch {}
          }
        } else if (m.nonce) {
          label = m.message_type
        }
        return { ...m, _thumb: thumb, _label: label }
      })
      setMediaFiles(previewRows)
    } catch {
      setMediaFiles([])
      setMediaCounts({ total: 0, photos: 0, videos: 0, docs: 0, audio: 0 })
    } finally {
      setLoadingMedia(false)
    }
  }

  async function fetchStarredCount() {
    if (!user?.id || !conversation?.id) {
      setStarredCount(0)
      return
    }
    const ids = getStarredIdsForConversation(user.id, conversation.id)
    if (ids.length === 0) {
      setStarredCount(0)
      return
    }
    const { count, error } = await supabase
      .from('messages')
      .select('id', { count: 'exact', head: true })
      .eq('conversation_id', conversation.id)
      .in('id', ids)
      .is('deleted_at', null)
    setStarredCount(error ? ids.length : (count || 0))
  }

  async function checkBlocked() {
    if (!otherUser?.id || !user?.id) return
    try {
      const { data } = await supabase
        .from('blocked_users')
        .select('id')
        .eq('blocker_id', user.id)
        .eq('blocked_id', otherUser.id)
        .maybeSingle()
      setIsBlocked(!!data)
    } catch {
      setIsBlocked(false)
    }
  }

  // ── Clear Chat (works reliably even if Supabase cleared_at fails) ──
  async function handleClearChat() {
    if (!conversation?.id || !user?.id) return
    setBusyAction('clear')
    const nowIso = new Date().toISOString()
    // Save local cleared timestamp immediately so UI always clears cleanly
    setLocalClearedAt(user.id, conversation.id, nowIso)
    try {
      await supabase
        .from('conversation_members')
        .update({ cleared_at: nowIso })
        .eq('conversation_id', conversation.id)
        .eq('user_id', user.id)
    } catch {
      // Local fallback already handles clearing
    }
    await fetchMessages(conversation.id)
    fetchConversations()
    setMediaFiles([])
    setMediaCounts({ total: 0, photos: 0, videos: 0, docs: 0, audio: 0 })
    setShowClearConfirm(false)
    setBusyAction(null)
    showNotice('Chat cleared on your device.')
  }

  // ── Block / Unblock (safe against duplicate 23505) ──
  async function handleToggleBlock() {
    if (!otherUser?.id || !user?.id) return
    setBusyAction('block')
    try {
      if (isBlocked) {
        const { error } = await supabase
          .from('blocked_users')
          .delete()
          .eq('blocker_id', user.id)
          .eq('blocked_id', otherUser.id)
        if (error) throw error
        setIsBlocked(false)
        showNotice(`${name} unblocked.`)
      } else {
        const { error } = await supabase
          .from('blocked_users')
          .upsert(
            { blocker_id: user.id, blocked_id: otherUser.id },
            { onConflict: 'blocker_id,blocked_id' }
          )
        if (error && error.code !== '23505') {
          // Retry with plain insert if upsert constraint name differs
          const { error: insErr } = await supabase
            .from('blocked_users')
            .insert({ blocker_id: user.id, blocked_id: otherUser.id })
          if (insErr && insErr.code !== '23505') throw insErr
        }
        setIsBlocked(true)
        showNotice(`${name} blocked.`)
      }
      setShowBlockConfirm(false)
      refreshBlockedUsers?.()
    } catch (err) {
      showError(err?.message || 'Could not update block status.')
      setShowBlockConfirm(false)
    } finally {
      setBusyAction(null)
    }
  }

  // ── Report (fixed duplicate upsert bug + clear confirmation) ──
  async function handleReport() {
    if (!otherUser?.id || !user?.id) return
    setBusyAction('report')
    try {
      // Save report record locally first
      try {
        const reports = JSON.parse(localStorage.getItem(`wavechat_reports_${user.id}`) || '[]')
        reports.push({ reportedId: otherUser.id, name, createdAt: new Date().toISOString() })
        localStorage.setItem(`wavechat_reports_${user.id}`, JSON.stringify(reports))
      } catch {}

      // Block user safely (avoid duplicate 23505 crash)
      const { error } = await supabase
        .from('blocked_users')
        .upsert(
          { blocker_id: user.id, blocked_id: otherUser.id },
          { onConflict: 'blocker_id,blocked_id' }
        )
      if (error && error.code !== '23505') {
        const { error: insErr } = await supabase
          .from('blocked_users')
          .insert({ blocker_id: user.id, blocked_id: otherUser.id })
        if (insErr && insErr.code !== '23505') throw insErr
      }

      setIsBlocked(true)
      setShowReportConfirm(false)
      refreshBlockedUsers?.()
      showNotice(`${name} reported and blocked.`, 4000)
    } catch (err) {
      showError(err?.message || 'Could not submit report.')
      setShowReportConfirm(false)
    } finally {
      setBusyAction(null)
    }
  }

  async function handleCopyCode(label, code) {
    if (!code) return
    try {
      await navigator.clipboard.writeText(code)
      setCopiedKey(label)
      showNotice(`${label} security code copied.`)
      setTimeout(() => setCopiedKey(null), 2000)
    } catch {
      showError('Could not copy security code.')
    }
  }

  function handleToggleMute() {
    if (!conversation?.id) return
    const nextMuted = toggleMuteConversation(conversation.id)
    showNotice(nextMuted ? 'Notifications muted for this chat.' : 'Notifications unmuted.')
  }

  function openMediaAt(tabId = 'photos') {
    setMediaInitialTab(tabId)
    setShowMediaPanel(true)
  }

  async function searchMembers(q) {
    setMemberSearch(q)
    if (!q.trim() || q.length < 2) { setMemberResults([]); return }
    setMemberLoading(true)
    const { data: existing } = await supabase
      .from('conversation_members')
      .select('user_id')
      .eq('conversation_id', conversation.id)
    const existingIds = (existing || []).map(m => m.user_id)
    let profileQuery = supabase
      .from('profiles')
      .select('id, display_name, avatar_url, status_text')
      .ilike('display_name', `%${q}%`)
      .limit(8)
    if (existingIds.length > 0) {
      profileQuery = profileQuery.not('id', 'in', `(${existingIds.join(',')})`)
    }
    const { data } = await profileQuery
    setMemberResults(data || [])
    setMemberLoading(false)
  }

  async function addMemberToGroup(targetUser) {
    if (addingMember) return
    setAddingMember(true)
    setAddMemberError('')
    setAddMemberSuccess('')
    try {
      const { error: insertErr } = await supabase.from('conversation_members').insert({
        conversation_id: conversation.id,
        user_id: targetUser.id,
      })
      if (insertErr) throw insertErr

      let keyShared = true
      try {
        await shareKeyWithNewMember({
          conversationId: conversation.id,
          newMemberUserId: targetUser.id,
          myUserId: user.id,
        })
      } catch (keyErr) {
        keyShared = false
        setAddMemberError(
          `${targetUser.display_name} was added, but encryption key could not be shared (${keyErr.message || 'encryption not ready'}).`
        )
      }

      if (keyShared) {
        setAddMemberSuccess(`${targetUser.display_name} added!`)
        setTimeout(() => setAddMemberSuccess(''), 3000)
      }
      setMemberResults(prev => prev.filter(u => u.id !== targetUser.id))
      fetchConversations()
    } catch (e) {
      setAddMemberError(e.message || 'Could not add member.')
    } finally {
      setAddingMember(false)
    }
  }

  return (
    <div className="contact-info-panel" style={{ position: 'relative', overflow: 'hidden' }}>

      {showEditContact && otherUser ? (
        <div className="cip-slide-overlay">
          <EditContactPanel
            otherUser={otherUser}
            onClose={() => setShowEditContact(false)}
            onSaved={(saved) => {
              loadOverridesAndNickname()
              fetchConversations()
              if (saved) showNotice('Contact saved for you.')
              else showNotice('Contact reset to original.')
            }}
            onDeleted={() => {
              setShowEditContact(false)
              loadOverridesAndNickname()
              fetchConversations()
              showNotice('Custom contact removed.')
            }}
          />
        </div>
      ) : showMediaPanel && conversation?.id && user?.id ? (
        <div className="cip-slide-overlay">
          <ContactMediaPanel
            conversationId={conversation.id}
            myUserId={user.id}
            initialTab={mediaInitialTab}
            onClose={() => setShowMediaPanel(false)}
          />
        </div>
      ) : (
        <>
      {/* Header */}
      <div className="contact-info-header">
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close contact info">
          <X size={20} />
        </button>
        <span style={{ fontWeight: 600, fontSize: '16px', flex: 1, textAlign: 'center' }}>
          {isGroup ? 'Group info' : 'Contact info'}
        </span>
        {!isGroup && otherUser ? (
          <button
            type="button"
            className="icon-btn"
            title="Edit contact name & phone"
            aria-label="Edit contact"
            onClick={() => setShowEditContact(true)}
          >
            <Edit2 size={18} />
          </button>
        ) : (
          <div style={{ width: 36 }} />
        )}
      </div>

      {/* Scrollable Body */}
      <div className="contact-info-body">
        {/* Profile */}
        <div className="contact-info-profile">
          <Avatar src={avatarUrl} name={name} size={20} />
          <div className="contact-info-name">{name}</div>
          {displayPhone && (
            <div className="contact-info-phone">{displayPhone}</div>
          )}
          {!isGroup && (customOverride?.displayName || customOverride?.phoneNumber) && (
            <div className="cip-custom-tag">Saved privately for you</div>
          )}

          {/* Action Buttons */}
          <div className="contact-info-actions">
            <button
              type="button"
              className="contact-action-btn"
              onClick={() => {
                if (otherUser && conversation?.id) {
                  startCall(otherUser, conversation.id, 'audio')
                  onClose()
                } else {
                  showError('Calls are available in direct chats.')
                }
              }}
            >
              <div className="contact-action-icon"><Phone size={20} /></div>
              <span>Voice</span>
            </button>
            <button
              type="button"
              className="contact-action-btn"
              onClick={() => {
                if (otherUser && conversation?.id) {
                  startCall(otherUser, conversation.id, 'video')
                  onClose()
                } else {
                  showError('Video calls are available in direct chats.')
                }
              }}
            >
              <div className="contact-action-icon"><Video size={20} /></div>
              <span>Video</span>
            </button>
            <button
              type="button"
              className="contact-action-btn"
              onClick={() => {
                onOpenSearch?.()
                onClose()
              }}
            >
              <div className="contact-action-icon"><Search size={20} /></div>
              <span>Search</span>
            </button>
          </div>
        </div>

        {/* About / Status */}
        {!isGroup && (
          <div className="contact-info-section">
            <div className="contact-info-field">
              <div className="contact-info-field-label">About</div>
              <div className="contact-info-field-value">
                {otherUser?.status_text || 'Hey there! I am using WaveChat 👋'}
              </div>
            </div>
            {!hideOtherLastSeen && otherUser?.last_seen && (
              <div className="contact-info-field">
                <div className="contact-info-field-label">Last seen</div>
                <div className="contact-info-field-value">
                  {(() => {
                    const d = new Date(otherUser.last_seen)
                    return isNaN(d.getTime()) ? 'Offline' : format(d, 'dd MMM yyyy, HH:mm')
                  })()}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Add Member (group only) */}
        {isGroup && (
          <div className="contact-info-section">
            <button
              type="button"
              className="contact-info-row cip-btn-row"
              onClick={() => setShowAddMember(p => !p)}
            >
              <div className="contact-info-row-left">
                <div className="contact-info-row-icon" style={{ color: 'var(--accent)' }}>
                  <UserPlus size={18} />
                </div>
                <span>Add Member</span>
              </div>
              <ChevronRight size={16} color="var(--text-muted)"
                style={{ transform: showAddMember ? 'rotate(90deg)' : 'none', transition: 'transform 0.2s' }}
              />
            </button>

            {showAddMember && (
              <div style={{ padding: '0 16px 12px' }}>
                <div className="search-input-wrap" style={{ margin: '8px 0' }}>
                  <Search size={14} color="var(--text-muted)" />
                  <input
                    placeholder="Search users to add..."
                    value={memberSearch}
                    onChange={e => searchMembers(e.target.value)}
                    autoFocus
                    style={{ fontSize: 13 }}
                  />
                </div>
                {addMemberSuccess && (
                  <div style={{ fontSize: 12, color: 'var(--online)', padding: '4px 0 8px', display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Users size={13} /> {addMemberSuccess}
                  </div>
                )}
                {addMemberError && (
                  <div style={{ fontSize: 12, color: 'var(--danger)', padding: '6px 8px', borderRadius: 8, background: 'rgba(239,68,68,0.1)', marginBottom: 6 }}>
                    {addMemberError}
                  </div>
                )}
                {memberLoading && <div className="spinner" style={{ margin: '8px auto', width: 20, height: 20 }} />}
                {memberResults.map(u => (
                  <div
                    key={u.id}
                    className="user-result-item"
                    style={{ opacity: addingMember ? 0.6 : 1, pointerEvents: addingMember ? 'none' : 'auto' }}
                    onClick={() => addMemberToGroup(u)}
                  >
                    <div style={{
                      width: 36, height: 36, borderRadius: '50%',
                      background: 'var(--accent-dim)', display: 'flex',
                      alignItems: 'center', justifyContent: 'center',
                      fontSize: 14, fontWeight: 700, color: 'var(--accent-light)',
                      flexShrink: 0,
                    }}>
                      {(u.display_name || '?')[0].toUpperCase()}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: 13 }}>{u.display_name}</div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {u.status_text || 'WaveChat user'}
                      </div>
                    </div>
                    <UserPlus size={16} color="var(--accent)" />
                  </div>
                ))}
                {!memberLoading && memberSearch.length >= 2 && memberResults.length === 0 && (
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', textAlign: 'center', padding: '8px 0' }}>No new users found</div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Media, Links and Docs (opens separated Photos / Videos / PDF / Audio / Links panel!) */}
        <div className="contact-info-section">
          <button
            type="button"
            className="contact-info-row cip-btn-row"
            onClick={() => openMediaAt('photos')}
          >
            <div className="contact-info-row-left">
              <div className="contact-info-row-icon" style={{ color: 'var(--accent)' }}>
                <ImageIcon size={18} />
              </div>
              <span>Media, links and docs</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--text-muted)', fontSize: 13 }}>
              <span>{mediaCounts.total}</span>
              <ChevronRight size={16} />
            </div>
          </button>

          {/* Quick category chips */}
          <div className="cip-media-chips">
            <button type="button" className="cip-media-chip" onClick={() => openMediaAt('photos')}>
              <ImageIcon size={13} /> Photos <b>{mediaCounts.photos}</b>
            </button>
            <button type="button" className="cip-media-chip" onClick={() => openMediaAt('videos')}>
              <Film size={13} /> Videos <b>{mediaCounts.videos}</b>
            </button>
            <button type="button" className="cip-media-chip" onClick={() => openMediaAt('docs')}>
              <FileText size={13} /> PDF/Docs <b>{mediaCounts.docs}</b>
            </button>
            <button type="button" className="cip-media-chip" onClick={() => openMediaAt('audio')}>
              <Mic size={13} /> Audio <b>{mediaCounts.audio}</b>
            </button>
          </div>

          {mediaFiles.length > 0 && (
            <div className="media-grid-preview">
              {mediaFiles.slice(0, 4).map(m => {
                const targetTab = m.message_type === 'image'
                  ? 'photos'
                  : m.message_type === 'video'
                    ? 'videos'
                    : m.message_type === 'document'
                      ? 'docs'
                      : 'audio'
                return (
                  <button
                    type="button"
                    key={m.id}
                    className="media-grid-item cip-preview-btn"
                    title={m._label}
                    onClick={() => openMediaAt(targetTab)}
                  >
                    {m._thumb ? (
                      <img src={m._thumb} alt={m._label} style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 6 }} />
                    ) : m.message_type === 'document'
                      ? <div className="media-grid-doc"><FileText size={20} color="var(--text-muted)" /></div>
                      : m.message_type === 'video'
                        ? <div className="media-grid-video"><Film size={20} color="white" /></div>
                        : (m.message_type === 'voice' || m.message_type === 'audio')
                          ? <div className="media-grid-doc"><Mic size={20} color="var(--accent)" /></div>
                          : <div className="media-grid-img"><ImageIcon size={20} color="var(--text-muted)" /></div>
                    }
                  </button>
                )
              })}
            </div>
          )}

          {mediaFiles.length === 0 && !loadingMedia && (
            <div style={{ padding: '4px 20px 12px', fontSize: 12.5, color: 'var(--text-muted)' }}>
              Tap a category above to browse shared files and links
            </div>
          )}
        </div>

        {/* Starred Messages */}
        <div className="contact-info-section">
          <button
            type="button"
            className="contact-info-row cip-btn-row"
            onClick={() => { onOpenStarred?.(); onClose() }}
          >
            <div className="contact-info-row-left">
              <div className="contact-info-row-icon" style={{ color: '#FFAB2E' }}>
                <Star size={18} />
              </div>
              <span>Starred messages</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--text-muted)', fontSize: 13 }}>
              {starredCount > 0 && <span>{starredCount}</span>}
              <ChevronRight size={16} />
            </div>
          </button>
        </div>

        {/* Chat Settings */}
        <div className="contact-info-section">
          {/* Disappearing Messages (clean inline selector — never clipped on mobile) */}
          <button
            type="button"
            className="contact-info-row cip-btn-row"
            onClick={() => setShowDisappearingMenu(p => !p)}
          >
            <div className="contact-info-row-left">
              <div className="contact-info-row-icon"><Clock size={18} /></div>
              <div style={{ textAlign: 'left' }}>
                <div>Disappearing messages</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                  {disappearing === 'off' ? 'Off' : disappearing}
                </div>
              </div>
            </div>
            <ChevronRight
              size={16}
              color="var(--text-muted)"
              style={{ transform: showDisappearingMenu ? 'rotate(90deg)' : 'none', transition: 'transform 0.2s' }}
            />
          </button>

          {showDisappearingMenu && (
            <div className="cip-inline-options">
              {['off', '24 hours', '7 days', '90 days'].map(opt => {
                const active = disappearing === opt
                return (
                  <button
                    key={opt}
                    type="button"
                    className={`cip-inline-opt${active ? ' active' : ''}`}
                    onClick={() => {
                      setConversationDisappearing(conversation.id, opt)
                      setShowDisappearingMenu(false)
                      fetchMessages(conversation.id)
                      showNotice(opt === 'off' ? 'Disappearing messages turned off.' : `Disappearing messages set to ${opt}.`)
                    }}
                  >
                    <span>{opt === 'off' ? 'Off' : opt}</span>
                    {active && <Check size={14} />}
                  </button>
                )
              })}
            </div>
          )}

          {/* Encryption Verify */}
          <button
            type="button"
            className="contact-info-row cip-btn-row"
            onClick={() => setShowEncryptionVerify(p => !p)}
          >
            <div className="contact-info-row-left">
              <div className="contact-info-row-icon" style={{ color: 'var(--online)' }}>
                <ShieldCheck size={18} />
              </div>
              <div style={{ textAlign: 'left' }}>
                <div>Encryption</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                  Messages are end-to-end encrypted. Tap to verify.
                </div>
              </div>
            </div>
            <ChevronRight
              size={16}
              color="var(--text-muted)"
              style={{ transform: showEncryptionVerify ? 'rotate(90deg)' : 'none', transition: 'transform 0.2s' }}
            />
          </button>

          {showEncryptionVerify && (
            <div className="cip-encrypt-box">
              <div className="cip-encrypt-item">
                <div className="cip-encrypt-label">Your security code</div>
                <div className="cip-encrypt-code-row">
                  <code>{myCode || 'Not set up yet'}</code>
                  {myCode && (
                    <button type="button" className="cip-copy-btn" onClick={() => handleCopyCode('Your', myCode)}>
                      {copiedKey === 'Your' ? <Check size={13} /> : <Copy size={13} />}
                    </button>
                  )}
                </div>
              </div>
              {!isGroup && (
                <div className="cip-encrypt-item">
                  <div className="cip-encrypt-label">{name}&apos;s security code</div>
                  <div className="cip-encrypt-code-row">
                    <code>{peerCode || 'Not set up yet'}</code>
                    {peerCode && (
                      <button type="button" className="cip-copy-btn" onClick={() => handleCopyCode(name, peerCode)}>
                        {copiedKey === name ? <Check size={13} /> : <Copy size={13} />}
                      </button>
                    )}
                  </div>
                </div>
              )}
              <div className="cip-encrypt-foot">
                Compare these codes with {isGroup ? 'group members' : name} to verify end-to-end encryption.
              </div>
            </div>
          )}
        </div>

        {/* Notifications (real toggle switch instead of misleading chevron) */}
        <div className="contact-info-section">
          <button
            type="button"
            className="contact-info-row cip-btn-row"
            onClick={handleToggleMute}
            role="switch"
            aria-checked={muted}
          >
            <div className="contact-info-row-left">
              <div className="contact-info-row-icon" style={{ color: muted ? 'var(--text-muted)' : 'var(--accent)' }}>
                {muted ? <BellOff size={18} /> : <Bell size={18} />}
              </div>
              <div style={{ textAlign: 'left' }}>
                <div>Mute notifications</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                  {muted ? 'Muted for this chat' : 'Notifications are on'}
                </div>
              </div>
            </div>
            <span className={`cip-toggle${muted ? ' on' : ''}`} aria-hidden="true">
              <span className="cip-toggle-thumb" />
            </span>
          </button>
        </div>

        {/* Danger Zone */}
        <div className="contact-info-section">
          {/* Clear Chat */}
          {!showClearConfirm ? (
            <button
              type="button"
              className="contact-info-row danger-row cip-btn-row"
              onClick={() => setShowClearConfirm(true)}
            >
              <div className="contact-info-row-left">
                <div className="contact-info-row-icon" style={{ color: 'var(--danger)' }}><Trash2 size={18} /></div>
                <span style={{ color: 'var(--danger)' }}>Clear chat</span>
              </div>
            </button>
          ) : (
            <div className="cip-confirm-card">
              <div className="cip-confirm-text">Clear all messages in this chat for you?</div>
              <div className="cip-confirm-actions">
                <button type="button" className="cip-confirm-danger" onClick={handleClearChat} disabled={busyAction === 'clear'}>
                  {busyAction === 'clear' ? 'Clearing...' : 'Clear'}
                </button>
                <button type="button" className="cip-confirm-cancel" onClick={() => setShowClearConfirm(false)} disabled={busyAction === 'clear'}>
                  Cancel
                </button>
              </div>
            </div>
          )}

          {/* Block / Unblock */}
          {!isGroup && (
            <>
              {!showBlockConfirm ? (
                <button
                  type="button"
                  className="contact-info-row danger-row cip-btn-row"
                  onClick={() => setShowBlockConfirm(true)}
                >
                  <div className="contact-info-row-left">
                    <div className="contact-info-row-icon" style={{ color: 'var(--danger)' }}><Ban size={18} /></div>
                    <span style={{ color: 'var(--danger)' }}>
                      {isBlocked ? `Unblock ${name}` : `Block ${name}`}
                    </span>
                  </div>
                </button>
              ) : (
                <div className="cip-confirm-card">
                  <div className="cip-confirm-text">
                    {isBlocked ? `Unblock ${name}?` : `Block ${name}? They won't be able to message you.`}
                  </div>
                  <div className="cip-confirm-actions">
                    <button type="button" className="cip-confirm-danger" onClick={handleToggleBlock} disabled={busyAction === 'block'}>
                      {busyAction === 'block' ? 'Please wait...' : (isBlocked ? 'Unblock' : 'Block')}
                    </button>
                    <button type="button" className="cip-confirm-cancel" onClick={() => setShowBlockConfirm(false)} disabled={busyAction === 'block'}>
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {/* Report */}
              {!showReportConfirm ? (
                <button
                  type="button"
                  className="contact-info-row danger-row cip-btn-row"
                  onClick={() => setShowReportConfirm(true)}
                >
                  <div className="contact-info-row-left">
                    <div className="contact-info-row-icon" style={{ color: 'var(--danger)' }}><Flag size={18} /></div>
                    <span style={{ color: 'var(--danger)' }}>Report {name}</span>
                  </div>
                </button>
              ) : (
                <div className="cip-confirm-card">
                  <div className="cip-confirm-text">
                    Report {name} for inappropriate behavior and block them?
                  </div>
                  <div className="cip-confirm-actions">
                    <button type="button" className="cip-confirm-danger" onClick={handleReport} disabled={busyAction === 'report'}>
                      {busyAction === 'report' ? 'Reporting...' : 'Report'}
                    </button>
                    <button type="button" className="cip-confirm-cancel" onClick={() => setShowReportConfirm(false)} disabled={busyAction === 'report'}>
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
        </>
      )}

      {/* Sticky feedback toast (always visible regardless of scroll!) */}
      {(actionNotice || actionError) && (
        <div className={`cip-sticky-toast${actionError ? ' error' : ''}`} role="status">
          <span>{actionError || actionNotice}</span>
          <button
            type="button"
            onClick={() => { setActionNotice(''); setActionError('') }}
            aria-label="Dismiss"
          >
            <X size={13} />
          </button>
        </div>
      )}
    </div>
  )
}