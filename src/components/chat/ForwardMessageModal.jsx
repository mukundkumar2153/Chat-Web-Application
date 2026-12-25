import { useState } from 'react'
import { X, Forward, Search, Check } from 'lucide-react'
import { useChat } from '../../context/ChatContext'
import Avatar from '../ui/Avatar'

export default function ForwardMessageModal({ message, onClose }) {
  const { conversations, sendMessage } = useChat()
  const [query, setQuery] = useState('')
  const [sendingTo, setSendingTo] = useState(null)
  const [sentIds, setSentIds] = useState(new Set())
  const [error, setError] = useState('')

  const filtered = conversations.filter(c => {
    if (!query.trim()) return true
    const name = c.is_group ? c.name : c.other_user?.display_name || ''
    return name.toLowerCase().includes(query.toLowerCase())
  })

  async function handleForward(conv) {
    if (sendingTo || sentIds.has(conv.id)) return
    setSendingTo(conv.id)
    setError('')
    const { error: sendErr } = await sendMessage({
      conversationId: conv.id,
      content: message.content || '',
      type: 'text',
    })
    setSendingTo(null)
    if (sendErr) {
      setError(sendErr.message || 'Could not forward message.')
      return
    }
    setSentIds(prev => new Set(prev).add(conv.id))
  }

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose?.()}>
      <div className="modal" style={{ maxWidth: 420, maxHeight: '75vh', display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
          <div className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8, margin: 0 }}>
            <Forward size={18} color="var(--accent)" /> Forward message
          </div>
          <button className="icon-btn" onClick={onClose}><X size={18} /></button>
        </div>

        <div style={{
          fontSize: 12, color: 'var(--text-secondary)',
          background: 'var(--bg-elevated)', borderRadius: 8,
          padding: '8px 12px', marginBottom: 12,
          borderLeft: '3px solid var(--accent)',
          maxHeight: 68, overflow: 'hidden', textOverflow: 'ellipsis',
        }}>
          {message?.content}
        </div>

        <div className="search-input-wrap" style={{ marginBottom: 10 }}>
          <Search size={14} color="var(--text-muted)" />
          <input
            placeholder="Search chats..."
            value={query}
            onChange={e => setQuery(e.target.value)}
            autoFocus
            style={{ fontSize: 13 }}
          />
        </div>

        {error && (
          <div className="error-msg" style={{ marginBottom: 10, fontSize: 12 }}>{error}</div>
        )}

        <div style={{ flex: 1, overflowY: 'auto', minHeight: 140 }}>
          {filtered.length === 0 && (
            <div style={{ textAlign: 'center', padding: 24, color: 'var(--text-muted)', fontSize: 13 }}>
              No conversations found
            </div>
          )}
          {filtered.map(conv => {
            const name = conv.is_group ? conv.name : conv.other_user?.display_name || 'Unknown'
            const avatarUrl = conv.is_group ? conv.group_avatar_url : conv.other_user?.avatar_url
            const isSent = sentIds.has(conv.id)
            const isBusy = sendingTo === conv.id
            return (
              <div
                key={conv.id}
                className="user-result-item"
                onClick={() => handleForward(conv)}
                style={{ opacity: isBusy ? 0.6 : 1 }}
              >
                <Avatar src={avatarUrl} name={name} size={10} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 14 }} className="truncate">{name}</div>
                </div>
                {isSent ? (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, color: 'var(--online)', fontWeight: 600 }}>
                    <Check size={14} /> Sent
                  </span>
                ) : (
                  <span style={{ fontSize: 12, color: 'var(--accent)', fontWeight: 600 }}>
                    {isBusy ? 'Sending...' : 'Send'}
                  </span>
                )}
              </div>
            )
          })}
        </div>

        <button className="secondary-btn" onClick={onClose} style={{ marginTop: 12 }}>
          Done
        </button>
      </div>
    </div>
  )
}
