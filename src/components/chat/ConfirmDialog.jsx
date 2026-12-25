import { X } from 'lucide-react'

export default function ConfirmDialog({ title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', danger = false, loading = false, onConfirm, onCancel }) {
  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && !loading && onCancel?.()}>
      <div className="modal" style={{ maxWidth: 380 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
          <div className="modal-title" style={{ margin: 0 }}>{title}</div>
          <button className="icon-btn" onClick={onCancel} disabled={loading}><X size={18} /></button>
        </div>
        <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5, marginBottom: 20 }}>
          {message}
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button
            type="button"
            className="secondary-btn"
            onClick={onCancel}
            disabled={loading}
            style={{ flex: 1 }}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={loading}
            style={{
              flex: 1, padding: '10px 16px', borderRadius: 10, border: 'none',
              background: danger ? 'var(--danger)' : 'var(--accent)',
              color: 'white', fontWeight: 600, fontSize: 13, cursor: 'pointer',
              opacity: loading ? 0.7 : 1,
            }}
          >
            {loading ? 'Please wait...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
