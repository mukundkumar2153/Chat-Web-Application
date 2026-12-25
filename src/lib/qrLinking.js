import { supabase } from './supabase'
import {
  getPrivateKey, storePrivateKey, isValidSecretKey, derivePublicKeyFromSecret,
  generateIdentityKeyPair, wrapKeyForMember, unwrapKeyForMe,
} from './crypto'

function generateSessionId() {
  const bytes = new Uint8Array(16)
  window.crypto.getRandomValues(bytes)
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
  return `qr_${hex}`
}

export const QR_EXPIRY_SECONDS = 180

function encodeQrPayload(payloadObj) {
  const json = JSON.stringify(payloadObj)
  const host = typeof window !== 'undefined' ? window.location.hostname : ''
  const isLocalhost = !host || host === 'localhost' || host === '127.0.0.1'
  if (isLocalhost) return json

  // Encode as clickable URL so native Phone Camera / Google Lens opens WaveChat directly
  const bytes = new TextEncoder().encode(json)
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
  const b64url = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return `${window.location.origin}/login?qr=${b64url}`
}

function decodeQrPayload(qrDataString) {
  if (qrDataString && typeof qrDataString === 'object') return qrDataString
  const raw = String(qrDataString || '').trim()
  if (!raw) throw new Error('Empty QR payload')

  // Support clickable URL format (?qr=<base64url>)
  if (raw.startsWith('http://') || raw.startsWith('https://') || raw.includes('?qr=')) {
    const url = new URL(raw, window.location.origin)
    const qrParam = url.searchParams.get('qr')
    if (!qrParam) throw new Error('QR URL is missing pairing data')
    const b64 = qrParam.replace(/-/g, '+').replace(/_/g, '/')
    const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4))
    const bin = atob(b64 + pad)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    return JSON.parse(new TextDecoder().decode(bytes))
  }

  return JSON.parse(raw)
}

/**
 * Primary device starts a QR linking session.
 * Subscribes to a temporary realtime channel and awaits explicit user approval before transferring keys.
 */
export function startPrimaryQRSession({ user, profile, onDeviceRequest, onDeviceLinked, onError }) {
  const sessionId = generateSessionId()
  const expiresAt = Date.now() + QR_EXPIRY_SECONDS * 1000
  const primarySecretKey = getPrivateKey(user.id)
  const primaryPublicKey = primarySecretKey
    ? derivePublicKeyFromSecret(primarySecretKey)
    : profile?.public_key

  if (!primarySecretKey || !primaryPublicKey) {
    onError?.(new Error('Encryption identity is missing on this device.'))
  }

  const channel = supabase.channel(`qr-link:${sessionId}`)

  channel
    .on('broadcast', { event: 'request-link' }, async (payload) => {
      const { secondaryPublicKey, deviceName, deviceId, needsSession } = payload.payload || {}
      if (!secondaryPublicKey || !primarySecretKey || !primaryPublicKey) return
      if (Date.now() > expiresAt) {
        await channel.send({
          type: 'broadcast',
          event: 'reject-link',
          payload: { reason: 'QR session expired. Please reload QR on your primary device.' },
        })
        return
      }

      const approve = async () => {
        let sessionTokens = null
        if (needsSession) {
          let { data } = await supabase.auth.getSession()
          const expiresAtSec = data?.session?.expires_at || 0
          if (expiresAtSec && expiresAtSec * 1000 - Date.now() < 60_000) {
            const refreshed = await supabase.auth.refreshSession()
            if (refreshed.data?.session) data = refreshed.data
          }
          if (data?.session?.access_token && data?.session?.refresh_token) {
            sessionTokens = {
              access_token: data.session.access_token,
              refresh_token: data.session.refresh_token,
            }
          }
        }

        const transferPayload = JSON.stringify({
          privateKey: primarySecretKey,
          session: sessionTokens,
        })

        // Device-to-device encrypted key (+ optional session) transfer via X25519 nacl.box
        const { encrypted_key, nonce } = wrapKeyForMember({
          conversationKeyBytes: new TextEncoder().encode(transferPayload),
          recipientPublicKeyBase64: secondaryPublicKey,
          mySecretKeyBase64: primarySecretKey,
        })

        const sendRes = await channel.send({
          type: 'broadcast',
          event: 'approve-link',
          payload: {
            encryptedPrivateKey: encrypted_key,
            nonce,
            primaryPublicKey,
          },
        })
        if (sendRes !== 'ok') {
          throw new Error('Failed to broadcast approval over realtime channel')
        }

        try {
          await supabase.from('linked_devices').upsert({
            user_id: user.id,
            device_id: deviceId || `dev_${Date.now()}`,
            device_name: deviceName || 'Web Browser',
            public_key: secondaryPublicKey,
            linked_at: new Date().toISOString(),
            last_active: new Date().toISOString(),
          })
        } catch (err) {
          console.error('Error recording linked device:', err)
        }

        onDeviceLinked?.({ deviceName, deviceId })
      }

      const reject = async () => {
        await channel.send({
          type: 'broadcast',
          event: 'reject-link',
          payload: { reason: 'Device linking was declined on the primary device.' },
        })
      }

      onDeviceRequest?.({ deviceName, deviceId, approve, reject })
    })
    .subscribe()

  return {
    sessionId,
    expiresAt,
    qrData: encodeQrPayload({
      sessionId,
      userId: user.id,
      expiresAt,
    }),
    cleanup: () => supabase.removeChannel(channel),
  }
}

/**
 * Secondary device scans QR code and requests private key (+ optional session) transfer.
 */
