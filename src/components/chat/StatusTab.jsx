import { useState, useEffect, useMemo } from 'react'
import { onAuthStateChanged } from 'firebase/auth'
import { CircleDashed, Plus, Camera, Pencil, Eye, Trash2 } from 'lucide-react'
import { firebaseAuth, testFirestoreConnection } from '../../lib/firebase'
import { signInWithGoogleDrive } from '../../lib/googleAuth'
import {
  subscribeActiveStatuses,
  getViewedStatusIds,
  formatStatusTime,
  deleteStatus,
} from '../../lib/statusService'
import Avatar from '../ui/Avatar'
import GoogleSignInButton from '../ui/GoogleSignInButton'
import StatusComposerModal from './StatusComposerModal'
import StatusViewerModal from './StatusViewerModal'
import ConfirmDialog from './ConfirmDialog'

function StatusRing({ src, name, count = 1, allViewed = false, isMine = false, showAdd = false }) {
  const radius = 25
  const circumference = 2 * Math.PI * radius
  const segments = Math.max(1, Math.min(count, 16))
  const gap = segments > 1 ? 4 : 0
  const segLen = Math.max(2, (circumference - gap * segments) / segments)
  const ringColor = allViewed ? 'var(--text-muted)' : '#00a884'

  return (
    <div className="status-ring-wrap">
      {count > 0 && (
        <svg className="status-ring-svg" viewBox="0 0 56 56">
          <circle
            cx="28"
            cy="28"
            r={radius}
            fill="none"
            stroke={ringColor}
            strokeWidth="2.6"
            strokeDasharray={segments > 1 ? `${segLen} ${gap}` : undefined}
            strokeLinecap="round"
            transform="rotate(-90 28 28)"
          />
        </svg>
      )}
      <div className="status-ring-avatar">
        <Avatar src={src} name={name} size={12} />
      </div>
      {isMine && showAdd && (
        <div className="status-add-badge">
          <Plus size={12} color="#fff" strokeWidth={3} />
        </div>
      )}
    </div>
  )
}

