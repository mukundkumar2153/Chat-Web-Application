// Lightweight IndexedDB cache for decrypted messages restored from Google Drive backup.
// Used as fallback if a message cannot be decrypted with current local keys.

const DB_NAME = 'wavechat_backup_db'
const STORE_NAME = 'restored_messages'
const DB_VERSION = 1

function openDB() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'))
      return
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' })
        store.createIndex('conversation_id', 'conversation_id', { unique: false })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export async function saveRestoredMessages(messages) {
  if (!Array.isArray(messages) || messages.length === 0) return 0
  try {
    const db = await openDB()
    const tx = db.transaction(STORE_NAME, 'readwrite')
    const store = tx.objectStore(STORE_NAME)
    for (const msg of messages) {
      if (msg?.id) store.put(msg)
    }
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve
      tx.onerror = () => reject(tx.error)
    })
    db.close()
    return messages.length
  } catch {
    return 0
  }
}

export async function getRestoredMessagesMap(conversationId) {
  const map = new Map()
  if (!conversationId) return map
  try {
    const db = await openDB()
    const tx = db.transaction(STORE_NAME, 'readonly')
    const index = tx.objectStore(STORE_NAME).index('conversation_id')
    const rows = await new Promise((resolve, reject) => {
      const req = index.getAll(conversationId)
      req.onsuccess = () => resolve(req.result || [])
      req.onerror = () => reject(req.error)
    })
    db.close()
    for (const r of rows) {
      map.set(r.id, r)
    }
  } catch {
    // Ignore IndexedDB errors
  }
  return map
}
