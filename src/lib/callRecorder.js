// Browser-side call recorder using Web Audio API (mixes local + remote audio)
// and optional Canvas compositor for video calls (remote full + local PiP).

function pickSupportedMime(isVideo) {
  if (typeof MediaRecorder === 'undefined') return ''
  const candidates = isVideo
    ? [
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm',
        'video/mp4',
      ]
    : [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
      ]
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime
    } catch {}
  }
  return ''
}

function drawRoundedVideo(ctx, videoEl, x, y, w, h, radius, mirror = false) {
  if (!videoEl || videoEl.readyState < 2 || videoEl.videoWidth === 0 || videoEl.videoHeight === 0) {
    ctx.save()
    ctx.fillStyle = '#182229'
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, radius)
    ctx.fill()
    ctx.restore()
    return
  }

  const vw = videoEl.videoWidth
  const vh = videoEl.videoHeight
  const scale = Math.max(w / vw, h / vh)
  const dw = vw * scale
  const dh = vh * scale
  const dx = x + (w - dw) / 2
  const dy = y + (h - dh) / 2

  ctx.save()
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, radius)
  ctx.clip()
  if (mirror) {
    ctx.translate(x + w / 2, y + h / 2)
    ctx.scale(-1, 1)
    ctx.drawImage(videoEl, -dw / 2, -dh / 2, dw, dh)
  } else {
    ctx.drawImage(videoEl, dx, dy, dw, dh)
  }
  ctx.restore()
}

export function createCallRecorder({
  callType = 'audio',
  localStream,
  remoteStream,
  remoteLabel = 'Remote',
}) {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('Call recording is not supported in this browser.')
  }

  const isVideo = callType === 'video'
  const AudioCtx = window.AudioContext || window.webkitAudioContext
  if (!AudioCtx) {
    throw new Error('Audio mixing is not supported in this browser.')
  }

  const audioCtx = new AudioCtx()
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {})
  }
  const audioDest = audioCtx.createMediaStreamDestination()

  const attachAudio = (stream) => {
    if (!stream || stream.getAudioTracks().length === 0) return null
    try {
      const src = audioCtx.createMediaStreamSource(stream)
      src.connect(audioDest)
      return src
    } catch {
      return null
    }
  }

  const localAudioNode = attachAudio(localStream)
  const remoteAudioNode = attachAudio(remoteStream)

  let canvas = null
  let drawTimer = null
  let localVideoEl = null
  let remoteVideoEl = null
  let canvasStream = null

  const combinedStream = new MediaStream()
  audioDest.stream.getAudioTracks().forEach(t => combinedStream.addTrack(t))

  if (isVideo) {
    canvas = document.createElement('canvas')
    canvas.width = 960
    canvas.height = 540
    const ctx = canvas.getContext('2d')

    const makeHiddenVideo = (stream) => {
      if (!stream || stream.getVideoTracks().length === 0) return null
      const el = document.createElement('video')
      el.muted = true
      el.playsInline = true
      el.autoplay = true
      el.srcObject = stream
      el.play().catch(() => {})
      return el
    }

    localVideoEl = makeHiddenVideo(localStream)
    remoteVideoEl = makeHiddenVideo(remoteStream)

    const renderFrame = () => {
      ctx.fillStyle = '#0b141a'
      ctx.fillRect(0, 0, canvas.width, canvas.height)

      // Main stage: remote video (fit contain so screen share or portrait phones never clip awkwardly)
      if (remoteVideoEl && remoteVideoEl.readyState >= 2 && remoteVideoEl.videoWidth > 0) {
        const vw = remoteVideoEl.videoWidth
        const vh = remoteVideoEl.videoHeight
        const scale = Math.min(canvas.width / vw, canvas.height / vh)
        const dw = vw * scale
        const dh = vh * scale
        const dx = (canvas.width - dw) / 2
        const dy = (canvas.height - dh) / 2
        ctx.drawImage(remoteVideoEl, dx, dy, dw, dh)
      } else {
        ctx.fillStyle = '#182229'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        ctx.fillStyle = 'rgba(255,255,255,0.75)'
        ctx.font = '600 28px system-ui, sans-serif'
        ctx.textAlign = 'center'
        ctx.fillText(remoteLabel, canvas.width / 2, canvas.height / 2)
      }

      // Corner PiP: local video
      if (localVideoEl && localVideoEl.readyState >= 2 && localVideoEl.videoWidth > 0) {
        const pipW = 200
        const pipH = 120
        const pipX = canvas.width - pipW - 18
        const pipY = canvas.height - pipH - 18
        drawRoundedVideo(ctx, localVideoEl, pipX, pipY, pipW, pipH, 12, true)
        ctx.strokeStyle = 'rgba(255,255,255,0.4)'
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.roundRect(pipX, pipY, pipW, pipH, 12)
        ctx.stroke()
      }
    }

    renderFrame()
    drawTimer = setInterval(renderFrame, Math.round(1000 / 24))
    canvasStream = canvas.captureStream(24)
    canvasStream.getVideoTracks().forEach(t => combinedStream.addTrack(t))
  }

  const mimeType = pickSupportedMime(isVideo)
  const options = mimeType
    ? { mimeType, ...(isVideo ? { videoBitsPerSecond: 1_500_000, audioBitsPerSecond: 96_000 } : { audioBitsPerSecond: 96_000 }) }
    : undefined

  const recorder = options ? new MediaRecorder(combinedStream, options) : new MediaRecorder(combinedStream)
  const chunks = []
  const startedAt = Date.now()
  let stopped = false

  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data)
  }

  recorder.start(1000)

  const cleanup = () => {
    if (drawTimer) { clearInterval(drawTimer); drawTimer = null }
    if (canvasStream) { canvasStream.getTracks().forEach(t => t.stop()); canvasStream = null }
    if (localVideoEl) { localVideoEl.srcObject = null; localVideoEl = null }
    if (remoteVideoEl) { remoteVideoEl.srcObject = null; remoteVideoEl = null }
    try { localAudioNode?.disconnect() } catch {}
    try { remoteAudioNode?.disconnect() } catch {}
    try { audioDest.disconnect() } catch {}
    audioCtx.close().catch(() => {})
  }

  return {
    mimeType: recorder.mimeType || mimeType || (isVideo ? 'video/webm' : 'audio/webm'),
    stop() {
      return new Promise((resolve) => {
        if (stopped) {
          resolve(null)
          return
        }
        stopped = true
        const durationSeconds = Math.max(1, Math.round((Date.now() - startedAt) / 1000))
        const finalMime = recorder.mimeType || mimeType || (isVideo ? 'video/webm' : 'audio/webm')

        const finish = () => {
          cleanup()
          if (chunks.length === 0) {
            resolve(null)
            return
          }
          const blob = new Blob(chunks, { type: finalMime })
          resolve({ blob, mimeType: finalMime, durationSeconds })
        }

        if (recorder.state === 'inactive') {
          finish()
          return
        }
        recorder.onstop = finish
        recorder.onerror = finish
        try {
          recorder.stop()
        } catch {
          finish()
        }
      })
    },
    updateStreams({ localStream: nextLocal, remoteStream: nextRemote }) {
      if (isVideo && nextLocal && localVideoEl && localVideoEl.srcObject !== nextLocal) {
        localVideoEl.srcObject = nextLocal
        localVideoEl.play().catch(() => {})
      }
      if (isVideo && nextRemote && remoteVideoEl && remoteVideoEl.srcObject !== nextRemote) {
        remoteVideoEl.srcObject = nextRemote
        remoteVideoEl.play().catch(() => {})
      }
    },
  }
}
