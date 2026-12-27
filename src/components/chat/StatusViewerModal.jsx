import { useState, useEffect, useRef, useCallback } from 'react'
import { X, ChevronLeft, ChevronRight, Eye, Heart, Trash2, Pause, Play } from 'lucide-react'
import Avatar from '../ui/Avatar'
import ConfirmDialog from './ConfirmDialog'
import {
  formatStatusTime,
  getStatusFontSpec,
  recordStatusView,
  fetchStatusViewers,
  checkIfLiked,
  toggleStatusLike,
  deleteStatus,
} from '../../lib/statusService'

const SLIDE_DURATION_MS = 5000

export default function StatusViewerModal({
  groups,
  initialGroupIndex = 0,
  initialStatusIndex = 0,
  currentUid,
  viewerProfile,
  onClose,
  onStatusViewed,
  onStatusDeleted,
}) {
  const [groupIdx, setGroupIdx] = useState(initialGroupIndex)
  const [statusIdx, setStatusIdx] = useState(initialStatusIndex)
  const [progress, setProgress] = useState(0)
  const [paused, setPaused] = useState(false)
  const [liked, setLiked] = useState(false)
  const [likeBusy, setLikeBusy] = useState(false)
  const [likeOverrides, setLikeOverrides] = useState({})
  const [showViewers, setShowViewers] = useState(false)
  const [viewers, setViewers] = useState([])
  const [loadingViewers, setLoadingViewers] = useState(false)
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [viewerError, setViewerError] = useState('')
  const [deletedIds, setDeletedIds] = useState(() => new Set())

  const progressRef = useRef(0)
  const lastTickRef = useRef(0)
  const recordedIdsRef = useRef(new Set())

  const visibleGroups = groups
    .map(g => ({ ...g, statuses: g.statuses.filter(s => !deletedIds.has(s.id)) }))
    .filter(g => g.statuses.length > 0)

  const currentGroup = visibleGroups[groupIdx]
  const currentStatus = currentGroup?.statuses?.[statusIdx]
  const isOwner = Boolean(currentStatus && currentStatus.authorUid === currentUid)

  const goNext = useCallback(() => {
    if (!currentGroup) {
      onClose?.()
      return
    }
    if (statusIdx < currentGroup.statuses.length - 1) {
      setStatusIdx(i => i + 1)
    } else if (groupIdx < visibleGroups.length - 1) {
      setGroupIdx(g => g + 1)
      setStatusIdx(0)
    } else {
      onClose?.()
    }
  }, [currentGroup, statusIdx, groupIdx, visibleGroups.length, onClose])

  const goPrev = useCallback(() => {
    if (statusIdx > 0) {
      setStatusIdx(i => i - 1)
    } else if (groupIdx > 0) {
      const prevGroup = visibleGroups[groupIdx - 1]
      setGroupIdx(g => g - 1)
      setStatusIdx(Math.max(0, (prevGroup?.statuses?.length || 1) - 1))
    } else {
      progressRef.current = 0
      setProgress(0)
    }
  }, [statusIdx, groupIdx, visibleGroups])

  // Reset slide progress & sync viewed/liked state on slide change
  useEffect(() => {
    if (!currentStatus) {
      onClose?.()
      return
    }
    progressRef.current = 0
    setProgress(0)
    setShowViewers(false)
    setViewers([])
    setViewerError('')
    setLiked(false)

    let cancelled = false

    if (!recordedIdsRef.current.has(currentStatus.id)) {
      recordedIdsRef.current.add(currentStatus.id)
      recordStatusView(currentStatus, viewerProfile).then(() => {
        if (!cancelled) onStatusViewed?.(currentStatus.id)
      })
    }

    checkIfLiked(currentStatus.id).then(isLiked => {
      if (!cancelled) setLiked(isLiked)
    })

    return () => {
      cancelled = true
    }
  }, [currentStatus?.id])

  // Progress timer
  useEffect(() => {
    if (!currentStatus || paused || showViewers || confirmDeleteOpen) return
    lastTickRef.current = performance.now()
    const timer = window.setInterval(() => {
      const now = performance.now()
      const delta = now - lastTickRef.current
      lastTickRef.current = now
      const next = progressRef.current + (delta / SLIDE_DURATION_MS) * 100
      if (next >= 100) {
        progressRef.current = 100
        setProgress(100)
        window.clearInterval(timer)
        goNext()
      } else {
        progressRef.current = next
        setProgress(next)
      }
    }, 50)
    return () => window.clearInterval(timer)
  }, [currentStatus?.id, paused, showViewers, confirmDeleteOpen, goNext])

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e) => {
      if (confirmDeleteOpen) return
      if (e.key === 'Escape') {
        if (showViewers) setShowViewers(false)
        else onClose?.()
      } else if (e.key === 'ArrowRight') {
        goNext()
      } else if (e.key === 'ArrowLeft') {
        goPrev()
      } else if (e.key === ' ') {
        e.preventDefault()
        setPaused(p => !p)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [goNext, goPrev, onClose, showViewers, confirmDeleteOpen])

  async function handleOpenViewers() {
    if (!isOwner || !currentStatus) return
    setShowViewers(true)
    setLoadingViewers(true)
    setViewerError('')
    try {
      const list = await fetchStatusViewers(currentStatus.id)
      setViewers(list)
    } catch {
      setViewerError('Could not load viewers.')
    } finally {
      setLoadingViewers(false)
    }
  }

  async function handleToggleLike() {
    if (!currentStatus || likeBusy) return
    setLikeBusy(true)
    setViewerError('')
    const currentCount = likeOverrides[currentStatus.id] ?? (currentStatus.likeCount || 0)
    const nextLiked = !liked
    setLiked(nextLiked)
    setLikeOverrides(prev => ({
      ...prev,
      [currentStatus.id]: Math.max(0, currentCount + (nextLiked ? 1 : -1)),
    }))
    try {
      await toggleStatusLike(currentStatus.id, liked, viewerProfile?.display_name)
    } catch {
      setLiked(liked)
      setLikeOverrides(prev => ({ ...prev, [currentStatus.id]: currentCount }))
      setViewerError('Could not update reaction.')
    } finally {
      setLikeBusy(false)
    }
  }

  async function handleDeleteConfirm() {
    if (!currentStatus || deleting) return
    setDeleting(true)
    setViewerError('')
    try {
      await deleteStatus(currentStatus.id)
      const deletedId = currentStatus.id
      setDeletedIds(prev => {
        const next = new Set(prev)
        next.add(deletedId)
        return next
      })
      setConfirmDeleteOpen(false)
      onStatusDeleted?.(deletedId)
      if (currentGroup.statuses.length <= 1) {
        if (visibleGroups.length <= 1) {
          onClose?.()
        } else if (groupIdx >= visibleGroups.length - 1) {
          setGroupIdx(Math.max(0, groupIdx - 1))
          setStatusIdx(0)
        } else {
          setStatusIdx(0)
        }
      } else if (statusIdx >= currentGroup.statuses.length - 1) {
        setStatusIdx(Math.max(0, statusIdx - 1))
      }
    } catch {
      setViewerError('Could not delete status.')
    } finally {
      setDeleting(false)
    }
  }

  if (!currentGroup || !currentStatus) return null

  const fontSpec = getStatusFontSpec(currentStatus.fontStyle)
  const displayLikes = likeOverrides[currentStatus.id] ?? (currentStatus.likeCount || 0)
  const displayViews = currentStatus.viewerCount || 0

  return (
    <div
      className="status-viewer-overlay"
      style={{
        background: currentStatus.type === 'text' ? currentStatus.bgColor : '#0b141a',
      }}
    >
      {/* Progress Bars */}
      <div className="status-progress-row">
        {currentGroup.statuses.map((st, idx) => {
          const widthPct = idx < statusIdx ? 100 : idx === statusIdx ? progress : 0
          return (
            <div key={st.id} className="status-progress-track">
              <div className="status-progress-fill" style={{ width: `${widthPct}%` }} />
            </div>
          )
        })}
      </div>

      {/* Header */}
      <div className="status-viewer-header">
        <div className="status-viewer-author">
          <Avatar src={currentGroup.authorAvatar} name={currentGroup.authorName} size={10} />
          <div style={{ minWidth: 0 }}>
            <div className="status-viewer-name truncate">
              {isOwner ? 'My status' : currentGroup.authorName}
            </div>
            <div className="status-viewer-time">{formatStatusTime(currentStatus.createdAt)}</div>
          </div>
        </div>

        <div className="status-viewer-actions">
          <button
            type="button"
            className="status-circle-btn"
            onClick={() => setPaused(p => !p)}
            title={paused ? 'Resume' : 'Pause'}
          >
            {paused ? <Play size={18} /> : <Pause size={18} />}
          </button>
          {isOwner && (
            <button
              type="button"
              className="status-circle-btn danger"
              onClick={() => setConfirmDeleteOpen(true)}
              title="Delete status"
            >
              <Trash2 size={18} />
            </button>
          )}
          <button type="button" className="status-circle-btn" onClick={onClose} title="Close">
            <X size={22} />
          </button>
        </div>
      </div>

      {/* Content Stage with tap left/right navigation */}
      <div className="status-viewer-stage">
        <div
          className="status-tap-zone left"
          onClick={goPrev}
          onPointerDown={() => setPaused(true)}
          onPointerUp={() => setPaused(false)}
          onPointerLeave={() => setPaused(false)}
        />
        <div
          className="status-tap-zone right"
          onClick={goNext}
          onPointerDown={() => setPaused(true)}
          onPointerUp={() => setPaused(false)}
          onPointerLeave={() => setPaused(false)}
        />

        {currentStatus.type === 'text' ? (
          <div
            className="status-viewer-text"
            style={{ fontFamily: fontSpec.family, fontWeight: fontSpec.weight }}
          >
            {currentStatus.text}
          </div>
        ) : (
          <img
            src={currentStatus.imageData}
            alt={currentStatus.text || 'Status photo'}
            className="status-viewer-image"
          />
        )}

        {/* Desktop side chevrons */}
        {(groupIdx > 0 || statusIdx > 0) && (
          <button
            type="button"
            className="status-nav-arrow left"
            onClick={goPrev}
            title="Previous"
          >
            <ChevronLeft size={26} />
          </button>
        )}
        {(groupIdx < visibleGroups.length - 1 || statusIdx < currentGroup.statuses.length - 1) && (
          <button
            type="button"
            className="status-nav-arrow right"
            onClick={goNext}
            title="Next"
          >
            <ChevronRight size={26} />
          </button>
        )}
      </div>

      {/* Photo Caption */}
      {currentStatus.type === 'image' && currentStatus.text && (
        <div className="status-viewer-caption">{currentStatus.text}</div>
      )}

      {viewerError && <div className="status-composer-error">{viewerError}</div>}

      {/* Bottom Footer */}
      <div className="status-viewer-footer">
        {isOwner ? (
          <button type="button" className="status-footer-pill" onClick={handleOpenViewers}>
            <Eye size={18} />
            <span>{displayViews} {displayViews === 1 ? 'view' : 'views'}</span>
          </button>
        ) : (
          <div />
        )}

        <button
          type="button"
          className={`status-footer-pill ${liked ? 'liked' : ''}`}
          onClick={handleToggleLike}
          disabled={likeBusy}
          title={liked ? 'Unlike' : 'Like status'}
        >
          <Heart size={19} fill={liked ? 'currentColor' : 'none'} />
          {displayLikes > 0 && <span>{displayLikes}</span>}
        </button>
      </div>

      {/* Owner Viewers Drawer */}
      {showViewers && (
        <div className="status-viewers-backdrop" onClick={() => setShowViewers(false)}>
          <div className="status-viewers-sheet" onClick={e => e.stopPropagation()}>
            <div className="status-viewers-header">
              <span>Viewed by {displayViews}</span>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setShowViewers(false)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="status-viewers-list">
              {loadingViewers ? (
                <div style={{ display: 'flex', justifyContent: 'center', padding: 24 }}>
                  <div className="spinner" />
                </div>
              ) : viewers.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '24px 12px', color: 'var(--text-muted)', fontSize: 13 }}>
                  No views yet
                </div>
              ) : (
                viewers.map(v => (
                  <div key={v.id} className="status-viewer-row">
                    <Avatar src={v.viewerAvatar} name={v.viewerName} size={9} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div className="truncate" style={{ fontSize: 14, fontWeight: 500, color: 'var(--text-primary)' }}>
                        {v.viewerName}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        {formatStatusTime(v.viewedAt)}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {confirmDeleteOpen && (
        <ConfirmDialog
          title="Delete status?"
          message="This status update will be permanently removed for everyone."
          confirmLabel="Delete"
          danger
          loading={deleting}
          onConfirm={handleDeleteConfirm}
          onCancel={() => setConfirmDeleteOpen(false)}
        />
      )}
    </div>
  )
}