export function scanAndConnectDevice({ qrDataString, deviceName, needsSession = false, onSuccess, onError }) {
  let parsed
  try {
    parsed = decodeQrPayload(qrDataString)
  } catch {
    onError?.(new Error('Invalid QR code scanned'))
    return () => {}
  }

  const { sessionId, userId, expiresAt } = parsed || {}
  if (!sessionId || !userId) {
    onError?.(new Error('Invalid WaveChat QR payload'))
    return () => {}
  }

  if (expiresAt && Date.now() > expiresAt) {
    onError?.(new Error('QR code expired. Reload the QR code on your primary device and try again.'))
    return () => {}
  }

  const resolvedDeviceName = deviceName || (navigator.userAgent.includes('Mobile') ? 'Mobile Browser' : 'Desktop Browser')

  const tempKeypair = generateIdentityKeyPair()
  const idBytes = new Uint8Array(6)
  window.crypto.getRandomValues(idBytes)
  const deviceId = `dev_${Date.now()}_${Array.from(idBytes, b => b.toString(16).padStart(2, '0')).join('')}`

  const channel = supabase.channel(`qr-link:${sessionId}`)
  let settled = false

  const timeoutId = setTimeout(() => {
    if (settled) return
    settled = true
    supabase.removeChannel(channel)
    onError?.(new Error('Linking request timed out. Make sure your primary device approved the prompt.'))
  }, 45_000)

  function finishError(err) {
    if (settled) return
    settled = true
    clearTimeout(timeoutId)
    supabase.removeChannel(channel)
    onError?.(err)
  }

  channel
    .on('broadcast', { event: 'reject-link' }, (payload) => {
      finishError(new Error(payload.payload?.reason || 'Linking request declined'))
    })
    .on('broadcast', { event: 'approve-link' }, async (payload) => {
      if (settled) return
      const { encryptedPrivateKey, nonce, primaryPublicKey } = payload.payload || {}
      if (!encryptedPrivateKey || !nonce || !primaryPublicKey) {
        finishError(new Error('Failed to receive encrypted credentials'))
        return
      }

      try {
        const decryptedBytes = unwrapKeyForMe({
          encryptedKeyBase64: encryptedPrivateKey,
          nonceBase64: nonce,
          senderPublicKeyBase64: primaryPublicKey,
          mySecretKeyBase64: tempKeypair.secretKey,
        })

        if (!decryptedBytes) {
          throw new Error('Key decryption failed during device pairing')
        }

        const decodedText = new TextDecoder().decode(decryptedBytes)
        let privateKeyStr = decodedText
        let sessionTokens = null

        try {
          const obj = JSON.parse(decodedText)
          if (obj && typeof obj === 'object' && obj.privateKey) {
            privateKeyStr = obj.privateKey
            sessionTokens = obj.session || null
          }
        } catch {
          // Legacy plain base64 secret key format
        }

        if (!isValidSecretKey(privateKeyStr)) {
          throw new Error('Received invalid encryption key')
        }

        storePrivateKey(userId, privateKeyStr)
        try {
          localStorage.setItem(`wavechat_device_id_${userId}`, deviceId)
        } catch {
          // ignore storage errors
        }

        if (needsSession) {
          const { data: current } = await supabase.auth.getSession()
          if (current?.session?.user?.id !== userId) {
            if (!sessionTokens?.access_token || !sessionTokens?.refresh_token) {
              throw new Error('Primary device did not share an active login session')
            }
            const { error: sessErr } = await supabase.auth.setSession({
              access_token: sessionTokens.access_token,
              refresh_token: sessionTokens.refresh_token,
            })
            if (sessErr) throw sessErr
          }
        }

        settled = true
        clearTimeout(timeoutId)
        supabase.removeChannel(channel)
        onSuccess?.({ userId, privateKey: privateKeyStr })
      } catch (err) {
        finishError(err)
      }
    })
    .subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        const res = await channel.send({
          type: 'broadcast',
          event: 'request-link',
          payload: {
            secondaryPublicKey: tempKeypair.publicKey,
            deviceName: resolvedDeviceName,
            deviceId,
            needsSession,
          },
        })
        if (res !== 'ok') {
          finishError(new Error('Failed to send pairing request over realtime channel.'))
        }
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        finishError(new Error('Realtime connection failed while pairing. Check your internet connection and try again.'))
      }
    })

  return () => {
    settled = true
    clearTimeout(timeoutId)
    supabase.removeChannel(channel)
  }
}

/**
 * Fetch list of linked devices for user
 */
export async function fetchLinkedDevices(userId) {
  const { data, error } = await supabase
    .from('linked_devices')
    .select('*')
    .eq('user_id', userId)
    .order('linked_at', { ascending: false })

  if (error) throw error
  return data || []
}

/**
 * Revoke / Unlink a device.
 * Deletes the device record and emits a best-effort force-unlink event so active tabs sign out.
 * Note: Full cryptographic revocation against a lost/compromised device requires rotating keys.
 */
export async function revokeLinkedDevice(userId, deviceId) {
  const { error } = await supabase
    .from('linked_devices')
    .delete()
    .eq('user_id', userId)
    .eq('device_id', deviceId)

  if (error) throw error

  try {
    const ch = supabase.channel(`user-device:${userId}`)
    await new Promise((resolve) => {
      const t = setTimeout(resolve, 1500)
      ch.subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          clearTimeout(t)
          resolve()
        }
      })
    })
    await ch.send({
      type: 'broadcast',
      event: 'force-unlink',
      payload: { deviceId },
    })
    setTimeout(() => supabase.removeChannel(ch), 1000)
  } catch {
    // Best-effort notification
  }
}
