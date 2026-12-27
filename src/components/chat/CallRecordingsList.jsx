import { useEffect, useState, useRef } from 'react'
import { Phone, Video, Play, Square, Download, Trash2, Lock, HardDrive } from 'lucide-react'
import { format, isToday, isYesterday } from 'date-fns'
import Avatar from '../ui/Avatar'
import {
  listRecordings,
  getRecording,
  deleteRecording,
  clearAllRecordings,
  formatBytes,
  formatRecordingDuration,
  getExtensionForMime,
  RECORDINGS_CHANGED_EVENT,
} from '../../lib/callRecordingStore'

function formatRecDate(dateStr) {
  if (!dateStr) return ''
  const d = new Date(dateStr)
  if (isNaN(d.getTime())) return ''
  if (isToday(d)) return `Today, ${format(d, 'HH:mm')}`
  if (isYesterday(d)) return `Yesterday, ${format(d, 'HH:mm')}`
  return format(d, 'dd/MM/yy, HH:mm')
}

export default function CallRecordingsList({ userId, compact = false }) {
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [activeId, setActiveId] = useState(null)
  const [activeUrl, setActiveUrl] = useState(null)
  const [activeType, setActiveType] = useState('audio')
  const [error, setError] = useState('')
  const urlRef = useRef(null)

  function revokeActiveUrl() {
    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current)
      urlRef.current = null
    }
    setActiveUrl(null)
    setActiveId(null)
  }

  async function refresh() {
    if (!userId) {
      setItems([])
      setLoading(false)
      return
    }
    try {
      const list = await listRecordings(userId)
      setItems(list)
      setError('')
    } catch (err) {
      setError(err?.message || 'Could not load recordings.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    refresh()
    const onChanged = () => refresh()
    window.addEventListener(RECORDINGS_CHANGED_EVENT, onChanged)
    return () => {
      window.removeEventListener(RECORDINGS_CHANGED_EVENT, onChanged)
      revokeActiveUrl()
    }
  }, [userId])

  async function handlePlay(item) {
    if (activeId === item.id) {
      revokeActiveUrl()
      return
    }
    try {
      revokeActiveUrl()
      const full = await getRecording(item.id)
      if (!full?.blob) {
        setError('Recording file is unavailable on this device.')
        return
      }
      const url = URL.createObjectURL(full.blob)
      urlRef.current = url
      setActiveType(item.callType)
      setActiveUrl(url)
      setActiveId(item.id)
      setError('')
    } catch {
      setError('Could not open recording.')
    }
  }

  async function handleDownload(item) {
    try {
      const full = await getRecording(item.id)
      if (!full?.blob) return
      const url = URL.createObjectURL(full.blob)
      const ext = getExtensionForMime(full.mimeType, item.callType)
      const safeName = (item.peerName || 'call').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 32)
      const stamp = format(new Date(item.createdAt || Date.now()), 'yyyyMMdd_HHmm')
      const a = document.createElement('a')
      a.href = url
      a.download = `wavechat_${item.callType}_${safeName}_${stamp}.${ext}`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      setTimeout(() => URL.revokeObjectURL(url), 1500)
    } catch {
      setError('Could not download recording.')
    }
  }

  async function handleDelete(item) {
    if (activeId === item.id) revokeActiveUrl()
    try {
      await deleteRecording(item.id, userId)
    } catch {
      setError('Could not delete recording.')
    }
  }

  async function handleClearAll() {
    revokeActiveUrl()
    try {
      await clearAllRecordings(userId)
    } catch {
      setError('Could not clear recordings.')
    }
  }

  const totalBytes = items.reduce((sum, i) => sum + (i.sizeBytes || 0), 0)

  if (loading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', padding: 28 }}>
        <div className="spinner" />
      </div>
    )
  }

  return (
    <div className={`rec-list-wrap${compact ? ' compact' : ''}`}>
      <div className="rec-privacy-note">
        <Lock size={13} />
        <span>Stored privately on this device only — never uploaded.</span>
      </div>

      {error && (
        <div className="rec-error-banner">{error}</div>
      )}

      {items.length > 0 && (
        <div className="rec-summary-bar">
          <span className="rec-summary-stat">
            <HardDrive size={13} />
            {items.length} saved · {formatBytes(totalBytes)}
          </span>
          <button type="button" className="rec-clear-btn" onClick={handleClearAll}>
            Clear all
          </button>
        </div>
      )}

      {items.length === 0 ? (
        <div className="rec-empty">
          <div className="rec-empty-icon"><Phone size={24} /></div>
          <div className="rec-empty-title">No saved recordings</div>
          <div className="rec-empty-sub">
            Turn on Allow Voice or Video Recording in Settings → Privacy to record calls safely on this device.
          </div>
        </div>
      ) : (
        <div className="rec-items">
          {items.map(item => {
            const isPlaying = activeId === item.id
            const isVideo = item.callType === 'video'
            return (
              <div key={item.id} className={`rec-item${isPlaying ? ' playing' : ''}`}>
                <div className="rec-item-main">
                  <Avatar src={item.peerAvatar} name={item.peerName} size={10} />
                  <div className="rec-item-info">
                    <div className="rec-item-name">{item.peerName}</div>
                    <div className="rec-item-meta">
                      {isVideo ? <Video size={12} /> : <Phone size={12} />}
                      <span>{formatRecDate(item.createdAt)}</span>
                      <span>·</span>
                      <span>{formatRecordingDuration(item.durationSeconds)}</span>
                      <span>·</span>
                      <span>{formatBytes(item.sizeBytes)}</span>
                    </div>
                  </div>
                  <div className="rec-item-actions">
                    <button
                      type="button"
                      className={`rec-action-btn primary${isPlaying ? ' active' : ''}`}
                      onClick={() => handlePlay(item)}
                      title={isPlaying ? 'Stop' : 'Play'}
                      aria-label={isPlaying ? 'Stop' : 'Play'}
                    >
                      {isPlaying ? <Square size={13} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
                    </button>
                    <button
                      type="button"
                      className="rec-action-btn"
                      onClick={() => handleDownload(item)}
                      title="Download"
                      aria-label="Download recording"
                    >
                      <Download size={14} />
                    </button>
                    <button
                      type="button"
                      className="rec-action-btn danger"
                      onClick={() => handleDelete(item)}
                      title="Delete"
                      aria-label="Delete recording"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                {isPlaying && activeUrl && (
                  <div className="rec-player-box">
                    {activeType === 'video' ? (
                      <video
                        src={activeUrl}
                        controls
                        autoPlay
                        playsInline
                        className="rec-video-player"
                      />
                    ) : (
                      <audio
                        src={activeUrl}
                        controls
                        autoPlay
                        className="rec-audio-player"
                      />
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
