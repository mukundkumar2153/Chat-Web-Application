import { useState, useEffect, useRef } from 'react'
import { QrCode, Shield, CheckCircle2, X, RefreshCw, Smartphone, AlertCircle, Copy, Check } from 'lucide-react'
import QRCode from 'qrcode'
import { startPrimaryQRSession, QR_EXPIRY_SECONDS } from '../../lib/qrLinking'
import { useAuth } from '../../context/AuthContext'

export default function QRLinkModal({ user: userProp, profile: profileProp, onClose }) {
  const { user: ctxUser, profile: ctxProfile } = useAuth()
  const user = userProp || ctxUser
  const profile = profileProp || ctxProfile

  const [timeLeft, setTimeLeft] = useState(QR_EXPIRY_SECONDS)
  const [status, setStatus] = useState('waiting') // 'waiting' | 'requesting' | 'linked' | 'error'
  const [qrData, setQrData] = useState('')
  const [copied, setCopied] = useState(false)
  const [pendingRequest, setPendingRequest] = useState(null)
  const [linkedDeviceName, setLinkedDeviceName] = useState('')
  const [errorMsg, setErrorMsg] = useState('')
  const canvasRef = useRef(null)
  const sessionRef = useRef(null)

  function initSession() {
    if (sessionRef.current?.cleanup) sessionRef.current.cleanup()
    setPendingRequest(null)
    setErrorMsg('')

    const session = startPrimaryQRSession({
      user,
      profile,
      onDeviceRequest: ({ deviceName, deviceId, approve, reject }) => {
        setStatus('requesting')
        setLinkedDeviceName(deviceName)
        setPendingRequest({ deviceName, deviceId, approve, reject })
      },
      onDeviceLinked: ({ deviceName }) => {
        setPendingRequest(null)
        setStatus('linked')
        setLinkedDeviceName(deviceName)
        setTimeout(() => onClose?.(), 2500)
      },
      onError: (err) => {
        setStatus('error')
        setErrorMsg(err.message || 'Unable to start QR linking session')
      },
    })

    sessionRef.current = session
    setQrData(session.qrData)
    setTimeLeft(QR_EXPIRY_SECONDS)
    setStatus('waiting')
  }

  // Draw QR whenever canvas is mounted and qrData updates
  useEffect(() => {
    if (status !== 'waiting' || !qrData || !canvasRef.current) return
    QRCode.toCanvas(
      canvasRef.current,
      qrData,
      {
        width: 230,
        margin: 2,
        color: { dark: '#000000', light: '#FFFFFF' },
      }
    ).catch(err => console.error('QR rendering error:', err))
  }, [status, qrData])

  useEffect(() => {
    if (!user?.id || !profile) return
    initSession()

    const timer = setInterval(() => {
      setTimeLeft(prev => (prev <= 1 ? 0 : prev - 1))
    }, 1000)

    return () => {
      clearInterval(timer)
      if (sessionRef.current?.cleanup) sessionRef.current.cleanup()
    }
  }, [user?.id, profile?.public_key])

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
    initSession()
  }

  function handleCopyCode() {
    if (!qrData) return
    navigator.clipboard.writeText(qrData).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    }).catch(() => {})
  }

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose?.()}>
      <div className="modal" style={{ maxWidth: 440, textAlign: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ background: 'var(--accent-dim)', padding: 8, borderRadius: 10, color: 'var(--accent)' }}>
              <QrCode size={22} />
            </div>
            <div style={{ textAlign: 'left' }}>
              <div className="modal-title" style={{ margin: 0 }}>Link a Device</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Scan QR code from new device</div>
            </div>
          </div>
          <button className="icon-btn" onClick={onClose}><X size={18} /></button>
        </div>

        {status === 'error' ? (
          <div style={{ padding: '24px 10px' }}>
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
          <div style={{ padding: '30px 10px' }}>
            <CheckCircle2 size={56} color="#22c55e" style={{ marginBottom: 12 }} />
            <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 6 }}>
              Device Linked Successfully!
            </div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
              {linkedDeviceName || 'New Device'} is now connected to your WaveChat account.
            </div>
          </div>
        ) : status === 'requesting' && pendingRequest ? (
          <div style={{ padding: '20px 10px' }}>
            <div style={{
              width: 56, height: 56, borderRadius: '50%',
              background: 'var(--accent-dim)', color: 'var(--accent)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              margin: '0 auto 14px'
            }}>
              <Smartphone size={28} />
            </div>
            <div style={{ fontSize: 17, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 6 }}>
              Approve Device Link?
            </div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 20, lineHeight: 1.5 }}>
              <strong style={{ color: 'var(--text-primary)' }}>{pendingRequest.deviceName || 'A new device'}</strong> is requesting access to your WaveChat encryption key and account.
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <button className="secondary-btn" onClick={handleDecline} style={{ flex: 1 }}>
                Decline
              </button>
              <button className="primary-btn" onClick={handleApprove} style={{ flex: 1 }}>
                Approve
              </button>
            </div>
          </div>
        ) : (
          <>
            <div style={{
              background: 'white', padding: 16, borderRadius: 16, display: 'inline-block',
              boxShadow: 'var(--shadow-md)', marginBottom: 16, position: 'relative'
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
                    onClick={initSession}
                    style={{ padding: '6px 14px', fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}
                  >
                    <RefreshCw size={14} /> Reload QR
                  </button>
                </div>
              )}
            </div>

            <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 12 }}>
              Open WaveChat on your second phone or computer and select <strong style={{ color: 'var(--text-primary)' }}>"Link Device via QR Code"</strong>.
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
                onClick={handleCopyCode}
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
