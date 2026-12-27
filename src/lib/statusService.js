import {
  collection,
  doc,
  setDoc,
  deleteDoc,
  getDoc,
  getDocs,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  writeBatch,
  increment,
  serverTimestamp,
  Timestamp,
} from 'firebase/firestore'
import { db, firebaseAuth, OperationType, handleFirestoreError } from './firebase'

export const STATUS_BACKGROUNDS = [
  'linear-gradient(135deg, #005c4b 0%, #00a884 100%)',
  'linear-gradient(135deg, #5b21b6 0%, #ec4899 100%)',
  'linear-gradient(135deg, #1d4ed8 0%, #06b6d4 100%)',
  'linear-gradient(135deg, #be123c 0%, #f97316 100%)',
  'linear-gradient(135deg, #1e293b 0%, #334155 100%)',
  'linear-gradient(135deg, #065f46 0%, #84cc16 100%)',
  'linear-gradient(135deg, #7c2d12 0%, #f59e0b 100%)',
  'linear-gradient(135deg, #312e81 0%, #7c3aed 100%)',
]

export const STATUS_FONTS = [
  { id: 'sans', label: 'Clean', family: "'Inter', system-ui, sans-serif", weight: 600 },
  { id: 'bold', label: 'Bold', family: "'Space Grotesk', 'Inter', sans-serif", weight: 800 },
  { id: 'serif', label: 'Serif', family: "Georgia, 'Times New Roman', serif", weight: 600 },
  { id: 'mono', label: 'Mono', family: "ui-monospace, 'SFMono-Regular', monospace", weight: 600 },
]

export function getStatusFontSpec(fontId) {
  return STATUS_FONTS.find(f => f.id === fontId) || STATUS_FONTS[0]
}

const MAX_IMAGE_DATA_LENGTH = 280000
const MAX_IMAGE_SIDE = 720
const VIEWED_STORAGE_PREFIX = 'wavechat_viewed_statuses_'

function sanitizeName(name) {
  const cleaned = String(name || '').trim()
  if (!cleaned) return 'WaveChat User'
  return cleaned.slice(0, 80)
}

function sanitizeAvatar(url) {
  if (typeof url !== 'string') return ''
  const trimmed = url.trim()
  if (!trimmed || trimmed.length > 500) return ''
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return trimmed
  }
  return ''
}

function getViewedStorageKey(uid) {
  return `${VIEWED_STORAGE_PREFIX}${uid}`
}

export function getViewedStatusIds(uid) {
  if (!uid) return new Set()
  try {
    const raw = JSON.parse(localStorage.getItem(getViewedStorageKey(uid)) || '[]')
    if (!Array.isArray(raw)) return new Set()
    const cutoff = Date.now() - 26 * 60 * 60 * 1000
    const fresh = raw.filter(item => item && typeof item.id === 'string' && item.at >= cutoff)
    return new Set(fresh.map(item => item.id))
  } catch {
    return new Set()
  }
}

export function markStatusViewedLocally(uid, statusId) {
  if (!uid || !statusId) return
  try {
    const raw = JSON.parse(localStorage.getItem(getViewedStorageKey(uid)) || '[]')
    const cutoff = Date.now() - 26 * 60 * 60 * 1000
    const fresh = Array.isArray(raw)
      ? raw.filter(item => item && typeof item.id === 'string' && item.at >= cutoff && item.id !== statusId)
      : []
    fresh.push({ id: statusId, at: Date.now() })
    localStorage.setItem(getViewedStorageKey(uid), JSON.stringify(fresh.slice(-200)))
  } catch {
    // Ignore storage quota issues
  }
}

export function toMillis(value) {
  if (!value) return 0
  if (typeof value === 'number') return value
  if (typeof value.toMillis === 'function') return value.toMillis()
  if (typeof value.seconds === 'number') return value.seconds * 1000
  const parsed = Date.parse(String(value))
  return Number.isNaN(parsed) ? 0 : parsed
}

