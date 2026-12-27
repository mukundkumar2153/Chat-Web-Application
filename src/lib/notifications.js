// Centralized WaveChat notification engine for incoming messages & calls.
// Uses Web Notifications API + gentle Web Audio chime + mobile vibration + in-app toast events.

const NOTIF_ENABLED_PREFIX = 'wavechat_notif_enabled_'
const NOTIF_SOUND_PREFIX = 'wavechat_notif_sound_'
const NOTIF_PROMPT_DISMISSED_KEY = 'wavechat_notif_prompt_dismissed'

export const IN_APP_NOTIFICATION_EVENT = 'wavechat:in-app-notification'
export const OPEN_CONVERSATION_EVENT = 'wavechat:open-conversation'

const recentlyNotifiedIds = new Set()
let activeCallNotification = null
let sharedAudioCtx = null
let baseTitle = typeof document !== 'undefined' ? (document.title || 'WaveChat') : 'WaveChat'
let currentUnreadCount = 0
let currentIncomingCallLabel = ''

function rememberNotified(id) {
  if (!id) return true
  if (recentlyNotifiedIds.has(id)) return false
  recentlyNotifiedIds.add(id)
  if (recentlyNotifiedIds.size > 120) {
    const first = recentlyNotifiedIds.values().next().value
    if (first) recentlyNotifiedIds.delete(first)
  }
  return true
}

export function getNotificationPermission() {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported'
  }
  return Notification.permission
}

export async function requestNotificationPermission() {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported'
  }
  try {
    if (Notification.permission === 'granted') return 'granted'
    if (Notification.permission === 'denied') return 'denied'
    const result = await Notification.requestPermission()
    return result
  } catch {
    return Notification.permission || 'default'
  }
}

export function isNotifPromptDismissed() {
  try {
    return localStorage.getItem(NOTIF_PROMPT_DISMISSED_KEY) === 'true'
  } catch {
    return false
  }
}

export function dismissNotifPrompt() {
  try {
    localStorage.setItem(NOTIF_PROMPT_DISMISSED_KEY, 'true')
  } catch {}
}

export function isNotificationsEnabled(userId, profileFallback = true) {
  if (!userId) return Boolean(profileFallback)
  try {
    const raw = localStorage.getItem(`${NOTIF_ENABLED_PREFIX}${userId}`)
    if (raw === 'true') return true
    if (raw === 'false') return false
  } catch {}
  return profileFallback !== false
}

export function setNotificationsEnabled(userId, enabled) {
  if (!userId) return
  try {
    localStorage.setItem(`${NOTIF_ENABLED_PREFIX}${userId}`, enabled ? 'true' : 'false')
  } catch {}
}

export function isSoundEnabled(userId) {
  if (!userId) return true
  try {
    const raw = localStorage.getItem(`${NOTIF_SOUND_PREFIX}${userId}`)
    if (raw === 'false') return false
  } catch {}
  return true
}

export function setSoundEnabled(userId, enabled) {
  if (!userId) return
  try {
    localStorage.setItem(`${NOTIF_SOUND_PREFIX}${userId}`, enabled ? 'true' : 'false')
  } catch {}
}

export function playMessageSound() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext
    if (!AudioCtx) return
    if (!sharedAudioCtx) sharedAudioCtx = new AudioCtx()
    if (sharedAudioCtx.state === 'suspended') {
      sharedAudioCtx.resume().catch(() => {})
    }
    const ctx = sharedAudioCtx
    const now = ctx.currentTime

    // Soft WhatsApp-style two-tone pop chime
    const playTone = (freq, startOffset, duration, gainPeak) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(freq, now + startOffset)
      gain.gain.setValueAtTime(0.0001, now + startOffset)
      gain.gain.exponentialRampToValueAtTime(gainPeak, now + startOffset + 0.015)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(now + startOffset)
      osc.stop(now + startOffset + duration + 0.02)
    }

    playTone(587.33, 0, 0.14, 0.12)     // D5
    playTone(880.0, 0.09, 0.2, 0.14)    // A5
  } catch {}
}

export function vibratePattern(pattern) {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern)
    }
  } catch {}
}

export function emitInAppNotification(notif) {
  if (!notif) return
  try {
    window.dispatchEvent(new CustomEvent(IN_APP_NOTIFICATION_EVENT, { detail: notif }))
  } catch {}
}

export function requestOpenConversation(conversationId) {
  if (!conversationId) return
  try {
    window.dispatchEvent(new CustomEvent(OPEN_CONVERSATION_EVENT, { detail: { conversationId } }))
  } catch {}
}

export function setTabUnreadCount(count) {
  currentUnreadCount = Math.max(0, Number(count) || 0)
  applyTabTitle()
}

export function setTabIncomingCall(callerName) {
  currentIncomingCallLabel = callerName ? String(callerName).trim() : ''
  applyTabTitle()
}

function applyTabTitle() {
  if (typeof document === 'undefined') return
  if (currentIncomingCallLabel) {
    document.title = `📞 Incoming call · ${currentIncomingCallLabel}`
    return
  }
  if (currentUnreadCount > 0) {
    const label = currentUnreadCount > 99 ? '99+' : String(currentUnreadCount)
    document.title = `(${label}) ${baseTitle}`
    return
  }
  document.title = baseTitle
}

