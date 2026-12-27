const DB_NAME = 'wavechat_recordings_db'
const DB_VERSION = 1
const STORE_NAME = 'recordings'

export const RECORDINGS_CHANGED_EVENT = 'wavechat:recordings-changed'

const PREF_VOICE_PREFIX = 'wavechat_allow_voice_rec_'
const PREF_VIDEO_PREFIX = 'wavechat_allow_video_rec_'

function emitChanged(userId) {
  try {
    window.dispatchEvent(new CustomEvent(RECORDINGS_CHANGED_EVENT, { detail: { userId } }))
  } catch {}
}

export function getLocalRecordingPref(userId, type, profileFallback = false) {
  if (!userId) return Boolean(profileFallback)
  const key = type === 'video' ? `${PREF_VIDEO_PREFIX}${userId}` : `${PREF_VOICE_PREFIX}${userId}`
  try {
    const raw = localStorage.getItem(key)
    if (raw === 'true') return true
    if (raw === 'false') return false
  } catch {}
  return Boolean(profileFallback)
}

export function setLocalRecordingPref(userId, type, enabled) {
  if (!userId) return
  const key = type === 'video' ? `${PREF_VIDEO_PREFIX}${userId}` : `${PREF_VOICE_PREFIX}${userId}`
  try {
    localStorage.setItem(key, enabled ? 'true' : 'false')
    window.dispatchEvent(new CustomEvent('wavechat:recording-pref-changed', { detail: { userId, type, enabled: Boolean(enabled) } }))
  } catch {}
}

function openDB() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('On-device storage is not supported in this browser.'))
      return
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' })
        store.createIndex('userId', 'userId', { unique: false })
        store.createIndex('createdAt', 'createdAt', { unique: false })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error || new Error('Could not open recordings storage.'))
  })
}

export async function saveRecording({
  id,
  userId,
  peerId = null,
  peerName = 'Unknown',
  peerAvatar = null,
  conversationId = null,
  callType = 'audio',
  mimeType = 'audio/webm',
  durationSeconds = 0,
  blob,
  createdAt = new Date().toISOString(),
}) {
  if (!userId || !blob || blob.size === 0) {
    throw new Error('Recording is empty.')
  }
  const db = await openDB()
  const record = {
    id: id || `rec_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    userId,
    peerId,
    peerName: String(peerName || 'Unknown').slice(0, 80),
    peerAvatar: peerAvatar || null,
    conversationId,
    callType: callType === 'video' ? 'video' : 'audio',
    mimeType: mimeType || blob.type || (callType === 'video' ? 'video/webm' : 'audio/webm'),
    sizeBytes: blob.size,
    durationSeconds: Math.max(0, Math.round(durationSeconds || 0)),
    createdAt,
    blob,
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite')
    tx.objectStore(STORE_NAME).put(record)
    tx.oncomplete = () => {
      db.close()
      emitChanged(userId)
      const { blob: _omit, ...meta } = record
      resolve(meta)
    }
    tx.onerror = () => {
      db.close()
      reject(tx.error || new Error('Failed to save recording on device.'))
    }
  })
}

export async function listRecordings(userId) {
  if (!userId) return []
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly')
    const idx = tx.objectStore(STORE_NAME).index('userId')
    const req = idx.getAll(IDBKeyRange.only(userId))
    req.onsuccess = () => {
      db.close()
      const items = (req.result || []).map(({ blob: _omit, ...meta }) => meta)
      items.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      resolve(items)
    }
    req.onerror = () => {
      db.close()
      reject(req.error || new Error('Could not load recordings.'))
    }
  })
}

export async function getRecording(id) {
  if (!id) return null
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly')
    const req = tx.objectStore(STORE_NAME).get(id)
    req.onsuccess = () => {
      db.close()
      resolve(req.result || null)
    }
    req.onerror = () => {
      db.close()
      reject(req.error || new Error('Could not read recording.'))
    }
  })
}

export async function deleteRecording(id, userId) {
  if (!id) return
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite')
    tx.objectStore(STORE_NAME).delete(id)
    tx.oncomplete = () => {
      db.close()
      emitChanged(userId)
      resolve()
    }
    tx.onerror = () => {
      db.close()
      reject(tx.error || new Error('Could not delete recording.'))
    }
  })
}

export async function clearAllRecordings(userId) {
  if (!userId) return
  const existing = await listRecordings(userId)
  if (existing.length === 0) return
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite')
    const store = tx.objectStore(STORE_NAME)
    existing.forEach(item => store.delete(item.id))
    tx.oncomplete = () => {
      db.close()
      emitChanged(userId)
      resolve()
    }
    tx.onerror = () => {
      db.close()
      reject(tx.error || new Error('Could not clear recordings.'))
    }
  })
}

export function getExtensionForMime(mimeType, callType) {
  const m = (mimeType || '').toLowerCase()
  if (m.includes('mp4')) return 'mp4'
  if (m.includes('ogg')) return 'ogg'
  if (m.includes('mpeg')) return 'mp3'
  return callType === 'video' ? 'webm' : 'webm'
}

export function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 KB'
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function formatRecordingDuration(sec) {
  const total = Math.max(0, Math.round(sec || 0))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  return `${m}:${String(s).padStart(2, '0')}`
}
