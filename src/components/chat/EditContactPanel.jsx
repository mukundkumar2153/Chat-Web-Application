import { useState, useEffect } from 'react'
import { ArrowLeft, Trash2, Phone, Check, RotateCcw, Lock } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import {
  getContactOverride,
  saveContactOverride,
  deleteContactOverride,
} from '../../lib/contactOverrides'

export default function EditContactPanel({ otherUser, onClose, onDeleted, onSaved }) {
  const { user } = useAuth()
  const myUserId = user?.id || null

  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [phoneNumber, setPhoneNumber] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [hasOverride, setHasOverride] = useState(false)
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const originalName = otherUser?._original_display_name || otherUser?.display_name || ''
  const originalPhone = otherUser?._original_phone_number ?? otherUser?.phone_number ?? ''

  useEffect(() => {
    if (!otherUser?.id) return
    loadContactData()
  }, [myUserId, otherUser?.id])

  async function loadContactData() {
    setLoading(true)
    setSaveError('')

    const localOv = myUserId ? getContactOverride(myUserId, otherUser.id) : null
    if (localOv) {
      setHasOverride(true)
      const fallbackParts = originalName.trim().split(/\s+/)
      setFirstName(localOv.firstName ?? fallbackParts[0] ?? '')
      setLastName(localOv.lastName ?? fallbackParts.slice(1).join(' ') ?? '')
      setPhoneNumber(localOv.phoneNumber ?? originalPhone)
      setLoading(false)
      return
    }

    // Check Supabase nickname table as secondary default
    try {
      if (myUserId) {
        const { data } = await supabase
          .from('contact_nicknames')
          .select('first_name, last_name')
          .eq('owner_id', myUserId)
          .eq('contact_id', otherUser.id)
          .maybeSingle()
        if (data && (data.first_name || data.last_name)) {
          setFirstName(data.first_name || '')
          setLastName(data.last_name || '')
          setPhoneNumber(originalPhone)
          setHasOverride(true)
          setLoading(false)
          return
        }
      }
    } catch {
      // Optional table — ignore safely
    }

    const parts = originalName.trim().split(/\s+/)
    setFirstName(parts[0] || '')
    setLastName(parts.slice(1).join(' ') || '')
    setPhoneNumber(originalPhone)
    setHasOverride(false)
    setLoading(false)
  }

  async function handleSave(e) {
    e?.preventDefault?.()
    if (!otherUser?.id) return
    setSaving(true)
    setSaveError('')

    const fn = firstName.trim()
    const ln = lastName.trim()
    const ph = phoneNumber.trim()

    if (!myUserId) {
      setSaveError('Please sign in again to save contact details.')
      setSaving(false)
      return
    }

    try {
      // 1. Always save locally for this user immediately (supports both Name & Phone privately!)
      saveContactOverride(myUserId, otherUser.id, {
        firstName: fn,
        lastName: ln,
        phoneNumber: ph,
      })

      // 2. Best-effort sync of name to Supabase contact_nicknames for cross-device convenience
      try {
        if (fn || ln) {
          await supabase
            .from('contact_nicknames')
            .upsert(
              {
                owner_id: myUserId,
                contact_id: otherUser.id,
                first_name: fn,
                last_name: ln,
                updated_at: new Date().toISOString(),
              },
              { onConflict: 'owner_id,contact_id' }
            )
        } else {
          await supabase
            .from('contact_nicknames')
            .delete()
            .eq('owner_id', myUserId)
            .eq('contact_id', otherUser.id)
        }
      } catch {
        // Local override already succeeded — never block user
      }

      onSaved?.({
        firstName: fn,
        lastName: ln,
        displayName: `${fn} ${ln}`.trim(),
        phoneNumber: ph,
      })
      onClose?.()
    } catch (err) {
      setSaveError(err?.message || 'Could not save contact.')
    } finally {
      setSaving(false)
    }
  }

  async function handleReset() {
    if (!myUserId || !otherUser?.id) return
    setSaving(true)
    deleteContactOverride(myUserId, otherUser.id)
    try {
      await supabase
        .from('contact_nicknames')
        .delete()
        .eq('owner_id', myUserId)
        .eq('contact_id', otherUser.id)
    } catch {}
    setSaving(false)
    setHasOverride(false)
    onSaved?.(null)
    onClose?.()
  }

  async function handleDeleteContact() {
    if (!myUserId || !otherUser?.id) return
    setDeleting(true)
    deleteContactOverride(myUserId, otherUser.id)
    try {
      await supabase
        .from('contact_nicknames')
        .delete()
        .eq('owner_id', myUserId)
        .eq('contact_id', otherUser.id)
    } catch {}
    setDeleting(false)
    setShowDeleteConfirm(false)
    onSaved?.(null)
    onDeleted?.()
  }

  const avatarUrl = otherUser?.avatar_url
  const initials = ((firstName || originalName || '?')[0] || '?').toUpperCase()

  return (
    <div className="edit-contact-panel">
      {/* ── Header ── */}
      <div className="ecp-header">
        <button type="button" className="icon-btn" onClick={onClose} title="Back" aria-label="Back">
          <ArrowLeft size={20} />
        </button>
        <span className="ecp-title">Edit contact</span>
        <button
          type="button"
          className="icon-btn ecp-delete-btn"
          title="Remove saved contact"
          aria-label="Delete saved contact"
          onClick={() => setShowDeleteConfirm(true)}
        >
          <Trash2 size={19} />
        </button>
      </div>

      {/* ── Avatar ── */}
      <div className="ecp-avatar-section">
        {avatarUrl ? (
          <img src={avatarUrl} alt="avatar" className="ecp-avatar" />
        ) : (
          <div className="ecp-avatar ecp-avatar-fallback">{initials}</div>
        )}
        <div className="ecp-private-note">
          <Lock size={12} />
          <span>Saved only for you — does not change their account</span>
        </div>
      </div>

      {/* ── Editable Fields ── */}
      {loading ? (
        <div className="ecp-loading">Loading…</div>
      ) : (
        <form onSubmit={handleSave} style={{ padding: '0 16px 24px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          {saveError && (
            <div className="ecp-error">{saveError}</div>
          )}

          <div className="ecp-fields">
            <div className="ecp-field-group">
              <label className="ecp-label" htmlFor="ecp-first-name">First name</label>
              <input
                id="ecp-first-name"
                className="ecp-input"
                type="text"
                placeholder="First name"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                maxLength={60}
              />
            </div>
            <div className="ecp-field-group">
              <label className="ecp-label" htmlFor="ecp-last-name">Last name</label>
              <input
                id="ecp-last-name"
                className="ecp-input"
                type="text"
                placeholder="Last name (optional)"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                maxLength={60}
              />
            </div>
            <div className="ecp-field-group">
              <label className="ecp-label" htmlFor="ecp-phone">Phone number</label>
              <div className="ecp-phone-input-row">
                <Phone size={15} className="ecp-phone-icon-wrap" />
                <input
                  id="ecp-phone"
                  className="ecp-input"
                  type="tel"
                  inputMode="tel"
                  placeholder="+91 98765 43210"
                  value={phoneNumber}
                  onChange={(e) => setPhoneNumber(e.target.value)}
                  maxLength={24}
                />
              </div>
              <span className="ecp-phone-sub" style={{ marginTop: 6 }}>
                <Check size={12} className="ecp-check-icon" />
                Only visible to you for this contact
              </span>
            </div>
          </div>

          <button type="submit" disabled={saving} className="ecp-save-btn">
            {saving ? 'Saving...' : 'Save Contact'}
          </button>

          {hasOverride && (
            <button type="button" disabled={saving} className="ecp-reset-btn" onClick={handleReset}>
              <RotateCcw size={14} />
              Reset to original name &amp; number
            </button>
          )}
        </form>
      )}

      {/* ── Delete Confirm Modal ── */}
      {showDeleteConfirm && (
        <div className="ecp-modal-overlay" onClick={e => e.target === e.currentTarget && !deleting && setShowDeleteConfirm(false)}>
          <div className="ecp-modal">
            <h3 className="ecp-modal-title">Remove custom contact?</h3>
            <p className="ecp-modal-body">
              <strong>{firstName || originalName}</strong> ka custom naam aur phone number sirf tumhare account se hat jayega. Chat safe rahegi.
            </p>
            <div className="ecp-modal-actions">
              <button
                type="button"
                className="ecp-btn-cancel"
                onClick={() => setShowDeleteConfirm(false)}
                disabled={deleting}
              >
                Cancel
              </button>
              <button
                type="button"
                className="ecp-btn-delete"
                onClick={handleDeleteContact}
                disabled={deleting}
              >
                {deleting ? 'Removing…' : 'Remove'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Styles ── */}
      <style>{`
        .edit-contact-panel {
          display: flex;
          flex-direction: column;
          height: 100%;
          background: var(--bg-base, #0D0E1A);
          color: var(--text-primary, #e9edef);
          font-family: inherit;
          position: relative;
          overflow-y: auto;
        }
        .ecp-header {
          display: flex;
          align-items: center;
          padding: 10px 14px;
          background: var(--bg-surface, #202c33);
          border-bottom: 1px solid var(--border, #2a3942);
          gap: 10px;
          min-height: 58px;
          flex-shrink: 0;
        }
        .ecp-title {
          flex: 1;
          font-size: 16px;
          font-weight: 600;
          color: var(--text-primary, #e9edef);
        }
        .ecp-delete-btn {
          color: var(--danger, #ef4444) !important;
        }
        .ecp-delete-btn:hover {
          background: rgba(239, 68, 68, 0.12) !important;
        }
        .ecp-avatar-section {
          display: flex;
          flex-direction: column;
          align-items: center;
          padding: 24px 16px 16px;
          gap: 10px;
        }
        .ecp-avatar {
          width: 96px;
          height: 96px;
          border-radius: 50%;
          object-fit: cover;
        }
        .ecp-avatar-fallback {
          background: var(--accent, #00a884);
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 36px;
          font-weight: 600;
          color: #fff;
        }
        .ecp-private-note {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          font-size: 11.5px;
          color: var(--online, #00a884);
          background: rgba(0, 168, 132, 0.1);
          padding: 5px 10px;
          border-radius: 999px;
          text-align: center;
        }
        .ecp-error {
          padding: 8px 12px;
          border-radius: 8px;
          background: rgba(239, 68, 68, 0.14);
          color: var(--danger, #ef4444);
          font-size: 12.5px;
        }
        .ecp-loading {
          text-align: center;
          padding: 24px;
          color: var(--text-secondary, #8696a0);
          font-size: 14px;
        }
        .ecp-fields {
          display: flex;
          flex-direction: column;
          background: var(--bg-surface, #202c33);
          border: 1px solid var(--border, #2a3942);
          border-radius: 12px;
          overflow: hidden;
        }
        .ecp-field-group {
          display: flex;
          flex-direction: column;
          padding: 12px 16px;
          border-bottom: 1px solid var(--border, #2a3942);
        }
        .ecp-field-group:last-child {
          border-bottom: none;
        }
        .ecp-label {
          font-size: 11.5px;
          color: var(--accent, #00a884);
          margin-bottom: 5px;
          font-weight: 600;
          text-transform: uppercase;
          letter-spacing: 0.04em;
        }
        .ecp-phone-input-row {
          display: flex;
          align-items: center;
          gap: 8px;
        }
        .ecp-input {
          background: transparent;
          border: none;
          outline: none;
          color: var(--text-primary, #e9edef);
          font-size: 16px;
          padding: 2px 0;
          width: 100%;
          caret-color: var(--accent, #00a884);
        }
        .ecp-input::placeholder {
          color: var(--text-muted, #8696a0);
        }
        .ecp-phone-icon-wrap {
          color: var(--text-muted, #8696a0);
          flex-shrink: 0;
        }
        .ecp-phone-sub {
          font-size: 11.5px;
          color: var(--text-muted, #8696a0);
          display: flex;
          align-items: center;
          gap: 4px;
        }
        .ecp-check-icon {
          color: var(--online, #00a884);
        }
        .ecp-save-btn {
          width: 100%;
          min-height: 44px;
          padding: 12px;
          border-radius: 10px;
          border: none;
          background: var(--accent, #00a884);
          color: #fff;
          font-size: 15px;
          font-weight: 600;
          cursor: pointer;
          transition: opacity 0.2s, transform 0.1s;
        }
        .ecp-save-btn:active { transform: scale(0.98); }
        .ecp-save-btn:disabled { opacity: 0.65; cursor: not-allowed; }
        .ecp-reset-btn {
          width: 100%;
          min-height: 40px;
          padding: 9px 12px;
          border-radius: 10px;
          border: 1px solid var(--border, #2a3942);
          background: transparent;
          color: var(--text-secondary, #8696a0);
          font-size: 13px;
          font-weight: 500;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 6px;
          cursor: pointer;
        }
        .ecp-reset-btn:hover {
          background: var(--bg-elevated, #2a3942);
          color: var(--text-primary, #e9edef);
        }
        .ecp-modal-overlay {
          position: absolute;
          inset: 0;
          background: rgba(0,0,0,0.65);
          display: flex;
          align-items: center;
          justify-content: center;
          z-index: 25;
          padding: 16px;
        }
        .ecp-modal {
          background: var(--bg-surface, #202c33);
          border: 1px solid var(--border, #2a3942);
          border-radius: 14px;
          padding: 22px 20px 16px;
          width: 100%;
          max-width: 320px;
          box-shadow: 0 12px 36px rgba(0,0,0,0.45);
        }
        .ecp-modal-title {
          font-size: 17px;
          font-weight: 600;
          color: var(--text-primary, #e9edef);
          margin: 0 0 10px;
        }
        .ecp-modal-body {
          font-size: 13.5px;
          color: var(--text-secondary, #8696a0);
          margin: 0 0 20px;
          line-height: 1.5;
        }
        .ecp-modal-actions {
          display: flex;
          justify-content: flex-end;
          gap: 10px;
        }
        .ecp-btn-cancel {
          background: transparent;
          border: none;
          cursor: pointer;
          color: var(--accent, #00a884);
          font-size: 14px;
          font-weight: 600;
          padding: 8px 14px;
          border-radius: 8px;
        }
        .ecp-btn-cancel:hover { background: rgba(108,92,231,0.12); }
        .ecp-btn-delete {
          background: rgba(239,68,68,0.14);
          border: none;
          cursor: pointer;
          color: var(--danger, #ef4444);
          font-size: 14px;
          font-weight: 600;
          padding: 8px 14px;
          border-radius: 8px;
        }
        .ecp-btn-delete:hover { background: rgba(239,68,68,0.24); }
        .ecp-btn-delete:disabled,
        .ecp-btn-cancel:disabled { opacity: 0.5; cursor: not-allowed; }
      `}</style>
    </div>
  )
}