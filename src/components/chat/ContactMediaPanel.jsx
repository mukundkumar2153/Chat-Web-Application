import { useEffect, useState, useRef, useMemo } from 'react'
import {
  ArrowLeft,
  Image as ImageIcon,
  Film,
  FileText,
  Mic,
  Link2,
  Download,
  Play,
  Square,
  ExternalLink,
  X,
} from 'lucide-react'
import { format } from 'date-fns'
import { supabase } from '../../lib/supabase'
import { decryptText } from '../../lib/crypto'
import { getConversationKey } from '../../lib/encryption'
import { downloadAndDecryptFile, formatFileSize } from '../../lib/media'
import { getLocalClearedAt } from '../../lib/contactOverrides'

const URL_REGEX = /https?:\/\/[^\s<>"{}|\\^`[\]]+/gi

const TABS = [
  { id: 'photos', label: 'Photos', icon: ImageIcon },
  { id: 'videos', label: 'Videos', icon: Film },
  { id: 'docs', label: 'PDF / Docs', icon: FileText },
  { id: 'audio', label: 'Audio', icon: Mic },
  { id: 'links', label: 'Links', icon: Link2 },
]

function isPdfItem(item) {
  const mime = (item.mime_type || '').toLowerCase()
  const label = (item._label || '').toLowerCase()
  return mime.includes('pdf') || label.endsWith('.pdf')
}

function safeFormatDate(dateStr) {
  if (!dateStr) return ''
  const d = new Date(dateStr)
  return isNaN(d.getTime()) ? '' : format(d, 'dd MMM yyyy, HH:mm')
}

export default function ContactMediaPanel({ conversationId, myUserId, initialTab = 'photos', onClose }) {
  const [tab, setTab] = useState(initialTab)
  const [loading, setLoading] = useState(true)
  const [items, setItems] = useState([])
  const [links, setLinks] = useState([])
  const [busyId, setBusyId] = useState(null)
  const [error, setError] = useState('')
  const [previewItem, setPreviewItem] = useState(null) // { id, type, url, label }
  const [activeAudioId, setActiveAudioId] = useState(null)
  const [activeAudioUrl, setActiveAudioUrl] = useState(null)
  const keyRef = useRef(null)
  const objectUrlsRef = useRef(new Set())

  function trackUrl(url) {
    if (url) objectUrlsRef.current.add(url)
    return url
  }

  function revokeAllUrls() {
    objectUrlsRef.current.forEach(u => {
      try { URL.revokeObjectURL(u) } catch {}
    })
    objectUrlsRef.current.clear()
  }

  useEffect(() => {
    loadAll()
    return () => revokeAllUrls()
  }, [conversationId, myUserId])

  async function loadAll() {
    if (!conversationId || !myUserId) {
      setLoading(false)
      return
    }
    setLoading(true)
    setError('')
    try {
      const localCleared = getLocalClearedAt(myUserId, conversationId)
      let remoteCleared = null
      try {
        const { data: mem } = await supabase
          .from('conversation_members')
          .select('cleared_at')
          .eq('conversation_id', conversationId)
          .eq('user_id', myUserId)
          .maybeSingle()
        remoteCleared = mem?.cleared_at || null
      } catch {}
      const clearedCutoff = [localCleared, remoteCleared]
        .filter(Boolean)
        .sort((a, b) => new Date(a).getTime() - new Date(b).getTime())
        .pop() || null

      let query = supabase
        .from('messages')
        .select('id, message_type, storage_path, file_nonce, file_size, mime_type, created_at, content, nonce, thumbnail_ciphertext, thumbnail_nonce')
        .eq('conversation_id', conversationId)
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .limit(150)

      if (clearedCutoff) query = query.gt('created_at', clearedCutoff)

      const { data, error: fetchErr } = await query
      if (fetchErr) throw fetchErr

      let key = null
      try {
        key = await getConversationKey({ conversationId, myUserId })
      } catch {}
      keyRef.current = key

      const mediaRows = []
      const linkRows = []

      for (const m of data || []) {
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

        if (['image', 'video', 'document', 'voice', 'audio'].includes(m.message_type)) {
          mediaRows.push({ ...m, _thumb: thumb, _label: label })
        } else if (m.message_type === 'text' && typeof label === 'string') {
          const matches = label.match(URL_REGEX)
          if (matches && matches.length > 0) {
            for (const url of matches) {
              linkRows.push({
                id: `${m.id}_${url}`,
                url,
                text: label,
                created_at: m.created_at,
              })
            }
          }
        }
      }

      setItems(mediaRows)
      setLinks(linkRows)
    } catch (err) {
      setError(err?.message || 'Could not load shared media.')
    } finally {
      setLoading(false)
    }
  }

  const photos = useMemo(() => items.filter(m => m.message_type === 'image'), [items])
  const videos = useMemo(() => items.filter(m => m.message_type === 'video'), [items])
  const docs = useMemo(() => items.filter(m => m.message_type === 'document'), [items])
  const audios = useMemo(() => items.filter(m => m.message_type === 'voice' || m.message_type === 'audio'), [items])

  const counts = {
    photos: photos.length,
    videos: videos.length,
    docs: docs.length,
    audio: audios.length,
    links: links.length,
  }

  async function decryptUrl(item) {
    if (!item.storage_path) throw new Error('File path unavailable.')
    let key = keyRef.current
    if (!key) {
      key = await getConversationKey({ conversationId, myUserId })
      keyRef.current = key
    }
    if (!key || !item.file_nonce) {
      throw new Error('Encryption key not ready to open this file.')
    }
    const url = await downloadAndDecryptFile({
      storagePath: item.storage_path,
      fileNonce: item.file_nonce,
      mimeType: item.mime_type || undefined,
      conversationKeyBytes: key,
    })
    return trackUrl(url)
  }

  async function handleOpenMedia(item) {
    setError('')
    setBusyId(item.id)
    try {
      const url = await decryptUrl(item)
      if (item.message_type === 'image' || item.message_type === 'video') {
        setPreviewItem({
          id: item.id,
          type: item.message_type,
          url,
          label: item._label || item.message_type,
          date: safeFormatDate(item.created_at),
        })
      } else {
        // Trigger download for documents/PDFs
        triggerDownload(url, item._label || 'document')
      }
    } catch (err) {
      setError(err?.message || 'Could not open this file.')
    } finally {
      setBusyId(null)
    }
  }

  async function handleDownload(item) {
    setError('')
    setBusyId(item.id)
    try {
      const url = await decryptUrl(item)
      const fallbackName = item.message_type === 'voice'
        ? `voice_${item.id.slice(0, 6)}.webm`
        : (item.message_type === 'video' ? `video_${item.id.slice(0, 6)}.mp4` : `file_${item.id.slice(0, 6)}`)
      triggerDownload(url, (item._label && item._label !== item.message_type) ? item._label : fallbackName)
    } catch (err) {
      setError(err?.message || 'Could not download file.')
    } finally {
      setBusyId(null)
    }
  }

  function triggerDownload(url, filename) {
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
  }

  async function handleToggleAudio(item) {
    if (activeAudioId === item.id) {
      setActiveAudioId(null)
      setActiveAudioUrl(null)
      return
    }
    setError('')
    setBusyId(item.id)
    try {
      const url = await decryptUrl(item)
      setActiveAudioId(item.id)
      setActiveAudioUrl(url)
    } catch (err) {
      setError(err?.message || 'Could not play audio.')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="cmp-root">
      <div className="cmp-header">
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Back">
          <ArrowLeft size={20} />
        </button>
        <span className="cmp-title">Media, links and docs</span>
      </div>

      {/* Category tabs (WhatsApp-style separated Photos / Videos / PDF / Audio / Links) */}
      <div className="cmp-tabs" role="tablist">
        {TABS.map(t => {
          const Icon = t.icon
          const active = tab === t.id
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              className={`cmp-tab${active ? ' active' : ''}`}
              onClick={() => setTab(t.id)}
            >
              <Icon size={13} />
              <span>{t.label}</span>
              <span className="cmp-tab-count">{counts[t.id]}</span>
            </button>
          )
        })}
      </div>

      {error && (
        <div className="cmp-error">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')}><X size={13} /></button>
        </div>
      )}

      <div className="cmp-body">
        {loading && (
          <div style={{ display: 'flex', justifyContent: 'center', padding: 40 }}>
            <div className="spinner" />
          </div>
        )}

        {/* PHOTOS */}
        {!loading && tab === 'photos' && (
          photos.length === 0 ? (
            <EmptyTab icon={<ImageIcon size={28} />} text="No photos shared in this chat" />
          ) : (
            <div className="cmp-media-grid">
              {photos.map(item => (
                <button
                  key={item.id}
                  type="button"
                  className="cmp-media-tile"
                  onClick={() => handleOpenMedia(item)}
                  disabled={busyId === item.id}
                  title={item._label}
                >
                  {item._thumb ? (
                    <img src={item._thumb} alt={item._label} />
                  ) : (
                    <div className="cmp-tile-placeholder"><ImageIcon size={22} /></div>
                  )}
                  {busyId === item.id && <div className="cmp-tile-loading"><div className="spinner" style={{ width: 18, height: 18 }} /></div>}
                </button>
              ))}
            </div>
          )
        )}

        {/* VIDEOS */}
        {!loading && tab === 'videos' && (
          videos.length === 0 ? (
            <EmptyTab icon={<Film size={28} />} text="No videos shared in this chat" />
          ) : (
            <div className="cmp-media-grid">
              {videos.map(item => (
                <button
                  key={item.id}
                  type="button"
                  className="cmp-media-tile video"
                  onClick={() => handleOpenMedia(item)}
                  disabled={busyId === item.id}
                  title={item._label}
                >
                  {item._thumb ? (
                    <img src={item._thumb} alt={item._label} />
                  ) : (
                    <div className="cmp-tile-placeholder video"><Film size={22} /></div>
                  )}
                  <div className="cmp-video-play-badge">
                    {busyId === item.id
                      ? <div className="spinner" style={{ width: 16, height: 16 }} />
                      : <Play size={14} fill="white" color="white" />}
                  </div>
                </button>
              ))}
            </div>
          )
        )}

        {/* PDF / DOCUMENTS */}
        {!loading && tab === 'docs' && (
          docs.length === 0 ? (
            <EmptyTab icon={<FileText size={28} />} text="No PDFs or documents shared yet" />
          ) : (
            <div className="cmp-list">
              {docs.map(item => {
                const isPdf = isPdfItem(item)
                return (
                  <div key={item.id} className="cmp-doc-row">
                    <div className={`cmp-doc-badge${isPdf ? ' pdf' : ''}`}>
                      {isPdf ? 'PDF' : 'DOC'}
                    </div>
                    <div className="cmp-doc-info">
                      <div className="cmp-doc-name">{item._label || 'Document'}</div>
                      <div className="cmp-doc-meta">
                        {formatFileSize(item.file_size)}
                        {item.file_size ? ' · ' : ''}
                        {safeFormatDate(item.created_at)}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="cmp-round-btn"
                      onClick={() => handleDownload(item)}
                      disabled={busyId === item.id}
                      title="Download document"
                      aria-label="Download document"
                    >
                      {busyId === item.id
                        ? <div className="spinner" style={{ width: 14, height: 14 }} />
                        : <Download size={15} />}
                    </button>
                  </div>
                )
              })}
            </div>
          )
        )}

        {/* AUDIO / VOICE NOTES */}
        {!loading && tab === 'audio' && (
          audios.length === 0 ? (
            <EmptyTab icon={<Mic size={28} />} text="No voice notes or audio files yet" />
          ) : (
            <div className="cmp-list">
              {audios.map(item => {
                const isPlaying = activeAudioId === item.id
                return (
                  <div key={item.id} className={`cmp-audio-card${isPlaying ? ' playing' : ''}`}>
                    <div className="cmp-doc-row" style={{ padding: 0, border: 'none', background: 'transparent' }}>
                      <button
                        type="button"
                        className={`cmp-round-btn primary${isPlaying ? ' stop' : ''}`}
                        onClick={() => handleToggleAudio(item)}
                        disabled={busyId === item.id}
                        title={isPlaying ? 'Stop' : 'Play'}
                        aria-label={isPlaying ? 'Stop audio' : 'Play audio'}
                      >
                        {busyId === item.id
                          ? <div className="spinner" style={{ width: 14, height: 14 }} />
                          : isPlaying ? <Square size={12} fill="currentColor" /> : <Play size={13} fill="currentColor" />}
                      </button>
                      <div className="cmp-doc-info">
                        <div className="cmp-doc-name">
                          {item._label && item._label !== 'voice' && item._label !== 'audio'
                            ? item._label
                            : 'Voice message'}
                        </div>
                        <div className="cmp-doc-meta">
                          {formatFileSize(item.file_size)}
                          {item.file_size ? ' · ' : ''}
                          {safeFormatDate(item.created_at)}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="cmp-round-btn"
                        onClick={() => handleDownload(item)}
                        disabled={busyId === item.id}
                        title="Download audio"
                        aria-label="Download audio"
                      >
                        <Download size={14} />
                      </button>
                    </div>
                    {isPlaying && activeAudioUrl && (
                      <audio
                        src={activeAudioUrl}
                        controls
                        autoPlay
                        style={{ width: '100%', height: 36, marginTop: 8 }}
                      />
                    )}
                  </div>
                )
              })}
            </div>
          )
        )}

        {/* LINKS */}
        {!loading && tab === 'links' && (
          links.length === 0 ? (
            <EmptyTab icon={<Link2 size={28} />} text="No links shared in this chat" />
          ) : (
            <div className="cmp-list">
              {links.map(link => (
                <a
                  key={link.id}
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="cmp-link-row"
                >
                  <div className="cmp-link-icon"><Link2 size={16} /></div>
                  <div className="cmp-doc-info">
                    <div className="cmp-doc-name" style={{ color: 'var(--accent)' }}>{link.url}</div>
                    <div className="cmp-doc-meta">{safeFormatDate(link.created_at)}</div>
                  </div>
                  <ExternalLink size={14} color="var(--text-muted)" />
                </a>
              ))}
            </div>
          )
        )}
      </div>

      {/* Inline Photo / Video Full Preview Overlay */}
      {previewItem && (
        <div className="cmp-preview-overlay" onClick={e => e.target === e.currentTarget && setPreviewItem(null)}>
          <div className="cmp-preview-bar">
            <span className="truncate" style={{ fontSize: 13, fontWeight: 600 }}>{previewItem.label}</span>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="cmp-round-btn"
                onClick={() => triggerDownload(previewItem.url, previewItem.label)}
                title="Download"
              >
                <Download size={15} />
              </button>
              <button
                type="button"
                className="cmp-round-btn"
                onClick={() => setPreviewItem(null)}
                title="Close"
              >
                <X size={16} />
              </button>
            </div>
          </div>
          <div className="cmp-preview-stage">
            {previewItem.type === 'video' ? (
              <video src={previewItem.url} controls autoPlay playsInline className="cmp-preview-media" />
            ) : (
              <img src={previewItem.url} alt={previewItem.label} className="cmp-preview-media" />
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function EmptyTab({ icon, text }) {
  return (
    <div className="cmp-empty">
      <div className="cmp-empty-icon">{icon}</div>
      <div style={{ fontSize: 13 }}>{text}</div>
    </div>
  )
}
