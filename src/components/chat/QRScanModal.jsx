import { useState, useEffect, useRef } from 'react'
import { Camera, KeyRound, Mail, X, CheckCircle2, AlertCircle, Image as ImageIcon, ClipboardPaste, QrCode, ArrowRight } from 'lucide-react'
import { Html5Qrcode } from 'html5-qrcode'
import {
  scanAndConnectDevice,
  connectDeviceWithCode,
  formatLinkCodeInput,
  normalizeLinkCode,
  detectBrowserDeviceName,
} from '../../lib/qrLinking'

export default function QRScanModal({
  onClose,
  onSuccess,
  needsSession = false,
  initialQrData = null,
  initialMode = 'code',
  initialEmail = '',
}) {
  const [mode, setMode] = useState(initialQrData ? 'qr' : (initialMode === 'qr' ? 'qr' : 'code'))
  const [status, setStatus] = useState(initialQrData ? 'connecting' : 'idle') // 'idle' | 'scanning' | 'connecting' | 'success' | 'error'
  const [errorMessage, setErrorMessage] = useState('')
  const [scanAttempt, setScanAttempt] = useState(0)
  const [manualCode, setManualCode] = useState('')
  const [showManualInput, setShowManualInput] = useState(false)
  const [emailInput, setEmailInput] = useState(initialEmail || '')
  const [linkCodeInput, setLinkCodeInput] = useState('')
  const isScanningRef = useRef(false)
  const cleanupPairRef = useRef(null)
  const fileInputRef = useRef(null)
  const scannerRef = useRef(null)

  useEffect(() => {
    if (!initialQrData) return
    let cancelled = false
    const timer = setTimeout(() => {
      if (cancelled) return
      startQrPairing(initialQrData)
    }, 60)
    return () => {
      cancelled = true
      clearTimeout(timer)
      cleanupPairRef.current?.()
      cleanupPairRef.current = null
      isScanningRef.current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQrData])

  function handleModeSwitch(nextMode) {
    cleanupPairRef.current?.()
    cleanupPairRef.current = null
    isScanningRef.current = false
    setErrorMessage('')
    setMode(nextMode)
    setStatus(nextMode === 'qr' ? 'scanning' : 'idle')
  }

  useEffect(() => {
    if (mode === 'qr' && status === 'idle' && !initialQrData) {
      setStatus('scanning')
    }
  }, [mode, status, initialQrData])

  function startQrPairing(decodedText) {
    if (isScanningRef.current) return
    isScanningRef.current = true
    setStatus('connecting')
    setErrorMessage('')

    cleanupPairRef.current = scanAndConnectDevice({
      qrDataString: decodedText,
      deviceName: detectBrowserDeviceName(),
      needsSession,
      onSuccess: ({ userId }) => {
        setStatus('success')
        setTimeout(() => {
          onSuccess?.(userId)
          onClose?.()
        }, 1400)
      },
      onError: (err) => {
        isScanningRef.current = false
        setStatus('error')
        setErrorMessage(err.message || 'Failed to connect device')
      },
    })
  }

  function handleCodeSubmit(e) {
    e.preventDefault()
    if (isScanningRef.current) return
    const norm = normalizeLinkCode(linkCodeInput)
    if (norm.length !== 8) {
      setErrorMessage('Enter the full 8-character code shown on your old browser.')
      return
    }
    if (needsSession && !emailInput.trim()) {
      setErrorMessage('Enter your WaveChat Email ID to verify your account.')
      return
    }

    isScanningRef.current = true
    setStatus('connecting')
    setErrorMessage('')

    cleanupPairRef.current = connectDeviceWithCode({
      code: norm,
      email: emailInput.trim(),
      deviceName: detectBrowserDeviceName(),
      needsSession,
      onSuccess: ({ userId }) => {
        setStatus('success')
        setTimeout(() => {
          onSuccess?.(userId)
          onClose?.()
        }, 1400)
      },
      onError: (err) => {
        isScanningRef.current = false
        setStatus('error')
        setErrorMessage(err.message || 'Failed to link browser')
      },
    })
  }

  useEffect(() => {
    if (mode !== 'qr' || status !== 'scanning') return

    let cancelled = false
    let html5Qrcode = null
    let started = false
    isScanningRef.current = false

    async function initScanner() {
      await new Promise(r => setTimeout(r, 80))
      if (cancelled) return

      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        setStatus('error')
        setErrorMessage(
          'Live camera requires HTTPS (or localhost). Use "Browser Code", "Scan QR Image", or "Paste Pairing Code" instead.'
        )
        return
      }

      const readerEl = document.getElementById('qr-reader-element')
      if (!readerEl) return

      html5Qrcode = new Html5Qrcode('qr-reader-element')
      scannerRef.current = html5Qrcode
      const config = { fps: 10, qrbox: { width: 220, height: 220 } }

      const onDecoded = (decodedText) => {
        if (cancelled || isScanningRef.current) return
        if (started && html5Qrcode.isScanning) {
          html5Qrcode.stop().catch(() => {})
          started = false
        }
        startQrPairing(decodedText)
      }

      try {
        await html5Qrcode.start({ facingMode: 'environment' }, config, onDecoded, () => {})
        started = true
      } catch (envErr) {
        if (cancelled) return
        try {
          const cameras = await Html5Qrcode.getCameras()
          if (cancelled) return
          if (!cameras || cameras.length === 0) throw envErr
          const backCam = cameras.find(c => /back|rear|environment/i.test(c.label)) || cameras[cameras.length - 1]
          await html5Qrcode.start(backCam.id, config, onDecoded, () => {})
          started = true
        } catch (camErr) {
          if (cancelled) return
          const msg = camErr?.message || String(camErr || '')
          setStatus('error')
          setErrorMessage(
            msg
              ? `Camera unavailable (${msg}). You can use "Browser Code", "Scan QR Image", or "Paste Pairing Code".`
              : 'Camera access denied or unreadable. Allow camera permissions or use "Browser Code" instead.'
          )
        }
      }

      if (cancelled && started && html5Qrcode?.isScanning) {
        html5Qrcode.stop().catch(() => {})
      }
    }

    initScanner()

    return () => {
      cancelled = true
      if (html5Qrcode && (started || html5Qrcode.isScanning)) {
        html5Qrcode.stop().then(() => html5Qrcode.clear()).catch(() => {})
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanAttempt, status, mode, needsSession])

  useEffect(() => {
    return () => {
      cleanupPairRef.current?.()
      cleanupPairRef.current = null
      isScanningRef.current = false
    }
  }, [])

  async function handleFileScan(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    try {
      if (scannerRef.current?.isScanning) {
        await scannerRef.current.stop().catch(() => {})
      }
      const fileScanner = new Html5Qrcode('qr-file-reader-hidden')
      const decodedText = await fileScanner.scanFile(file, false)
      fileScanner.clear()
      startQrPairing(decodedText)
    } catch (err) {
      setStatus('error')
      setErrorMessage(
        `Could not detect a valid QR code in that image (${err?.message || 'try a clearer screenshot/photo'}).`
      )
    }
  }

  function handleManualSubmit(e) {
    e.preventDefault()
    if (!manualCode.trim()) return
    startQrPairing(manualCode.trim())
  }

  function handleRetry() {
    cleanupPairRef.current?.()
    isScanningRef.current = false
    setErrorMessage('')
    if (mode === 'qr') {
      setStatus('scanning')
      setScanAttempt(a => a + 1)
    } else {
      setStatus('idle')
    }
  }

  const showTabs = status !== 'success' && status !== 'connecting'

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose?.()}>
      <div className="modal" style={{ maxWidth: 440, textAlign: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ background: 'var(--accent-dim)', padding: 8, borderRadius: 10, color: 'var(--accent)' }}>
              {mode === 'code' ? <KeyRound size={20} /> : <Camera size={20} />}
            </div>
            <div style={{ textAlign: 'left' }}>
              <div className="modal-title" style={{ margin: 0 }}>
                {mode === 'code' ? 'Switch Browser / Link' : 'Scan QR Code'}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                {mode === 'code' ? 'Connect using Email ID & 8-char code' : 'Point camera at primary device QR'}
              </div>
            </div>
          </div>
          <button className="icon-btn" onClick={onClose}><X size={18} /></button>
        </div>

        {/* Mode Switcher */}
        {showTabs && (
          <div style={{
            display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6,
            padding: 4, borderRadius: 10, background: 'var(--bg-elevated)',
            border: '1px solid var(--border)',
          }}>
            <button
              type="button"
              onClick={() => handleModeSwitch('code')}
              style={{
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                padding: '8px 10px', borderRadius: 8, border: 'none', cursor: 'pointer',
                fontSize: 12, fontWeight: 600,
                background: mode === 'code' ? 'var(--accent)' : 'transparent',
                color: mode === 'code' ? '#fff' : 'var(--text-secondary)',
              }}
            >
              <KeyRound size={14} /> 8-Char Code
            </button>
            <button
              type="button"
              onClick={() => handleModeSwitch('qr')}
              style={{
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                padding: '8px 10px', borderRadius: 8, border: 'none', cursor: 'pointer',
                fontSize: 12, fontWeight: 600,
                background: mode === 'qr' ? 'var(--accent)' : 'transparent',
                color: mode === 'qr' ? '#fff' : 'var(--text-secondary)',
              }}
            >
              <QrCode size={14} /> Scan QR
            </button>
          </div>
        )}

        <div id="qr-file-reader-hidden" style={{ display: 'none' }} />
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          style={{ display: 'none' }}
          onChange={handleFileScan}
        />

        {status === 'success' ? (
          <div style={{ padding: '26px 10px' }}>
            <CheckCircle2 size={56} color="#22c55e" style={{ marginBottom: 12 }} />
            <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 6 }}>
              Browser Linked Successfully!
            </div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
              Your encrypted chats are ready on this browser. Opening WaveChat...
            </div>
          </div>
        ) : status === 'connecting' ? (
          <div style={{ padding: '36px 10px' }}>
            <div className="spinner" style={{ width: 36, height: 36, margin: '0 auto 16px' }} />
            <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-primary)' }}>
              Waiting for approval...
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 6 }}>
              Tap <strong>Approve</strong> on your old browser ({detectBrowserDeviceName()})
            </div>
          </div>
        ) : status === 'error' ? (
          <div style={{ padding: '14px 10px' }}>
            <AlertCircle size={44} color="var(--danger)" style={{ marginBottom: 10 }} />
            <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--danger)', marginBottom: 8 }}>
              Linking Failed
            </div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 16, lineHeight: 1.5 }}>
              {errorMessage}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <button className="primary-btn" onClick={handleRetry}>
                Try Again
              </button>
              {mode === 'qr' && (
                <>
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => fileInputRef.current?.click()}
                    style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
                  >
                    <ImageIcon size={15} /> Scan QR from Photo / Screenshot
                  </button>
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => setShowManualInput(p => !p)}
                    style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
                  >
                    <ClipboardPaste size={15} /> Paste Pairing Code
                  </button>
                </>
              )}
            </div>
          </div>
        ) : mode === 'code' ? (
          <form onSubmit={handleCodeSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14, textAlign: 'left' }}>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              On your old browser, open <strong>⋮ → Linked Devices → Browser Code</strong> and enter it here:
            </div>

            <div>
              <label className="form-label">WaveChat Email ID {needsSession ? '' : '(optional)'}</label>
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                <Mail size={15} style={{ position: 'absolute', left: 12, color: 'var(--text-muted)', pointerEvents: 'none' }} />
                <input
                  type="email"
                  className="form-input"
                  placeholder="you@example.com"
                  value={emailInput}
                  onChange={e => { setEmailInput(e.target.value); setErrorMessage('') }}
                  required={needsSession}
                  style={{ paddingLeft: 36 }}
                />
              </div>
            </div>

            <div>
              <label className="form-label">8-Character Linking Code</label>
              <input
                type="text"
                className="form-input"
                placeholder="ABCD-EFGH"
                value={linkCodeInput}
                onChange={e => { setLinkCodeInput(formatLinkCodeInput(e.target.value)); setErrorMessage('') }}
                maxLength={9}
                autoFocus
                style={{
                  textAlign: 'center',
                  fontFamily: "ui-monospace, 'SFMono-Regular', monospace",
                  fontSize: 22,
                  fontWeight: 700,
                  letterSpacing: '0.16em',
                  textTransform: 'uppercase',
                }}
              />
            </div>

            {errorMessage && (
              <div className="error-msg" style={{ marginTop: 0 }}>
                <AlertCircle size={14} /> {errorMessage}
              </div>
            )}

            <button
              type="submit"
              className="btn-primary"
              disabled={normalizeLinkCode(linkCodeInput).length !== 8 || (needsSession && !emailInput.trim())}
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 4 }}
            >
              Link This Browser <ArrowRight size={16} />
            </button>
          </form>
        ) : (
          <div>
            <div
              id="qr-reader-element"
              style={{
                width: '100%',
                minHeight: 230,
                borderRadius: 12,
                overflow: 'hidden',
                background: '#000',
                border: '1px solid var(--border)',
                marginBottom: 14,
              }}
            />
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 12 }}>
              Position the QR code from your primary device inside the camera box above.
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => fileInputRef.current?.click()}
                style={{ flex: 1, fontSize: 12, padding: '8px 10px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
              >
                <ImageIcon size={14} /> Upload QR Image
              </button>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => setShowManualInput(p => !p)}
                style={{ flex: 1, fontSize: 12, padding: '8px 10px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
              >
                <ClipboardPaste size={14} /> Paste Code
              </button>
            </div>
          </div>
        )}

        {showManualInput && mode === 'qr' && (status === 'scanning' || status === 'error') && (
          <form onSubmit={handleManualSubmit} style={{ marginTop: 12, display: 'flex', gap: 8 }}>
            <input
              type="text"
              className="form-input"
              placeholder="Paste pairing code copied from primary device"
              value={manualCode}
              onChange={e => setManualCode(e.target.value)}
              style={{ flex: 1, fontSize: 12, padding: '8px 10px' }}
            />
            <button type="submit" className="primary-btn" style={{ width: 'auto', padding: '8px 14px', fontSize: 12 }}>
              Link
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
