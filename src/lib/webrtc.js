// WebRTC helper utilities for WaveChat voice/video calls & screen sharing
// Uses Supabase Realtime as signaling channel

const baseIceServers = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun3.l.google.com:19302' },
  { urls: 'stun:stun4.l.google.com:19302' },
  { urls: 'stun:stun.services.mozilla.com' },
]

if (import.meta.env.VITE_TURN_URL) {
  baseIceServers.push({
    urls: import.meta.env.VITE_TURN_URL,
    ...(import.meta.env.VITE_TURN_USERNAME ? { username: import.meta.env.VITE_TURN_USERNAME } : {}),
    ...(import.meta.env.VITE_TURN_CREDENTIAL ? { credential: import.meta.env.VITE_TURN_CREDENTIAL } : {}),
  })
}

export const ICE_SERVERS = {
  iceServers: baseIceServers,
  iceCandidatePoolSize: 10,
}

/**
 * Create a new RTCPeerConnection with default ICE config
 */
export function createPeerConnection() {
  return new RTCPeerConnection(ICE_SERVERS)
}

/**
 * Get HD local media stream (audio + optional HD camera video) with graceful fallback
 */
export async function getLocalStream({ video = false, audio = true, facingMode = 'user' } = {}) {
  const audioConstraints = audio
    ? {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      }
    : false

  const videoConstraints = video
    ? {
        facingMode: { ideal: facingMode },
        width: { ideal: 1280, max: 1920 },
        height: { ideal: 720, max: 1080 },
        frameRate: { ideal: 30, max: 30 },
      }
    : false

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: audioConstraints,
      video: videoConstraints,
    })
    return { stream, error: null }
  } catch (err) {
    // Fallback to relaxed constraints if HD or facingMode isn't supported by the camera
    if (video) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: audioConstraints,
          video: { facingMode },
        })
        return { stream, error: null }
      } catch {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints, video: true })
          return { stream, error: null }
        } catch (fallbackErr) {
          return { stream: null, error: fallbackErr.message || 'Media access denied' }
        }
      }
    }
    return { stream: null, error: err.message || 'Media access denied' }
  }
}

/**
 * Capture screen share stream (WhatsApp-style desktop/tab/window share)
 */
export async function getScreenShareStream() {
  if (!navigator.mediaDevices?.getDisplayMedia) {
    return {
      stream: null,
      error: 'Screen sharing is not supported on this browser.',
    }
  }
  try {
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: {
        width: { ideal: 1920, max: 2560 },
        height: { ideal: 1080, max: 1440 },
        frameRate: { ideal: 30, max: 30 },
      },
      audio: false,
    })
    const videoTrack = stream.getVideoTracks()[0]
    if (videoTrack && 'contentHint' in videoTrack) {
      videoTrack.contentHint = 'detail'
    }
    return { stream, error: null }
  } catch (err) {
    const msg =
      err?.name === 'NotAllowedError'
        ? 'Screen sharing cancelled.'
        : (err?.message || 'Could not start screen sharing.')
    return { stream: null, error: msg }
  }
}

/**
 * Tune WebRTC video sender bitrate & degradation preference for crisp HD video or sharp screen share
 */
export async function applyVideoQuality(pc, mode = 'camera') {
  if (!pc?.getSenders) return
  try {
    const videoSender = pc.getSenders().find(s => s.track?.kind === 'video')
    if (!videoSender) return

    if (videoSender.track && 'contentHint' in videoSender.track) {
      videoSender.track.contentHint = mode === 'screen' ? 'detail' : 'motion'
    }

    const params = videoSender.getParameters()
    if (!params.encodings || params.encodings.length === 0) {
      params.encodings = [{}]
    }
    params.encodings[0].maxBitrate = mode === 'screen' ? 3_500_000 : 2_500_000
    params.encodings[0].maxFramerate = 30
    params.degradationPreference = mode === 'screen' ? 'maintain-resolution' : 'balanced'
    await videoSender.setParameters(params)
  } catch {
    // Some browsers silently disallow certain encoding parameters — ignore safely
  }
}

/**
 * Add all tracks from a local stream to a peer connection
 */
export function addTracksToConnection(pc, localStream) {
  localStream.getTracks().forEach(track => {
    pc.addTrack(track, localStream)
  })
}

/**
 * Stop all tracks in a media stream and clean up
 */
export function stopStream(stream) {
  if (!stream) return
  stream.getTracks().forEach(track => track.stop())
}

/**
 * Build a signaling channel name for a conversation
 */
export function signalingChannel(conversationId) {
  return `call:${conversationId}`
}

/**
 * Signal types used over Supabase Realtime broadcast
 */
export const SIGNAL = {
  OFFER: 'offer',
  ANSWER: 'answer',
  ICE: 'ice-candidate',
  HANGUP: 'hangup',
  RING: 'ring',
  READY: 'ready',
  REJECT: 'reject',
  BUSY: 'busy',
  SCREEN_SHARE: 'screen-share',
  VIDEO_STATE: 'video-state',
  RECORD_PERM: 'record-perm',
  RECORD_STATE: 'record-state',
}