export default function StatusTab({ profile, wavechatUserId }) {
  const [fbUser, setFbUser] = useState(() => firebaseAuth.currentUser)
  const [authReady, setAuthReady] = useState(false)
  const [signingIn, setSigningIn] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [myStatuses, setMyStatuses] = useState([])
  const [otherGroups, setOtherGroups] = useState([])
  const [viewedVersion, setViewedVersion] = useState(0)
  const [composerMode, setComposerMode] = useState(null)
  const [viewerState, setViewerState] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [deleting, setDeleting] = useState(false)

  useEffect(() => {
    testFirestoreConnection()
    const unsub = onAuthStateChanged(firebaseAuth, (user) => {
      setFbUser(user)
      setAuthReady(true)
    })
    return () => unsub()
  }, [])

  useEffect(() => {
    if (!fbUser?.uid) {
      setMyStatuses([])
      setOtherGroups([])
      return
    }
    setLoading(true)
    setError('')
    const unsub = subscribeActiveStatuses(
      fbUser.uid,
      ({ myStatuses: mine, otherGroups: others }) => {
        setMyStatuses(mine)
        setOtherGroups(others)
        setLoading(false)
      },
      (err) => {
        console.error('Status listener failed:', err)
        setError('Could not load live statuses right now. Please try again.')
        setLoading(false)
      },
    )
    return () => unsub()
  }, [fbUser?.uid])

  const viewedIds = useMemo(
    () => getViewedStatusIds(fbUser?.uid),
    [fbUser?.uid, viewedVersion, otherGroups.length],
  )

  const recentGroups = useMemo(
    () => otherGroups.filter(g => g.statuses.some(s => !viewedIds.has(s.id))),
    [otherGroups, viewedIds],
  )

  const viewedGroups = useMemo(
    () => otherGroups.filter(g => g.statuses.every(s => viewedIds.has(s.id))),
    [otherGroups, viewedIds],
  )

  async function handleGoogleConnect() {
    setSigningIn(true)
    setError('')
    try {
      await signInWithGoogleDrive()
    } catch (err) {
      if (err?.code !== 'auth/popup-closed-by-user') {
        setError(err?.message || 'Google sign-in failed. Please try again.')
      }
    } finally {
      setSigningIn(false)
    }
  }

  function openMyStatus() {
    if (myStatuses.length === 0) {
      setComposerMode('text')
      return
    }
    setViewerState({
      groups: [
        {
          authorUid: fbUser.uid,
          authorName: profile?.display_name || fbUser.displayName || 'My status',
          authorAvatar: profile?.avatar_url || fbUser.photoURL || '',
          statuses: myStatuses,
        },
      ],
      initialGroupIndex: 0,
      initialStatusIndex: 0,
    })
  }

  function openGroupViewer(groupList, groupIndex) {
    const group = groupList[groupIndex]
    if (!group) return
    const firstUnviewed = group.statuses.findIndex(s => !viewedIds.has(s.id))
    setViewerState({
      groups: groupList,
      initialGroupIndex: groupIndex,
      initialStatusIndex: firstUnviewed >= 0 ? firstUnviewed : 0,
    })
  }

  async function confirmDeleteMine() {
    if (!deleteTarget || deleting) return
    setDeleting(true)
    try {
      await deleteStatus(deleteTarget.id)
      setDeleteTarget(null)
    } catch {
      setError('Could not delete status.')
    } finally {
      setDeleting(false)
    }
  }

  if (!authReady) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', padding: 40 }}>
        <div className="spinner" />
      </div>
    )
  }

  if (!fbUser) {
    return (
      <div className="status-connect-card">
        <div className="status-connect-icon">
          <CircleDashed size={34} color="#00a884" />
        </div>
        <div className="status-connect-title">Live Status Updates</div>
        <div className="status-connect-sub">
          Connect your Google account once to post text & photo statuses that sync live for 24 hours across devices.
        </div>
        <GoogleSignInButton
          onClick={handleGoogleConnect}
          disabled={signingIn}
          label={signingIn ? 'Connecting...' : 'Continue with Google'}
        />
        {error && <div className="status-inline-error">{error}</div>}
      </div>
    )
  }

  const latestMine = myStatuses[myStatuses.length - 1]
  const totalViewsMine = latestMine?.viewerCount || 0

  return (
    <div className="status-tab">
      {error && <div className="status-inline-error" style={{ margin: '8px 12px 0' }}>{error}</div>}

      {/* My Status Row */}
      <div className="status-row" onClick={openMyStatus}>
        <StatusRing
          src={profile?.avatar_url || fbUser.photoURL}
          name={profile?.display_name || fbUser.displayName}
          count={myStatuses.length}
          allViewed={myStatuses.length > 0}
          isMine
          showAdd={myStatuses.length === 0}
        />
        <div className="status-row-info">
          <div className="status-row-name">My status</div>
          <div className="status-row-sub">
            {myStatuses.length === 0
              ? 'Tap to add status update'
              : `${formatStatusTime(latestMine.createdAt)} · ${myStatuses.length} update${myStatuses.length > 1 ? 's' : ''}`}
          </div>
        </div>
        <div className="status-row-actions" onClick={e => e.stopPropagation()}>
          <button
            type="button"
            className="icon-btn"
            title="Text status"
            onClick={() => setComposerMode('text')}
          >
            <Pencil size={17} />
          </button>
          <button
            type="button"
            className="icon-btn"
            title="Photo status"
            onClick={() => setComposerMode('image')}
          >
            <Camera size={18} />
          </button>
        </div>
      </div>

      {/* Quick list of my active updates for instant delete/view count */}
      {myStatuses.length > 0 && (
        <div className="status-mine-summary">
          {myStatuses.slice().reverse().map(st => (
            <div key={st.id} className="status-mine-chip" onClick={() => {
              const idx = myStatuses.findIndex(x => x.id === st.id)
              setViewerState({
                groups: [{
                  authorUid: fbUser.uid,
                  authorName: profile?.display_name || fbUser.displayName || 'My status',
                  authorAvatar: profile?.avatar_url || fbUser.photoURL || '',
                  statuses: myStatuses,
                }],
                initialGroupIndex: 0,
                initialStatusIndex: Math.max(0, idx),
              })
            }}>
              <div
                className="status-mine-thumb"
                style={{
                  background: st.type === 'text' ? st.bgColor : '#000',
                }}
              >
                {st.type === 'image' ? (
                  <img src={st.imageData} alt="" />
                ) : (
                  <span>{st.text.slice(0, 12)}</span>
                )}
              </div>
              <div className="status-mine-meta">
                <div className="truncate" style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-primary)' }}>
                  {st.type === 'image' ? (st.text || 'Photo') : st.text}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--text-muted)' }}>
                  <Eye size={11} />
                  <span>{st.viewerCount || 0}</span>
                  <span>·</span>
                  <span>{formatStatusTime(st.createdAt)}</span>
                </div>
              </div>
              <button
                type="button"
                className="icon-btn"
                style={{ width: 26, height: 26, color: 'var(--danger)' }}
                title="Delete status"
                onClick={e => {
                  e.stopPropagation()
                  setDeleteTarget(st)
                }}
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
          {totalViewsMine > 0 && (
            <div style={{ fontSize: 11, color: 'var(--text-muted)', padding: '0 2px' }}>
              Tap a status to view who saw it
            </div>
          )}
        </div>
      )}

      {loading && myStatuses.length === 0 && otherGroups.length === 0 && (
        <div style={{ display: 'flex', justifyContent: 'center', padding: 32 }}>
          <div className="spinner" />
        </div>
      )}

      {/* Recent Updates */}
      {recentGroups.length > 0 && (
        <>
          <div className="status-section-label">Recent updates</div>
          {recentGroups.map((group, idx) => (
            <div key={group.authorUid} className="status-row" onClick={() => openGroupViewer(recentGroups, idx)}>
              <StatusRing
                src={group.authorAvatar}
                name={group.authorName}
                count={group.statuses.length}
                allViewed={false}
              />
              <div className="status-row-info">
                <div className="status-row-name truncate">{group.authorName}</div>
                <div className="status-row-sub">{formatStatusTime(group.latestAtMs)}</div>
              </div>
            </div>
          ))}
        </>
      )}

      {/* Viewed Updates */}
      {viewedGroups.length > 0 && (
        <>
          <div className="status-section-label">Viewed updates</div>
          {viewedGroups.map((group, idx) => (
            <div key={group.authorUid} className="status-row" onClick={() => openGroupViewer(viewedGroups, idx)}>
              <StatusRing
                src={group.authorAvatar}
                name={group.authorName}
                count={group.statuses.length}
                allViewed
              />
              <div className="status-row-info">
                <div className="status-row-name truncate">{group.authorName}</div>
                <div className="status-row-sub">{formatStatusTime(group.latestAtMs)}</div>
              </div>
            </div>
          ))}
        </>
      )}

      {/* Empty state when nobody else has posted */}
      {!loading && otherGroups.length === 0 && (
        <div className="empty-state" style={{ padding: '28px 18px' }}>
          <div className="empty-state-icon"><CircleDashed size={28} /></div>
          <div className="empty-state-title">No recent updates</div>
          <div className="empty-state-sub">
            Share a photo or text status above. Updates disappear automatically after 24 hours.
          </div>
        </div>
      )}

      {/* Floating WhatsApp-style Status FABs */}
      <div className="status-fab-stack">
        <button
          type="button"
          className="status-fab-secondary"
          onClick={() => setComposerMode('text')}
          title="Write text status"
        >
          <Pencil size={18} />
        </button>
        <button
          type="button"
          className="status-fab-primary"
          onClick={() => setComposerMode('image')}
          title="Share photo status"
        >
          <Camera size={22} />
        </button>
      </div>

      {composerMode && (
        <StatusComposerModal
          initialMode={composerMode}
          profile={profile}
          wavechatUserId={wavechatUserId}
          onClose={() => setComposerMode(null)}
          onPosted={() => setViewedVersion(v => v + 1)}
        />
      )}

      {viewerState && (
        <StatusViewerModal
          groups={viewerState.groups}
          initialGroupIndex={viewerState.initialGroupIndex}
          initialStatusIndex={viewerState.initialStatusIndex}
          currentUid={fbUser.uid}
          viewerProfile={profile}
          onClose={() => setViewerState(null)}
          onStatusViewed={() => setViewedVersion(v => v + 1)}
          onStatusDeleted={() => setViewedVersion(v => v + 1)}
        />
      )}

      {deleteTarget && (
        <ConfirmDialog
          title="Delete status?"
          message="This status update will be removed immediately for everyone."
          confirmLabel="Delete"
          danger
          loading={deleting}
          onConfirm={confirmDeleteMine}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  )
}
