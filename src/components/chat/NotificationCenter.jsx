import { useEffect, useState, useRef } from 'react'
import { Bell, X } from 'lucide-react'
import Avatar from '../ui/Avatar'
import {
  IN_APP_NOTIFICATION_EVENT,
  getNotificationPermission,
  requestNotificationPermission,
  isNotifPromptDismissed,
  dismissNotifPrompt,
} from '../../lib/notifications'

export default function NotificationCenter({ onOpenConversation }) {
  const [toasts, setToasts] = useState([])
  const [showPermPrompt, setShowPermPrompt] = useState(false)
  const [requesting, setRequesting] = useState(false)
  const timersRef = useRef(new Map())

  useEffect(() => {
    const perm = getNotificationPermission()
    if (perm === 'default' && !isNotifPromptDismissed()) {
      const t = setTimeout(() => setShowPermPrompt(true), 2200)
      return () => clearTimeout(t)
    }
  }, [])

  useEffect(() => {
    const scheduleDismiss = (id, ms = 5200) => {
      const existing = timersRef.current.get(id)
      if (existing) clearTimeout(existing)
      const timer = setTimeout(() => {
        timersRef.current.delete(id)
        setToasts(prev => prev.filter(t => t.id !== id))
      }, ms)
      timersRef.current.set(id, timer)
    }

    const onNotif = (e) => {
      const item = e.detail
      if (!item?.id) return
      setToasts(prev => {
        // Keep max 3 stacked banners; replace same conversation toast if present
        const filtered = prev.filter(t => (
          t.id !== item.id &&
          !(item.conversationId && t.conversationId === item.conversationId)
        ))
        return [item, ...filtered].slice(0, 3)
      })
      scheduleDismiss(item.id, 5200)
    }

    window.addEventListener(IN_APP_NOTIFICATION_EVENT, onNotif)
    return () => {
      window.removeEventListener(IN_APP_NOTIFICATION_EVENT, onNotif)
      timersRef.current.forEach(t => clearTimeout(t))
      timersRef.current.clear()
    }
  }, [])

  function dismissToast(id) {
    const timer = timersRef.current.get(id)
    if (timer) {
      clearTimeout(timer)
      timersRef.current.delete(id)
    }
    setToasts(prev => prev.filter(t => t.id !== id))
  }

  async function handleEnablePermission() {
    setRequesting(true)
    await requestNotificationPermission()
    setRequesting(false)
    setShowPermPrompt(false)
    dismissNotifPrompt()
  }

  function handleDismissPrompt() {
    setShowPermPrompt(false)
    dismissNotifPrompt()
  }

  return (
    <>
      {/* Floating in-app incoming message notifications */}
      {toasts.length > 0 && (
        <div className="wc-notif-stack" role="status" aria-live="polite">
          {toasts.map(item => (
            <div
              key={item.id}
              className="wc-notif-toast"
              onClick={() => {
                if (item.conversationId) onOpenConversation?.(item.conversationId)
                dismissToast(item.id)
              }}
            >
              <Avatar src={item.avatar} name={item.senderName || item.title} size={10} />
              <div className="wc-notif-content">
                <div className="wc-notif-title">{item.title}</div>
                <div className="wc-notif-body">{item.body}</div>
              </div>
              <button
                type="button"
                className="wc-notif-close"
                aria-label="Dismiss notification"
                onClick={(e) => {
                  e.stopPropagation()
                  dismissToast(item.id)
                }}
              >
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Subtle one-time opt-in prompt for browser/OS alerts */}
      {showPermPrompt && toasts.length === 0 && (
        <div className="wc-perm-banner">
          <div className="wc-perm-icon"><Bell size={16} /></div>
          <div className="wc-perm-text">
            <strong>Turn on notifications</strong>
            <span>Get alerts for new messages &amp; incoming calls</span>
          </div>
          <button
            type="button"
            className="wc-perm-allow"
            onClick={handleEnablePermission}
            disabled={requesting}
          >
            {requesting ? '...' : 'Enable'}
          </button>
          <button
            type="button"
            className="wc-perm-dismiss"
            onClick={handleDismissPrompt}
            aria-label="Not now"
          >
            <X size={14} />
          </button>
        </div>
      )}
    </>
  )
}