export function formatStatusTime(timestamp) {
  const ms = toMillis(timestamp)
  if (!ms) return 'Just now'
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000))
  if (diffSec < 60) return 'Just now'
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`
  const date = new Date(ms)
  const now = new Date()
  const hhmm = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  if (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  ) {
    return `Today, ${hhmm}`
  }
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  if (
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate()
  ) {
    return `Yesterday, ${hhmm}`
  }
  return date.toLocaleDateString([], { day: '2-digit', month: 'short' }) + `, ${hhmm}`
}

export async function compressStatusImage(file) {
  if (!file || !file.type?.startsWith('image/')) {
    throw new Error('Please select a valid image file (JPG, PNG, WebP).')
  }
  if (file.size > 20 * 1024 * 1024) {
    throw new Error('Image is too large (max 20 MB).')
  }

  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('Could not read the selected image.'))
    reader.readAsDataURL(file)
  })

  const img = await new Promise((resolve, reject) => {
    const el = new Image()
    el.onload = () => resolve(el)
    el.onerror = () => reject(new Error('Could not decode this image format.'))
    el.src = dataUrl
  })

  let maxSide = MAX_IMAGE_SIDE
  const qualities = [0.78, 0.64, 0.5, 0.38, 0.28]

  for (let pass = 0; pass < 3; pass++) {
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth || 1, img.naturalHeight || 1))
    const width = Math.max(1, Math.round((img.naturalWidth || 1) * scale))
    const height = Math.max(1, Math.round((img.naturalHeight || 1) * scale))

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas is unavailable in this browser.')
    ctx.fillStyle = '#0b141a'
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(img, 0, 0, width, height)

    for (const q of qualities) {
      const output = canvas.toDataURL('image/jpeg', q)
      if (output.length <= MAX_IMAGE_DATA_LENGTH) {
        return output
      }
    }
    maxSide = Math.round(maxSide * 0.78)
  }

  throw new Error('Could not compress this image small enough for a status.')
}

export function subscribeActiveStatuses(currentUid, onData, onError) {
  if (!currentUid) {
    onData({ myStatuses: [], otherGroups: [], all: [] })
    return () => {}
  }

  // Offset 60s ahead to avoid clock-skew rejections against Firestore request.time rule
  const minExpiry = Timestamp.fromMillis(Date.now() + 60_000)
  const statusesQuery = query(
    collection(db, 'statuses'),
    where('expiresAt', '>', minExpiry),
    orderBy('expiresAt', 'desc'),
    limit(60),
  )

  return onSnapshot(
    statusesQuery,
    (snapshot) => {
      const now = Date.now()
      const all = snapshot.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .filter(item => toMillis(item.expiresAt) > now)

      const myStatuses = all
        .filter(item => item.authorUid === currentUid)
        .sort((a, b) => toMillis(a.createdAt) - toMillis(b.createdAt))

      const groupMap = new Map()
      for (const item of all) {
        if (item.authorUid === currentUid) continue
        const existing = groupMap.get(item.authorUid)
        const itemMs = toMillis(item.createdAt) || toMillis(item.expiresAt) - 24 * 60 * 60 * 1000
        if (!existing) {
          groupMap.set(item.authorUid, {
            authorUid: item.authorUid,
            authorName: item.authorName || 'WaveChat User',
            authorAvatar: item.authorAvatar || '',
            wavechatUserId: item.wavechatUserId || '',
            statuses: [item],
            latestAtMs: itemMs,
          })
        } else {
          existing.statuses.push(item)
          if (itemMs >= existing.latestAtMs) {
            existing.latestAtMs = itemMs
            existing.authorName = item.authorName || existing.authorName
            existing.authorAvatar = item.authorAvatar || existing.authorAvatar
          }
        }
      }

      const otherGroups = Array.from(groupMap.values())
        .map(group => ({
          ...group,
          statuses: group.statuses.sort((a, b) => toMillis(a.createdAt) - toMillis(b.createdAt)),
        }))
        .sort((a, b) => b.latestAtMs - a.latestAtMs)

      onData({ myStatuses, otherGroups, all })
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'statuses')
      } catch (wrapped) {
        onError?.(wrapped)
      }
    },
  )
}

export async function createStatus({
  type,
  text = '',
  bgColor = STATUS_BACKGROUNDS[0],
  fontStyle = 'sans',
  imageData = '',
  authorName,
  authorAvatar,
  wavechatUserId = '',
}) {
  const user = firebaseAuth.currentUser
  if (!user) throw new Error('Please sign in with Google to post a status.')

  const cleanType = type === 'image' ? 'image' : 'text'
  const cleanText = String(text || '').trim().slice(0, 400)
  const cleanImage = cleanType === 'image' ? String(imageData || '') : ''

  if (cleanType === 'text' && !cleanText) {
    throw new Error('Write something before posting your status.')
  }
  if (cleanType === 'image' && cleanImage.length < 20) {
    throw new Error('Please choose a photo to post.')
  }
  if (cleanImage.length > 350000) {
    throw new Error('Photo is too large to upload as a status.')
  }

  const validFonts = ['sans', 'serif', 'mono', 'bold']
  const statusId = `st_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  const payload = {
    authorUid: user.uid,
    authorName: sanitizeName(authorName || user.displayName || user.email?.split('@')[0]),
    authorAvatar: sanitizeAvatar(authorAvatar || user.photoURL),
    wavechatUserId: String(wavechatUserId || '').slice(0, 128),
    type: cleanType,
    text: cleanText,
    bgColor: String(bgColor || STATUS_BACKGROUNDS[0]).slice(0, 120),
    fontStyle: validFonts.includes(fontStyle) ? fontStyle : 'sans',
    imageData: cleanImage,
    createdAt: serverTimestamp(),
    expiresAt: Timestamp.fromMillis(Date.now() + 24 * 60 * 60 * 1000),
    viewerCount: 0,
    likeCount: 0,
  }

  try {
    await setDoc(doc(db, 'statuses', statusId), payload)
    return statusId
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `statuses/${statusId}`)
  }
}

