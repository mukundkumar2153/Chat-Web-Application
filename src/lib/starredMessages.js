const STORAGE_PREFIX = 'wavechat_starred_messages_'
export const STARRED_CHANGED_EVENT = 'wavechat:starred-changed'

function getStorageKey(userId) {
  return `${STORAGE_PREFIX}${userId}`
}

export function getStarredMap(userId) {
  if (!userId) return {}
  try {
    const raw = JSON.parse(localStorage.getItem(getStorageKey(userId)) || '{}')
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
    return raw
  } catch {
    return {}
  }
}

function saveStarredMap(userId, map) {
  if (!userId) return
  try {
    localStorage.setItem(getStorageKey(userId), JSON.stringify(map))
    window.dispatchEvent(new CustomEvent(STARRED_CHANGED_EVENT, { detail: { userId } }))
  } catch (err) {
    console.warn('Could not save starred messages locally:', err)
  }
}

export function getStarredIds(userId) {
  return Object.keys(getStarredMap(userId))
}

export function getStarredIdsForConversation(userId, conversationId) {
  if (!userId || !conversationId) return []
  const map = getStarredMap(userId)
  return Object.entries(map)
    .filter(([, meta]) => meta?.conversationId === conversationId)
    .map(([id]) => id)
}

export function isMessageStarred(userId, messageId, fallbackStarredBy) {
  if (!userId || !messageId) return false
  const map = getStarredMap(userId)
  if (Object.prototype.hasOwnProperty.call(map, messageId)) return true
  return Array.isArray(fallbackStarredBy) && fallbackStarredBy.includes(userId)
}

export function setMessageStarred(userId, messageId, conversationId, starred) {
  if (!userId || !messageId) return false
  const map = getStarredMap(userId)
  if (starred) {
    map[messageId] = {
      conversationId: conversationId || null,
      starredAt: new Date().toISOString(),
    }
  } else {
    delete map[messageId]
  }
  saveStarredMap(userId, map)
  return !!starred
}

export function mergeStarredBy(userId, msg) {
  const base = Array.isArray(msg?.starred_by) ? msg.starred_by : []
  if (!userId || !msg?.id) return base
  const map = getStarredMap(userId)
  const localStarred = Object.prototype.hasOwnProperty.call(map, msg.id)
  if (localStarred) {
    return base.includes(userId) ? base : [...base, userId]
  }
  return base.filter(id => id !== userId)
}
