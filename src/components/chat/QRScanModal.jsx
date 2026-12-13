import { useState, useEffect, useRef } from 'react'
import { Camera, X, CheckCircle2, AlertCircle, Image as ImageIcon, ClipboardPaste } from 'lucide-react'
import { Html5Qrcode } from 'html5-qrcode'
import { scanAndConnectDevice } from '../../lib/qrLinking'

export default function QRScanModal({ onClose, onSuccess, needsSession = false, initialQrData = null }) {
  const [status, setStatus] = useState(initialQrData ? 'connecting' : 'scanning') // 'scanning' | 'connecting' | 'success' | 'error'
  const [errorMessage, setErrorMessage] = useState('')
  const [scanAttempt, setScanAttempt] = useState(0)
  const [manualCode, setManualCode] = useState('')
  const [showManualInput, setShowManualInput] = useState(false)
  const isScanningRef = useRef(false)
  const cleanupPairRef = useRef(null)
  const fileInputRef = useRef(null)
  const scannerRef = useRef(null)

  useEffect(() => {
    if (!initialQrData) return
    let cancelled = false
    const timer = setTimeout(() => {
      if (cancelled) return
      startPairing(initialQrData)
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

  function startPairing(decodedText) {
    if (isScanningRef.current) return
    isScanningRef.current = true
    setStatus('connecting')
    setErrorMessage('')

    cleanupPairRef.current = scanAndConnectDevice({
      qrDataString: decodedText,
      deviceName: window.navigator.userAgent.includes('Mobile') ? 'Mobile Browser' : 'Desktop Browser',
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

  useEffect(() => {
    if (status !== 'scanning') return

    let cancelled = false
    let html5Qrcode = null
    let started = false
    isScanningRef.current = false

    async function initScanner() {
      // Wait a tick so React StrictMode's immediate unmount cancels cleanly before camera opens
      await new Promise(r => setTimeout(r, 80))
      if (cancelled) return

      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        setStatus('error')
        setErrorMessage(
          'Live camera requires HTTPS (or localhost). Use "Scan QR Image" or "Paste Pairing Code" below instead.'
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
        startPairing(decodedText)
      }

      try {
        await html5Qrcode.start({ facingMode: 'environment' }, config, onDecoded, () => {})
        started = true
      } catch (envErr) {
        if (cancelled) return
        // Fallback: enumerate available cameras and pick the last/first one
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
              ? `Camera unavailable (${msg}). You can use "Scan QR Image" or "Paste Pairing Code" below.`
              : 'Camera access denied or unreadable. Please allow camera permissions or use "Scan QR Image" below.'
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
  }, [scanAttempt, status, needsSession])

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
      // Stop live scanner if active before scanning a file
      if (scannerRef.current?.isScanning) {
        await scannerRef.current.stop().catch(() => {})
      }
      const fileScanner = new Html5Qrcode('qr-file-reader-hidden')
      const decodedText = await fileScanner.scanFile(file, false)
      fileScanner.clear()
      startPairing(decodedText)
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
    startPairing(manualCode.trim())
  }

  function handleRetry() {
    cleanupPairRef.current?.()
    isScanningRef.current = false
    setErrorMessage('')
    setStatus('scanning')
    setScanAttempt(a => a + 1)
  }

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose?.()}>
      <div className="modal" style={{ maxWidth: 440, textAlign: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ background: 'var(--accent-dim)', padding: 8, borderRadius: 10, color: 'var(--accent)' }}>
              <Camera size={22} />
            </div>
            <div style={{ textAlign: 'left' }}>
              <div className="modal-title" style={{ margin: 0 }}>Scan QR Code</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Point camera at Primary Device QR</div>
            </div>
          </div>
          <button className="icon-btn" onClick={onClose}><X size={18} /></button>
        </div>

        {/* Hidden container for Html5Qrcode.scanFile */}
        <div id="qr-file-reader-hidden" style={{ display: 'none' }} />
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          style={{ display: 'none' }}
          onChange={handleFileScan}
        />

        {status === 'success' ? (
          <div style={{ padding: '30px 10px' }}>
            <CheckCircle2 size={56} color="#22c55e" style={{ marginBottom: 12 }} />
            <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 6 }}>
              Device Linked Successfully!
            </div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
              Private key received & encrypted. Opening WaveChat...
            </div>
          </div>
        ) : status === 'connecting' ? (
          <div style={{ padding: '40px 10px' }}>
            <div className="spinner" style={{ width: 36, height: 36, margin: '0 auto 16px' }} />
            <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-primary)' }}>
              Waiting for approval...
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 6 }}>
              Approve the pairing prompt on your primary device
            </div>
          </div>
        ) : status === 'error' ? (
          <div style={{ padding: '16px 10px' }}>
            <AlertCircle size={44} color="var(--danger)" style={{ marginBottom: 10 }} />
            <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--danger)', marginBottom: 8 }}>
              Scanning Failed
            </div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 16, lineHeight: 1.5 }}>
              {errorMessage}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <button className="primary-btn" onClick={handleRetry}>
                Try Camera Again
              </button>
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
            </div>
          </div>
        ) : (
          <div>
            <div
              id="qr-reader-element"
              style={{
                width: '100%',
                minHeight: 240,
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

        {showManualInput && (status === 'scanning' || status === 'error') && (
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