export function formatMessageNotificationBody(msg) {
  if (!msg) return 'New message'
  if (msg.message_type === 'image') return '📷 Sent a photo'
  if (msg.message_type === 'video') return '🎥 Sent a video'
  if (msg.message_type === 'voice' || msg.message_type === 'audio') return '🎙️ Sent a voice message'
  if (msg.message_type === 'document') return msg.plainContent ? `📄 ${msg.plainContent}` : '📄 Sent a document'
  const text = String(msg.plainContent || '').trim()
  if (!text) return 'New message'
  return text.length > 120 ? `${text.slice(0, 117)}...` : text
}

export function notifyIncomingMessage({
  userId,
  profileNotifsEnabled = true,
  messageId,
  conversationId,
  senderName,
  senderAvatar,
  groupName,
  body,
  isViewingThisChat = false,
}) {
  if (!isNotificationsEnabled(userId, profileNotifsEnabled)) return
  if (messageId && !rememberNotified(`msg_${messageId}`)) return

  const tabHidden = typeof document !== 'undefined' && (document.visibilityState !== 'visible' || !document.hasFocus())

  // If the user is actively reading this exact conversation in focus, skip alert
  if (isViewingThisChat && !tabHidden) return

  const title = groupName ? `${senderName} · ${groupName}` : (senderName || 'New message')
  const safeBody = body || 'New message'

  // Sound + gentle vibrate
  if (isSoundEnabled(userId)) {
    playMessageSound()
  }
  vibratePattern([110, 50, 110])

  // Always show in-app toast banner when not actively inside that chat
  if (!isViewingThisChat) {
    emitInAppNotification({
      id: messageId || `notif_${Date.now()}`,
      type: 'message',
      title,
      body: safeBody,
      avatar: senderAvatar || null,
      senderName: senderName || 'WaveChat',
      conversationId,
      createdAt: Date.now(),
    })
  }

  // Real browser/OS Notification when tab is hidden/unfocused (or granted)
  if (getNotificationPermission() === 'granted' && (tabHidden || !isViewingThisChat)) {
    try {
      const n = new Notification(title, {
        body: safeBody,
        icon: senderAvatar || '/assets/icon.png',
        tag: conversationId ? `wavechat_conv_${conversationId}` : undefined,
        renotify: true,
        silent: false,
      })
      n.onclick = () => {
        try { window.focus() } catch {}
        if (conversationId) requestOpenConversation(conversationId)
        n.close()
      }
      setTimeout(() => { try { n.close() } catch {} }, 6500)
    } catch {
      // Some mobile WebViews only support ServiceWorkerRegistration.showNotification
      try {
        navigator.serviceWorker?.getRegistration?.().then(reg => {
          reg?.showNotification?.(title, {
            body: safeBody,
            icon: senderAvatar || undefined,
            tag: conversationId ? `wavechat_conv_${conversationId}` : undefined,
            data: { conversationId },
          })
        }).catch(() => {})
      } catch {}
    }
  }
}

export function notifyIncomingCall({
  userId,
  profileNotifsEnabled = true,
  callerName,
  callerAvatar,
  callType = 'audio',
  conversationId,
}) {
  const displayCaller = callerName || 'Unknown caller'
  const callLabel = callType === 'video' ? 'Incoming video call' : 'Incoming voice call'

  closeCallNotification()

  // Update tab title and vibrate immediately so caller is never missed
  setTabIncomingCall(displayCaller)
  vibratePattern([350, 180, 350, 180, 350])

  if (!isNotificationsEnabled(userId, profileNotifsEnabled)) return

  if (getNotificationPermission() === 'granted') {
    try {
      const n = new Notification(displayCaller, {
        body: callType === 'video' ? '📹 Incoming video call on WaveChat' : '📞 Incoming voice call on WaveChat',
        icon: callerAvatar || undefined,
        tag: 'wavechat_incoming_call',
        renotify: true,
        requireInteraction: true,
      })
      n.onclick = () => {
        try { window.focus() } catch {}
        if (conversationId) requestOpenConversation(conversationId)
        n.close()
      }
      activeCallNotification = n
    } catch {
      try {
        navigator.serviceWorker?.getRegistration?.().then(reg => {
          reg?.showNotification?.(displayCaller, {
            body: callLabel,
            icon: callerAvatar || undefined,
            tag: 'wavechat_incoming_call',
            requireInteraction: true,
            data: { conversationId },
          })
        }).catch(() => {})
      } catch {}
    }
  }
}

export function closeCallNotification() {
  setTabIncomingCall('')
  if (activeCallNotification) {
    try { activeCallNotification.close() } catch {}
    activeCallNotification = null
  }
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(0)
    }
  } catch {}
}

export function sendTestNotification(userName = 'WaveChat') {
  playMessageSound()
  vibratePattern([100, 40, 100])
  emitInAppNotification({
    id: `test_${Date.now()}`,
    type: 'message',
    title: 'WaveChat Notifications',
    body: `Notifications are working for ${userName}!`,
    avatar: null,
    senderName: 'WaveChat',
    conversationId: null,
    createdAt: Date.now(),
  })
  if (getNotificationPermission() === 'granted') {
    try {
      const n = new Notification('WaveChat Notifications', {
        body: `Notifications are active for ${userName}. You will be alerted for messages & calls!`,
        tag: 'wavechat_test',
      })
      setTimeout(() => { try { n.close() } catch {} }, 5000)
      return true
    } catch {
      return false
    }
  }
  return false
}
