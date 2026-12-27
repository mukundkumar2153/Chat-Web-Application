import { useState, useEffect, useRef } from 'react'
import { QrCode, KeyRound, Shield, CheckCircle2, X, RefreshCw, Smartphone, AlertCircle, Copy, Check, Mail } from 'lucide-react'
import QRCode from 'qrcode'
import {
  startPrimaryQRSession,
  startPrimaryCodeSession,
  QR_EXPIRY_SECONDS,
} from '../../lib/qrLinking'
import { useAuth } from '../../context/AuthContext'

export default function QRLinkModal({ user: userProp, profile: profileProp, initialMode = 'code', onClose }) {
  const { user: ctxUser, profile: ctxProfile } = useAuth()
  const user = userProp || ctxUser
  const profile = profileProp || ctxProfile

  const [mode, setMode] = useState(initialMode === 'qr' ? 'qr' : 'code') // 'code' | 'qr'
  const [timeLeft, setTimeLeft] = useState(QR_EXPIRY_SECONDS)
  const [status, setStatus] = useState('waiting') // 'waiting' | 'requesting' | 'linked' | 'error'
  const [qrData, setQrData] = useState('')
  const [linkCode, setLinkCode] = useState('')
  const [copied, setCopied] = useState(false)
  const [pendingRequest, setPendingRequest] = useState(null)
  const [linkedDeviceName, setLinkedDeviceName] = useState('')
  const [errorMsg, setErrorMsg] = useState('')
  const canvasRef = useRef(null)
  const sessionRef = useRef(null)

  function initSession(targetMode = mode) {
    if (sessionRef.current?.cleanup) sessionRef.current.cleanup()
    setPendingRequest(null)
    setErrorMsg('')
    setCopied(false)

    const callbacks = {
      user,
      profile,
      onDeviceRequest: ({ deviceName, deviceId, requestedEmail, emailMatched, approve, reject }) => {
        setStatus('requesting')
        setLinkedDeviceName(deviceName)
        setPendingRequest({ deviceName, deviceId, requestedEmail, emailMatched, approve, reject })
      },
      onDeviceLinked: ({ deviceName }) => {
        setPendingRequest(null)
        setStatus('linked')
        setLinkedDeviceName(deviceName)
        setTimeout(() => onClose?.(), 2400)
      },
      onError: (err) => {
        setStatus('error')
        setErrorMsg(err.message || 'Unable to start device linking session')
      },
    }

    if (targetMode === 'code') {
      const session = startPrimaryCodeSession(callbacks)
      sessionRef.current = session
      setLinkCode(session.linkCode)
      setQrData('')
    } else {
      const session = startPrimaryQRSession(callbacks)
      sessionRef.current = session
      setQrData(session.qrData)
      setLinkCode('')
    }

    setTimeLeft(QR_EXPIRY_SECONDS)
    setStatus('waiting')
  }

  useEffect(() => {
    if (status !== 'waiting' || mode !== 'qr' || !qrData || !canvasRef.current) return
    QRCode.toCanvas(
      canvasRef.current,
      qrData,
      {
        width: 220,
        margin: 2,
        color: { dark: '#000000', light: '#FFFFFF' },
      }
    ).catch(err => console.error('QR rendering error:', err))
  }, [status, mode, qrData])

  useEffect(() => {
    if (!user?.id || !profile) return
    initSession(mode)

    const timer = setInterval(() => {
      setTimeLeft(prev => (prev <= 1 ? 0 : prev - 1))
    }, 1000)

    return () => {
      clearInterval(timer)
      if (sessionRef.current?.cleanup) sessionRef.current.cleanup()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, profile?.public_key, mode])

  async function handleApprove() {
    if (!pendingRequest) return
    try {
      await pendingRequest.approve()
    } catch (err) {
      setStatus('error')
      setErrorMsg(err.message || 'Failed to transfer credentials')
    }
  }

  async function handleDecline() {
    if (!pendingRequest) return
    await pendingRequest.reject()
    setPendingRequest(null)
    initSession(mode)
  }

  function handleCopy(value) {
    if (!value) return
    navigator.clipboard.writeText(value).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    }).catch(() => {})
  }

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose?.()}>
      <div className="modal" style={{ maxWidth: 440, textAlign: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ background: 'var(--accent-dim)', padding: 8, borderRadius: 10, color: 'var(--accent)' }}>
              {mode === 'code' ? <KeyRound size={20} /> : <QrCode size={20} />}
            </div>
            <div style={{ textAlign: 'left' }}>
              <div className="modal-title" style={{ margin: 0 }}>Link a Device / Browser</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                {mode === 'code' ? 'Switch browser using 8-character code' : 'Scan QR code from another device'}
              </div>
            </div>
          </div>
          <button className="icon-btn" onClick={onClose}><X size={18} /></button>
        </div>

        {/* Mode Switcher */}
        {status === 'waiting' && (
          <div style={{
            display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6,
            padding: 4, borderRadius: 10, background: 'var(--bg-elevated)',
            border: '1px solid var(--border)',
          }}>
            <button
              type="button"
              onClick={() => setMode('code')}
              style={{
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                padding: '8px 10px', borderRadius: 8, border: 'none', cursor: 'pointer',
                fontSize: 12, fontWeight: 600,
                background: mode === 'code' ? 'var(--accent)' : 'transparent',
                color: mode === 'code' ? '#fff' : 'var(--text-secondary)',
              }}
            >
              <KeyRound size={14} /> Browser Code
            </button>
            <button
              type="button"
              onClick={() => setMode('qr')}
              style={{
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                padding: '8px 10px', borderRadius: 8, border: 'none', cursor: 'pointer',
                fontSize: 12, fontWeight: 600,
                background: mode === 'qr' ? 'var(--accent)' : 'transparent',
                color: mode === 'qr' ? '#fff' : 'var(--text-secondary)',
              }}
            >
              <QrCode size={14} /> QR Code
            </button>
          </div>
        )}

        {status === 'error' ? (
          <div style={{ padding: '20px 10px' }}>
            <AlertCircle size={48} color="var(--danger)" style={{ marginBottom: 12 }} />
            <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--danger)', marginBottom: 6 }}>
              Cannot Link Device
            </div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 16 }}>
              {errorMsg}
            </div>
            <button className="primary-btn" onClick={onClose}>Close</button>
          </div>
        ) : status === 'linked' ? (
          <div style={{ padding: '26px 10px' }}>
            <CheckCircle2 size={56} color="#22c55e" style={{ marginBottom: 12 }} />
            <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 6 }}>
              Browser Linked Successfully!
            </div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
              {linkedDeviceName || 'New Browser'} now has your encrypted WaveChat account ready.
            </div>
          </div>
        ) : status === 'requesting' && pendingRequest ? (
          <div style={{ padding: '18px 8px' }}>
            <div style={{
              width: 56, height: 56, borderRadius: '50%',
              background: 'var(--accent-dim)', color: 'var(--accent)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              margin: '0 auto 14px'
            }}>
              <Smartphone size={28} />
            </div>
            <div style={{ fontSize: 17, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 6 }}>
              Approve New Browser?
            </div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 12, lineHeight: 1.5 }}>
              <strong style={{ color: 'var(--text-primary)' }}>{pendingRequest.deviceName}</strong> wants to link with your WaveChat account and encryption key.
            </div>
            {pendingRequest.emailMatched && (
              <div style={{
                display: 'inline-flex', alignItems: 'center', gap: 6,
                padding: '5px 12px', borderRadius: 999, fontSize: 12, fontWeight: 600,
                background: 'rgba(34,197,94,0.14)', color: '#22c55e', marginBottom: 18,
              }}>
                <CheckCircle2 size={13} /> Email ID matched ({pendingRequest.requestedEmail})
              </div>
            )}
            <div style={{ display: 'flex', gap: 10 }}>
              <button className="secondary-btn" onClick={handleDecline} style={{ flex: 1 }}>
                Decline
              </button>
              <button className="primary-btn" onClick={handleApprove} style={{ flex: 1 }}>
                Approve
              </button>
            </div>
          </div>
        ) : mode === 'code' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{
              padding: '22px 16px',
              borderRadius: 16,
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border)',
              position: 'relative',
              overflow: 'hidden',
            }}>
              <div style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-muted)', marginBottom: 8 }}>
                One-time linking code
              </div>
              <div style={{
                fontFamily: "ui-monospace, 'SFMono-Regular', monospace",
                fontSize: 32,
                fontWeight: 800,
                letterSpacing: '0.14em',
                color: 'var(--text-primary)',
                userSelect: 'all',
              }}>
                {linkCode || '---- ----'}
              </div>
              <button
                type="button"
                onClick={() => handleCopy(linkCode)}
                disabled={timeLeft === 0}
                style={{
                  marginTop: 14,
                  display: 'inline-flex', alignItems: 'center', gap: 6,
                  padding: '7px 16px', borderRadius: 999, border: '1px solid var(--border)',
                  background: 'var(--bg-surface)', color: 'var(--text-primary)',
                  fontSize: 12, fontWeight: 600, cursor: 'pointer',
                }}
              >
                {copied ? <Check size={14} color="var(--online)" /> : <Copy size={14} />}
                {copied ? 'Code Copied!' : 'Copy Code'}
              </button>

              {timeLeft === 0 && (
                <div style={{
                  position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.88)',
                  display: 'flex', flexDirection: 'column', alignItems: 'center',
                  justifyContent: 'center', gap: 10, color: '#fff',
                }}>
                  <div style={{ fontSize: 13 }}>Linking code expired</div>
                  <button
                    className="primary-btn"
                    onClick={() => initSession('code')}
                    style={{ width: 'auto', padding: '7px 16px', fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}
                  >
                    <RefreshCw size={14} /> Generate New Code
                  </button>
                </div>
              )}
            </div>

            <div style={{
              textAlign: 'left', fontSize: 12, color: 'var(--text-secondary)',
              background: 'var(--bg-elevated)', borderRadius: 12, padding: '12px 14px', lineHeight: 1.6,
            }}>
              <div><strong style={{ color: 'var(--text-primary)' }}>1.</strong> Open WaveChat in your new browser.</div>
              <div><strong style={{ color: 'var(--text-primary)' }}>2.</strong> Click <strong>"Switch Browser / Link Another Device"</strong>.</div>
              <div><strong style={{ color: 'var(--text-primary)' }}>3.</strong> Enter your Email ID and the code above, then approve here.</div>
            </div>

            {user?.email && (
              <div style={{
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                fontSize: 12, color: 'var(--text-muted)',
              }}>
                <Mail size={13} /> Account: <strong style={{ color: 'var(--text-secondary)' }}>{user.email}</strong>
              </div>
            )}

            <div style={{
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8,
              background: 'var(--bg-secondary)', padding: '6px 14px', borderRadius: 20,
              fontSize: 12, color: 'var(--text-muted)', alignSelf: 'center',
            }}>
              <Shield size={14} color="var(--accent)" />
              <span>Expires in {timeLeft}s • End-to-End Encrypted</span>
            </div>
          </div>
        ) : (
          <>
            <div style={{
              background: 'white', padding: 14, borderRadius: 16, display: 'inline-block',
              boxShadow: 'var(--shadow-md)', margin: '4px auto 8px', position: 'relative'
            }}>
              <canvas ref={canvasRef} style={{ display: 'block', borderRadius: 8 }} />
              {timeLeft === 0 && (
                <div style={{
                  position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.85)',
                  borderRadius: 16, display: 'flex', flexDirection: 'column',
                  alignItems: 'center', justifyContent: 'center', gap: 10, color: 'white'
                }}>
                  <div style={{ fontSize: 13 }}>QR code expired</div>
                  <button
                    className="primary-btn"
                    onClick={() => initSession('qr')}
                    style={{ width: 'auto', padding: '6px 14px', fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}
                  >
                    <RefreshCw size={14} /> Reload QR
                  </button>
                </div>
              )}
            </div>

            <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
              Open WaveChat on your second device and scan this QR code or paste the pairing code.
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, flexWrap: 'wrap' }}>
              <div style={{
                display: 'inline-flex', alignItems: 'center', gap: 8,
                background: 'var(--bg-secondary)', padding: '6px 14px', borderRadius: 20,
                fontSize: 12, color: 'var(--text-muted)'
              }}>
                <Shield size={14} color="var(--accent)" />
                <span>Expires in {timeLeft}s • E2EE</span>
              </div>

              <button
                type="button"
                onClick={() => handleCopy(qrData)}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 6,
                  background: 'var(--bg-elevated)', border: '1px solid var(--border)',
                  padding: '6px 12px', borderRadius: 20, fontSize: 12,
                  color: 'var(--text-primary)', cursor: 'pointer',
                }}
              >
                {copied ? <Check size={13} color="var(--online)" /> : <Copy size={13} />}
                {copied ? 'Copied!' : 'Copy Pairing Code'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