export async function deleteStatus(statusId) {
  const user = firebaseAuth.currentUser
  if (!user) throw new Error('Please sign in with Google first.')
  try {
    await deleteDoc(doc(db, 'statuses', statusId))
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `statuses/${statusId}`)
  }
}

export async function recordStatusView(status, viewerProfile) {
  const user = firebaseAuth.currentUser
  if (!user || !status?.id) return false

  markStatusViewedLocally(user.uid, status.id)
  if (status.authorUid === user.uid) return false

  const viewRef = doc(db, 'statuses', status.id, 'views', user.uid)
  const statusRef = doc(db, 'statuses', status.id)

  try {
    const snap = await getDoc(viewRef)
    if (snap.exists()) return false

    const batch = writeBatch(db)
    batch.set(viewRef, {
      viewerUid: user.uid,
      viewerName: sanitizeName(viewerProfile?.display_name || user.displayName || user.email?.split('@')[0]),
      viewerAvatar: sanitizeAvatar(viewerProfile?.avatar_url || user.photoURL),
      viewedAt: serverTimestamp(),
    })
    batch.update(statusRef, {
      viewerCount: increment(1),
    })
    await batch.commit()
    return true
  } catch (error) {
    console.warn('Could not record status view:', error?.message || error)
    return false
  }
}

export async function fetchStatusViewers(statusId) {
  const user = firebaseAuth.currentUser
  if (!user || !statusId) return []
  try {
    const q = query(
      collection(db, 'statuses', statusId, 'views'),
      orderBy('viewedAt', 'desc'),
      limit(50),
    )
    const snap = await getDocs(q)
    return snap.docs.map(d => ({ id: d.id, ...d.data() }))
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `statuses/${statusId}/views`)
    return []
  }
}

export async function checkIfLiked(statusId) {
  const user = firebaseAuth.currentUser
  if (!user || !statusId) return false
  try {
    const snap = await getDoc(doc(db, 'statuses', statusId, 'likes', user.uid))
    return snap.exists()
  } catch {
    return false
  }
}

export async function toggleStatusLike(statusId, currentlyLiked, likerName) {
  const user = firebaseAuth.currentUser
  if (!user || !statusId) throw new Error('Please sign in with Google first.')

  const likeRef = doc(db, 'statuses', statusId, 'likes', user.uid)
  const statusRef = doc(db, 'statuses', statusId)
  const batch = writeBatch(db)

  try {
    if (currentlyLiked) {
      batch.delete(likeRef)
      batch.update(statusRef, { likeCount: increment(-1) })
    } else {
      batch.set(likeRef, {
        likerUid: user.uid,
        likerName: sanitizeName(likerName || user.displayName || user.email?.split('@')[0]),
        likedAt: serverTimestamp(),
      })
      batch.update(statusRef, { likeCount: increment(1) })
    }
    await batch.commit()
    return !currentlyLiked
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `statuses/${statusId}/likes/${user.uid}`)
  }
}
