import { useState, useRef, useEffect } from 'react'
import { X, Type, Image as ImageIcon, Palette, Send } from 'lucide-react'
import {
  STATUS_BACKGROUNDS,
  STATUS_FONTS,
  getStatusFontSpec,
  compressStatusImage,
  createStatus,
} from '../../lib/statusService'

export default function StatusComposerModal({ initialMode = 'text', profile, wavechatUserId, onClose, onPosted }) {
  const [mode, setMode] = useState(initialMode === 'image' ? 'image' : 'text')
  const [text, setText] = useState('')
  const [bgIndex, setBgIndex] = useState(0)
  const [fontIndex, setFontIndex] = useState(0)
  const [imageData, setImageData] = useState('')
  const [compressing, setCompressing] = useState(false)
  const [posting, setPosting] = useState(false)
  const [error, setError] = useState('')
  const fileInputRef = useRef(null)
  const textAreaRef = useRef(null)

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && !posting) onClose?.()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, posting])

  useEffect(() => {
    if (mode === 'text') {
      textAreaRef.current?.focus()
    }
  }, [mode])

  useEffect(() => {
    if (initialMode === 'image' && !imageData) {
      fileInputRef.current?.click()
    }
  }, [])

  const currentBg = STATUS_BACKGROUNDS[bgIndex]
  const currentFont = STATUS_FONTS[fontIndex]
  const fontSpec = getStatusFontSpec(currentFont.id)

  async function handleFileChange(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setError('')
    setCompressing(true)
    try {
      const compressed = await compressStatusImage(file)
      setImageData(compressed)
      setMode('image')
    } catch (err) {
      setError(err?.message || 'Could not process this photo.')
    } finally {
      setCompressing(false)
    }
  }

  async function handlePost() {
    if (posting || compressing) return
    setError('')

    if (mode === 'text' && !text.trim()) {
      setError('Type a status update first.')
      return
    }
    if (mode === 'image' && !imageData) {
      fileInputRef.current?.click()
      return
    }

    setPosting(true)
    try {
      await createStatus({
        type: mode,
        text: text.trim(),
        bgColor: currentBg,
        fontStyle: currentFont.id,
        imageData: mode === 'image' ? imageData : '',
        authorName: profile?.display_name,
        authorAvatar: profile?.avatar_url,
        wavechatUserId,
      })
      onPosted?.()
      onClose?.()
    } catch (err) {
      const raw = err?.message || 'Could not post status.'
      setError(raw.includes('permission') ? 'Permission denied. Please sign in with Google again.' : 'Could not post status. Please try again.')
    } finally {
      setPosting(false)
    }
  }

  const canSend = mode === 'text' ? Boolean(text.trim()) : Boolean(imageData)

  return (
    <div
      className="status-composer-overlay"
      style={{ background: mode === 'text' ? currentBg : '#0b141a' }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={handleFileChange}
      />

      {/* Top Toolbar */}
      <div className="status-composer-top">
        <button
          type="button"
          className="status-circle-btn"
          onClick={onClose}
          disabled={posting}
          title="Close"
        >
          <X size={22} />
        </button>

        <div className="status-composer-tools">
          <button
            type="button"
            className={`status-circle-btn ${mode === 'text' ? 'active' : ''}`}
            onClick={() => setMode('text')}
            title="Text status"
          >
            <Type size={19} />
          </button>
          <button
            type="button"
            className={`status-circle-btn ${mode === 'image' ? 'active' : ''}`}
            onClick={() => fileInputRef.current?.click()}
            title="Photo status"
          >
            <ImageIcon size={19} />
          </button>
          {mode === 'text' && (
            <>
              <button
                type="button"
                className="status-circle-btn"
                onClick={() => setFontIndex(i => (i + 1) % STATUS_FONTS.length)}
                title={`Font: ${currentFont.label}`}
                style={{ fontFamily: fontSpec.family, fontWeight: 700, fontSize: 16 }}
              >
                T
              </button>
              <button
                type="button"
                className="status-circle-btn"
                onClick={() => setBgIndex(i => (i + 1) % STATUS_BACKGROUNDS.length)}
                title="Change background"
              >
                <Palette size={19} />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Main Canvas */}
      <div className="status-composer-stage">
        {mode === 'text' ? (
          <textarea
            ref={textAreaRef}
            className="status-composer-textarea"
            placeholder="Type a status"
            value={text}
            maxLength={400}
            onChange={e => {
              setText(e.target.value)
              if (error) setError('')
            }}
            style={{
              fontFamily: fontSpec.family,
              fontWeight: fontSpec.weight,
            }}
          />
        ) : (
          <div className="status-composer-image-stage">
            {compressing ? (
              <div className="status-composer-placeholder">
                <div className="spinner" />
                <span>Preparing photo...</span>
              </div>
            ) : imageData ? (
              <img src={imageData} alt="Status preview" className="status-composer-preview-img" />
            ) : (
              <button
                type="button"
                className="status-composer-pick-btn"
                onClick={() => fileInputRef.current?.click()}
              >
                <ImageIcon size={36} />
                <span>Choose a photo</span>
              </button>
            )}
          </div>
        )}
      </div>

      {error && <div className="status-composer-error">{error}</div>}

      {/* Bottom Bar */}
      <div className="status-composer-bottom">
        {mode === 'image' ? (
          <input
            type="text"
            className="status-caption-input"
            placeholder="Add a caption..."
            value={text}
            maxLength={400}
            onChange={e => setText(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && canSend) handlePost()
            }}
          />
        ) : (
          <div className="status-composer-hint">
            <span>{currentFont.label}</span>
            <span>·</span>
            <span>{text.length}/400</span>
            <span>·</span>
            <span>Expires in 24h</span>
          </div>
        )}

        <button
          type="button"
          className="status-send-fab"
          onClick={handlePost}
          disabled={!canSend || posting || compressing}
          title="Post status"
        >
          {posting ? <div className="spinner" style={{ width: 20, height: 20, borderWidth: 2 }} /> : <Send size={20} />}
        </button>
      </div>
    </div>
  )
}
