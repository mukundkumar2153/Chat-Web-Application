import { useState, useEffect } from 'react'
import { X, Phone, Video, Search, Star, Bell, BellOff, Shield, Clock, Trash2, Ban, Flag, ChevronRight, Image as ImageIcon, FileText, Film, Edit2, Check, UserPlus, Users } from 'lucide-react'
import Avatar from '../ui/Avatar'
import EditContactPanel from './EditContactPanel'   // path apne folder ke mutaabik adjust karo
import { supabase } from '../../lib/supabase'
import { shareKeyWithNewMember, getConversationKey } from '../../lib/encryption'
import { fingerprint, decryptText } from '../../lib/crypto'
import { useAuth } from '../../context/AuthContext'
import { useChat } from '../../context/ChatContext'
import { useCall } from '../../context/CallContext'
import { format } from 'date-fns'

export default function ContactInfoPanel({ conversation, onClose, onOpenSearch, onOpenStarred }) {
  const { user, profile } = useAuth()
  const {
    fetchConversations, fetchMessages, refreshBlockedUsers,
    mutedConvIds, toggleMuteConversation, disappearingMap, setConversationDisappearing,
  } = useChat()
  const { startCall } = useCall()

  const [mediaFiles, setMediaFiles] = useState([])
  const [showMediaGallery, setShowMediaGallery] = useState(false)
  const [showEditContact, setShowEditContact] = useState(false)
  const [nickname, setNickname] = useState(null)
  const [loadingMedia, setLoadingMedia] = useState(false)
  const [showDisappearingMenu, setShowDisappearingMenu] = useState(false)
  const [showEncryptionVerify, setShowEncryptionVerify] = useState(false)
  const [isBlocked, setIsBlocked] = useState(false)
  const [showClearConfirm, setShowClearConfirm] = useState(false)
  const [showBlockConfirm, setShowBlockConfirm] = useState(false)
  const [showReportConfirm, setShowReportConfirm] = useState(false)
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

  const otherUser = conversation?.other_user
  const isGroup = conversation?.is_group
  const name = isGroup ? conversation?.name : otherUser?.display_name || 'Unknown'
  const hideOtherPhoto = !isGroup && otherUser?.privacy_profile_photo === 'nobody'
  const hideOtherLastSeen = !isGroup && otherUser?.privacy_last_seen === 'nobody'
  const avatarUrl = isGroup ? conversation?.group_avatar_url : (hideOtherPhoto ? null : otherUser?.avatar_url)
  const muted = !!(conversation?.id && mutedConvIds?.has(conversation.id))
  const disappearing = (conversation?.id && disappearingMap?.[conversation.id]) || 'off'

  useEffect(() => {
    if (!conversation?.id) return
    fetchMedia()
    checkBlocked()
    fetchStarredCount()
    fetchNickname()
  }, [conversation?.id])

  async function fetchNickname() {
    if (!otherUser?.id) return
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
    } catch (e) {
      setNickname(null)
    }
  }
  async function fetchMedia() {
    setLoadingMedia(true)
    const { data } = await supabase
      .from('messages')
      .select('id, message_type, storage_path, created_at, content, nonce, mime_type, thumbnail_ciphertext, thumbnail_nonce')
      .eq('conversation_id', conversation.id)
      .in('message_type', ['image', 'video', 'document'])
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .limit(20)
    const rows = data || []
    let key = null
    try { key = await getConversationKey({ conversationId: conversation.id, myUserId: user.id }) } catch {}
    const decrypted = rows.map(m => {
      let thumb = null
      let label = m.content || m.message_type
      if (key) {
        if (m.thumbnail_ciphertext && m.thumbnail_nonce) {
          thumb = decryptText(m.thumbnail_ciphertext, m.thumbnail_nonce, key)
        }
        if (m.content && m.nonce) {
          label = decryptText(m.content, m.nonce, key) || m.message_type
        }
      } else if (m.nonce) {
        label = m.message_type
      }
      return { ...m, _thumb: thumb, _label: label }
    })
    setMediaFiles(decrypted)
    setLoadingMedia(false)
  }

  async function fetchStarredCount() {
    const { count } = await supabase
      .from('messages')
      .select('id', { count: 'exact', head: true })
      .eq('conversation_id', conversation.id)
      .contains('starred_by', [user.id])
      .is('deleted_at', null)
    setStarredCount(count || 0)
  }

  async function checkBlocked() {
    if (!otherUser) return
    const { data } = await supabase
      .from('blocked_users')
      .select('id')
      .eq('blocker_id', user.id)
      .eq('blocked_id', otherUser.id)
      .maybeSingle()
    setIsBlocked(!!data)
  }

  // ── Clear Chat ──────────────────────────────────────
  async function handleClearChat() {
    setActionError('')
    const { error } = await supabase
      .from('conversation_members')
      .update({ cleared_at: new Date().toISOString() })
      .eq('conversation_id', conversation.id)
      .eq('user_id', user.id)
    if (error) {
      setActionError(error.message || 'Could not clear chat history.')
      setShowClearConfirm(false)
      return
    }
    fetchMessages(conversation.id)
    fetchConversations()
    setShowClearConfirm(false)
    setActionNotice('Chat cleared on your device.')
    setTimeout(() => setActionNotice(''), 3000)
  }

  // ── Block / Unblock ─────────────────────────────────
  async function handleToggleBlock() {
    setActionError('')
    if (isBlocked) {
      const { error } = await supabase
        .from('blocked_users')
        .delete()
        .eq('blocker_id', user.id)
        .eq('blocked_id', otherUser.id)
      if (error) { setActionError('Could not unblock contact.'); setShowBlockConfirm(false); return }
      setIsBlocked(false)
      setActionNotice(`${name} unblocked.`)
    } else {
      const { error } = await supabase
        .from('blocked_users')
        .insert({ blocker_id: user.id, blocked_id: otherUser.id })
      if (error) { setActionError('Could not block contact.'); setShowBlockConfirm(false); return }
      setIsBlocked(true)
      setActionNotice(`${name} blocked.`)
    }
    setTimeout(() => setActionNotice(''), 3000)
    setShowBlockConfirm(false)
    refreshBlockedUsers?.()
  }

  // ── Report ──────────────────────────────────────────
  async function handleReport() {
    setActionError('')
    const { error } = await supabase.from('blocked_users').upsert({
      blocker_id: user.id,
      blocked_id: otherUser.id,
    })
    if (error) {
      setActionError('Could not submit report.')
      setShowReportConfirm(false)
      return
    }
    try {
      const reports = JSON.parse(localStorage.getItem(`wavechat_reports_${user.id}`) || '[]')
      reports.push({ reportedId: otherUser.id, name, createdAt: new Date().toISOString() })
      localStorage.setItem(`wavechat_reports_${user.id}`, JSON.stringify(reports))
    } catch {}
    setIsBlocked(true)
    setShowReportConfirm(false)
    refreshBlockedUsers?.()
    setActionNotice(`${name} has been reported and blocked.`)
    setTimeout(() => setActionNotice(''), 4000)
  }

  const imageCount = mediaFiles.filter(m => m.message_type === 'image' || m.message_type === 'video').length
  const docCount = mediaFiles.filter(m => m.message_type === 'document').length

  async function searchMembers(q) {
    setMemberSearch(q)
    if (!q.trim() || q.length < 2) { setMemberResults([]); return }
    setMemberLoading(true)
    // Get current members to exclude them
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

      // Share the existing group symmetric key with the new member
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
          `${targetUser.display_name} was added, but encryption key could not be shared (${keyErr.message || 'encryption not ready'}). They will need a key sync before reading messages.`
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

      {/* ── Edit Contact Overlay (slides in over panel) ── */}
      {showEditContact && otherUser && (
        <div style={{
          position: 'absolute', inset: 0, zIndex: 20,
          background: 'var(--bg-surface)',
          animation: 'slideInRight 0.22s cubic-bezier(0.4,0,0.2,1)',
        }}>
          <style>{`
            @keyframes slideInRight {
              from { transform: translateX(100%); opacity: 0; }
              to   { transform: translateX(0);    opacity: 1; }
            }
          `}</style>
          <EditContactPanel
            otherUser={otherUser}
            onClose={() => setShowEditContact(false)}
            onSaved={() => {
              fetchNickname()
              fetchConversations()
            }}
            onDeleted={() => {
              setShowEditContact(false)
              onClose()
              fetchConversations()
            }}
          />
        </div>
      )}

      {/* Header */}
      <div className="contact-info-header">
        <button className="icon-btn" onClick={onClose}><X size={20} /></button>
        <span style={{ fontWeight: 600, fontSize: '16px' }}>Contact info</span>
        {!isGroup && otherUser && (
          <button className="icon-btn" title="Edit contact" onClick={() => setShowEditContact(true)}>
            <Edit2 size={18} />
          </button>
        )}
        {isGroup && <div style={{ width: 36 }} />}
      </div>

      <div className="contact-info-body">
        {actionNotice && (
          <div style={{ margin: '10px 14px 0', padding: '8px 12px', borderRadius: 8, background: 'rgba(34,212,143,0.12)', color: 'var(--online)', fontSize: 12 }}>
            {actionNotice}
          </div>
        )}
        {actionError && (
          <div style={{ margin: '10px 14px 0', padding: '8px 12px', borderRadius: 8, background: 'rgba(239,68,68,0.12)', color: 'var(--danger)', fontSize: 12 }}>
            {actionError}
          </div>
        )}
        {/* Profile */}
        <div className="contact-info-profile">
          <Avatar src={avatarUrl} name={name} size={20} />
          <div className="contact-info-name">{name}</div>
          {!isGroup && otherUser?.phone_number && (
            <div className="contact-info-phone">{otherUser.phone_number}</div>
          )}

          {/* Action Buttons */}
          <div className="contact-info-actions">
            <div className="contact-action-btn" onClick={() => {
              if (otherUser && conversation?.id) {
                startCall(otherUser, conversation.id, 'audio')
                onClose()
              }
            }}>
              <div className="contact-action-icon"><Phone size={20} /></div>
              <span>Voice</span>
            </div>
            <div className="contact-action-btn" onClick={() => {
              if (otherUser && conversation?.id) {
                startCall(otherUser, conversation.id, 'video')
                onClose()
              }
            }}>
              <div className="contact-action-icon"><Video size={20} /></div>
              <span>Video</span>
            </div>
            <div className="contact-action-btn" onClick={() => { onOpenSearch?.(); onClose() }}>
              <div className="contact-action-icon"><Search size={20} /></div>
              <span>Search</span>
            </div>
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
            <div
              className="contact-info-row"
              style={{ cursor: 'pointer' }}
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
            </div>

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

        {/* Media, Links and Docs */}
        <div className="contact-info-section">
          <div className="contact-info-row" style={{ cursor: 'pointer' }} onClick={() => setShowMediaGallery(p => !p)}>
            <div className="contact-info-row-left">
              <div className="contact-info-row-icon" style={{ color: 'var(--accent)' }}>
                <ImageIcon size={18} />
              </div>
              <span>Media, links and docs</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-muted)', fontSize: 13 }}>
              {imageCount + docCount}
              <ChevronRight size={16} style={{ transform: showMediaGallery ? 'rotate(90deg)' : 'none', transition: 'transform 0.2s' }} />
            </div>
          </div>

          {mediaFiles.length > 0 && (
            <div className="media-grid-preview">
              {mediaFiles.slice(0, showMediaGallery ? 20 : 4).map(m => (
                <div key={m.id} className="media-grid-item" title={m._label}>
                  {m._thumb ? (
                    <img src={m._thumb} alt={m._label} style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 6 }} />
                  ) : m.message_type === 'document'
                    ? <div className="media-grid-doc"><FileText size={20} color="var(--text-muted)" /></div>
                    : m.message_type === 'video'
                      ? <div className="media-grid-video"><Film size={20} color="white" /></div>
                      : <div className="media-grid-img"><ImageIcon size={20} color="var(--text-muted)" /></div>
                  }
                </div>
              ))}
            </div>
          )}

          {showMediaGallery && mediaFiles.length > 0 && (
            <div style={{ padding: '4px 16px 12px', display: 'flex', flexDirection: 'column', gap: 6 }}>
              {mediaFiles.map(m => (
                <div key={`list-${m.id}`} style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <span className="truncate">{m._label}</span>
                  <span style={{ color: 'var(--text-muted)', flexShrink: 0 }}>{m.message_type}</span>
                </div>
              ))}
            </div>
          )}

          {mediaFiles.length === 0 && !loadingMedia && (
            <div style={{ padding: '8px 20px 12px', fontSize: 13, color: 'var(--text-muted)' }}>
              No media shared yet
            </div>
          )}
        </div>

        {/* Starred Messages */}
        <div className="contact-info-section">
          <div className="contact-info-row" style={{ cursor: 'pointer' }}
            onClick={() => { onOpenStarred?.(); onClose() }}>
            <div className="contact-info-row-left">
              <div className="contact-info-row-icon" style={{ color: '#FFAB2E' }}>
                <Star size={18} />
              </div>
              <span>Starred messages</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-muted)', fontSize: 13 }}>
              {starredCount > 0 && starredCount}
              <ChevronRight size={16} />
            </div>
          </div>
        </div>

        {/* Chat Settings */}
        <div className="contact-info-section">
          {/* Disappearing Messages */}
          <div className="contact-info-row" style={{ position: 'relative', cursor: 'pointer' }}
            onClick={() => setShowDisappearingMenu(p => !p)}>
            <div className="contact-info-row-left">
              <div className="contact-info-row-icon"><Clock size={18} /></div>
              <div>
                <div>Disappearing messages</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                  {disappearing === 'off' ? 'Off' : disappearing}
                </div>
              </div>
            </div>
            <ChevronRight size={16} color="var(--text-muted)" />
            {showDisappearingMenu && (
              <div className="dropdown" style={{ position: 'absolute', right: 0, top: '100%', zIndex: 10 }}>
                {['off', '24 hours', '7 days', '90 days'].map(opt => (
                  <div key={opt}
                    className={`dropdown-item ${disappearing === opt ? 'active' : ''}`}
                    onClick={e => {
                      e.stopPropagation()
                      setConversationDisappearing(conversation.id, opt)
                      setShowDisappearingMenu(false)
                      fetchMessages(conversation.id)
                    }}>
                    {disappearing === opt && <Check size={13} />}
                    {opt === 'off' ? 'Off' : opt}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Encryption */}
          <div className="contact-info-row" style={{ cursor: 'pointer' }} onClick={() => setShowEncryptionVerify(p => !p)}>
            <div className="contact-info-row-left">
              <div className="contact-info-row-icon" style={{ color: 'var(--online)' }}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/>
                  <path d="M7 11V7a5 5 0 0 1 10 0v4"/>
                </svg>
              </div>
              <div>
                <div>Encryption</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                  Messages are end-to-end encrypted. Click to verify.
                </div>
              </div>
            </div>
            <ChevronRight size={16} color="var(--text-muted)" style={{ transform: showEncryptionVerify ? 'rotate(90deg)' : 'none', transition: 'transform 0.2s' }} />
          </div>

          {showEncryptionVerify && (
            <div style={{ padding: '10px 18px 14px', fontSize: 12, color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div>
                <div style={{ color: 'var(--text-muted)', marginBottom: 2 }}>Your Security Code</div>
                <div style={{ fontFamily: 'monospace', color: 'var(--text-primary)' }}>
                  {profile?.public_key ? fingerprint(profile.public_key) : 'Not set up yet'}
                </div>
              </div>
              {!isGroup && (
                <div>
                  <div style={{ color: 'var(--text-muted)', marginBottom: 2 }}>{name}&apos;s Security Code</div>
                  <div style={{ fontFamily: 'monospace', color: 'var(--text-primary)' }}>
                    {otherUser?.public_key ? fingerprint(otherUser.public_key) : 'Not set up yet'}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Notification */}
        <div className="contact-info-section">
          <div className="contact-info-row" style={{ cursor: 'pointer' }}
            onClick={() => toggleMuteConversation(conversation.id)}>
            <div className="contact-info-row-left">
              <div className="contact-info-row-icon">
                {muted ? <BellOff size={18} /> : <Bell size={18} />}
              </div>
              <div>
                <div>Notification settings</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                  {muted ? 'Muted' : 'Unmuted'}
                </div>
              </div>
            </div>
            <ChevronRight size={16} color="var(--text-muted)" />
          </div>
        </div>

        {/* Danger Zone */}
        <div className="contact-info-section">

          {/* Clear Chat */}
          {!showClearConfirm ? (
            <div className="contact-info-row danger-row" style={{ cursor: 'pointer' }}
              onClick={() => setShowClearConfirm(true)}>
              <div className="contact-info-row-left">
                <div className="contact-info-row-icon" style={{ color: 'var(--danger)' }}><Trash2 size={18} /></div>
                <span style={{ color: 'var(--danger)' }}>Clear chat</span>
              </div>
            </div>
          ) : (
            <div style={{ padding: '12px 20px', background: 'rgba(255,84,112,0.08)', borderRadius: 8, margin: '4px 12px' }}>
              <div style={{ fontSize: 13, color: 'var(--text-primary)', marginBottom: 10 }}>
                Clear all messages in this chat?
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button onClick={handleClearChat} style={{
                  flex: 1, padding: '7px 0', borderRadius: 8, border: 'none',
                  background: 'var(--danger)', color: 'white', cursor: 'pointer', fontSize: 13, fontWeight: 600
                }}>Clear</button>
                <button onClick={() => setShowClearConfirm(false)} style={{
                  flex: 1, padding: '7px 0', borderRadius: 8, border: '1px solid var(--border)',
                  background: 'var(--bg-elevated)', color: 'var(--text-primary)', cursor: 'pointer', fontSize: 13
                }}>Cancel</button>
              </div>
            </div>
          )}

          {/* Block */}
          {!isGroup && (
            <>
              {!showBlockConfirm ? (
                <div className="contact-info-row danger-row" style={{ cursor: 'pointer' }}
                  onClick={() => setShowBlockConfirm(true)}>
                  <div className="contact-info-row-left">
                    <div className="contact-info-row-icon" style={{ color: 'var(--danger)' }}><Ban size={18} /></div>
                    <span style={{ color: 'var(--danger)' }}>
                      {isBlocked ? `Unblock ${name}` : `Block ${name}`}
                    </span>
                  </div>
                </div>
              ) : (
                <div style={{ padding: '12px 20px', background: 'rgba(255,84,112,0.08)', borderRadius: 8, margin: '4px 12px' }}>
                  <div style={{ fontSize: 13, color: 'var(--text-primary)', marginBottom: 10 }}>
                    {isBlocked ? `Unblock ${name}?` : `Block ${name}? They won't be able to message you.`}
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button onClick={handleToggleBlock} style={{
                      flex: 1, padding: '7px 0', borderRadius: 8, border: 'none',
                      background: 'var(--danger)', color: 'white', cursor: 'pointer', fontSize: 13, fontWeight: 600
                    }}>{isBlocked ? 'Unblock' : 'Block'}</button>
                    <button onClick={() => setShowBlockConfirm(false)} style={{
                      flex: 1, padding: '7px 0', borderRadius: 8, border: '1px solid var(--border)',
                      background: 'var(--bg-elevated)', color: 'var(--text-primary)', cursor: 'pointer', fontSize: 13
                    }}>Cancel</button>
                  </div>
                </div>
              )}

              {/* Report */}
              {!showReportConfirm ? (
                <div className="contact-info-row danger-row" style={{ cursor: 'pointer' }}
                  onClick={() => setShowReportConfirm(true)}>
                  <div className="contact-info-row-left">
                    <div className="contact-info-row-icon" style={{ color: 'var(--danger)' }}><Flag size={18} /></div>
                    <span style={{ color: 'var(--danger)' }}>Report {name}</span>
                  </div>
                </div>
              ) : (
                <div style={{ padding: '12px 20px', background: 'rgba(255,84,112,0.08)', borderRadius: 8, margin: '4px 12px' }}>
                  <div style={{ fontSize: 13, color: 'var(--text-primary)', marginBottom: 10 }}>
                    Report {name} for inappropriate behavior?
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button onClick={handleReport} style={{
                      flex: 1, padding: '7px 0', borderRadius: 8, border: 'none',
                      background: 'var(--danger)', color: 'white', cursor: 'pointer', fontSize: 13, fontWeight: 600
                    }}>Report</button>
                    <button onClick={() => setShowReportConfirm(false)} style={{
                      flex: 1, padding: '7px 0', borderRadius: 8, border: '1px solid var(--border)',
                      background: 'var(--bg-elevated)', color: 'var(--text-primary)', cursor: 'pointer', fontSize: 13
                    }}>Cancel</button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

      </div>
    </div>
  )
}