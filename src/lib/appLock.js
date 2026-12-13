// Salted PBKDF2-SHA256 client-side app lock (with transparent legacy plaintext migration)

const PIN_KEY = 'wavechat_applock_pin'
const SESSION_KEY = 'wavechat_unlocked'
const HASH_PREFIX = 'pbkdf2_v1:'

function bytesToBase64(bytes) {
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
  return btoa(bin)
}

function base64ToBytes(b64) {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

async function hashPinWithSalt(pin, saltBytes) {
  const enc = new TextEncoder()
  const keyMaterial = await window.crypto.subtle.importKey(
    'raw',
    enc.encode(String(pin)),
    'PBKDF2',
    false,
    ['deriveBits']
  )
  const bits = await window.crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBytes, iterations: 100000, hash: 'SHA-256' },
    keyMaterial,
    256
  )
  return bytesToBase64(new Uint8Array(bits))
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return diff === 0
}

/**
 * Check if app lock is enabled (PIN has been set)
 */
export function isAppLockEnabled() {
  return !!localStorage.getItem(PIN_KEY)
}

/**
 * Check if user already unlocked in this browser session
 */
export function isUnlockedThisSession() {
  return !!sessionStorage.getItem(SESSION_KEY)
}

/**
 * Set session as unlocked (persists until tab/browser closes)
 */
export function markUnlockedThisSession() {
  sessionStorage.setItem(SESSION_KEY, '1')
}

/**
 * Hash and save a new PIN
 */
export async function setPin(pin) {
  const salt = window.crypto.getRandomValues(new Uint8Array(16))
  const hash = await hashPinWithSalt(pin, salt)
  localStorage.setItem(PIN_KEY, `${HASH_PREFIX}${bytesToBase64(salt)}:${hash}`)
  markUnlockedThisSession()
}

/**
 * Verify entered PIN against stored salted hash (migrates legacy plaintext PINs automatically)
 */
export async function verifyPin(pin) {
  const stored = localStorage.getItem(PIN_KEY)
  if (!stored) return false

  if (stored.startsWith(HASH_PREFIX)) {
    const parts = stored.slice(HASH_PREFIX.length).split(':')
    if (parts.length !== 2) return false
    try {
      const salt = base64ToBytes(parts[0])
      const expectedHash = parts[1]
      const actualHash = await hashPinWithSalt(pin, salt)
      if (timingSafeEqual(actualHash, expectedHash)) {
        markUnlockedThisSession()
        return true
      }
      return false
    } catch {
      return false
    }
  }

  // Legacy plaintext PIN migration
  if (timingSafeEqual(stored, String(pin))) {
    await setPin(pin)
    return true
  }
  return false
}

/**
 * Remove PIN (disable app lock)
 */
export function removePin() {
  localStorage.removeItem(PIN_KEY)
  sessionStorage.removeItem(SESSION_KEY)
}

/**
 * Get current PIN (for settings display - masked)
 */
export function getPinMasked() {
  const pin = localStorage.getItem(PIN_KEY)
  return pin ? '••••' : null
}
