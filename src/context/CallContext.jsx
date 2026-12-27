import { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from './AuthContext'
import {
  createPeerConnection,
  getLocalStream,
  getScreenShareStream,
  applyVideoQuality,
  addTracksToConnection,
  stopStream,
  SIGNAL,
} from '../lib/webrtc'
import { createCallRecorder } from '../lib/callRecorder'
import { getLocalRecordingPref, saveRecording } from '../lib/callRecordingStore'
import { applyContactOverrideToUser } from '../lib/contactOverrides'
import { notifyIncomingCall, closeCallNotification } from '../lib/notifications'

const CallContext = createContext({})

export function CallProvider({ children }) {
  const { user, profile } = useAuth()

  const [callStatus, setCallStatus] = useState(null)
  const [callType, setCallType] = useState(null)
  const [remoteUser, setRemoteUser] = useState(null)
  const [conversationId, setConversationId] = useState(null)
  const [localStream, setLocalStream] = useState(null)
  const [screenStream, setScreenStream] = useState(null)
  const [remoteStream, setRemoteStream] = useState(null)
  const [isMuted, setIsMuted] = useState(false)
  const [isVideoOff, setIsVideoOff] = useState(false)
  const [isScreenSharing, setIsScreenSharing] = useState(false)
  const [remoteScreenSharing, setRemoteScreenSharing] = useState(false)
  const [remoteVideoOff, setRemoteVideoOff] = useState(false)
  const [facingMode, setFacingMode] = useState('user')
  const [callDuration, setCallDuration] = useState(0)
  const [callError, setCallError] = useState(null)
  const [callNotice, setCallNotice] = useState(null)
  const [isRecording, setIsRecording] = useState(false)
  const [recordingDuration, setRecordingDuration] = useState(0)
  const [remoteIsRecording, setRemoteIsRecording] = useState(false)
  const [remoteRecordPerm, setRemoteRecordPerm] = useState({ allowVoice: false, allowVideo: false, known: false })

  const pcRef = useRef(null)
  const channelRef = useRef(null)
  const durationTimerRef = useRef(null)
  const endCallTimerRef = useRef(null)
  const noticeTimerRef = useRef(null)
  const localStreamRef = useRef(null)
  const screenStreamRef = useRef(null)
  const remoteStreamRef = useRef(null)
  const recorderRef = useRef(null)
  const recordingTimerRef = useRef(null)
  const recordingMetaRef = useRef(null)
  const dialingAudioRef = useRef(null)
  const ringAudioRef = useRef(null)
  const pendingOfferRef = useRef(null)
  const iceCandidatesQueueRef = useRef([])
  const readyResolverRef = useRef(null)
  const callStatusRef = useRef(null)
  callStatusRef.current = callStatus
  const callTypeRef = useRef(null)
  callTypeRef.current = callType
  const facingModeRef = useRef('user')
  facingModeRef.current = facingMode
  const isVideoOffRef = useRef(false)
  isVideoOffRef.current = isVideoOff
  const isScreenSharingRef = useRef(false)
  isScreenSharingRef.current = isScreenSharing
  const isRecordingRef = useRef(false)
  isRecordingRef.current = isRecording
  const remoteUserRef = useRef(null)
  remoteUserRef.current = remoteUser
  const conversationIdRef = useRef(null)
  conversationIdRef.current = conversationId
  const remoteRecordPermRef = useRef({ allowVoice: false, allowVideo: false, known: false })
  remoteRecordPermRef.current = remoteRecordPerm

  // Call tracking refs
  const callStartTimeRef = useRef(null)
  const callMetaRef = useRef(null) // { callerId, receiverId, convId, type }

  const [recPrefTick, setRecPrefTick] = useState(0)
  useEffect(() => {
    const onPrefChanged = () => setRecPrefTick(t => t + 1)
    window.addEventListener('wavechat:recording-pref-changed', onPrefChanged)
    return () => window.removeEventListener('wavechat:recording-pref-changed', onPrefChanged)
  }, [])

  const myAllowVoiceRec = getLocalRecordingPref(user?.id, 'audio', profile?.allow_voice_recording)
  const myAllowVideoRec = getLocalRecordingPref(user?.id, 'video', profile?.allow_video_recording)
  const myAllowVoiceRef = useRef(myAllowVoiceRec)
  myAllowVoiceRef.current = myAllowVoiceRec
  const myAllowVideoRef = useRef(myAllowVideoRec)
  myAllowVideoRef.current = myAllowVideoRec
  void recPrefTick

  const myRecordingAllowed = callType === 'video' ? myAllowVideoRec : myAllowVoiceRec
  const remoteRecordingAllowed = callType === 'video' ? remoteRecordPerm.allowVideo : remoteRecordPerm.allowVoice
  const canRecordCurrentCall = Boolean(callStatus === 'connected' && myRecordingAllowed)

  function showNotice(text, durationMs = 3500) {
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current)
    setCallNotice(text)
    noticeTimerRef.current = setTimeout(() => setCallNotice(null), durationMs)
  }

  async function stopAndSaveRecording({ broadcastStop = true, silent = false } = {}) {
    const activeRecorder = recorderRef.current
    if (!activeRecorder) return null
    recorderRef.current = null
    clearInterval(recordingTimerRef.current)
    recordingTimerRef.current = null
    setIsRecording(false)
    setRecordingDuration(0)
    if (broadcastStop) {
      broadcast(SIGNAL.RECORD_STATE, { active: false })
    }
    const meta = recordingMetaRef.current
    recordingMetaRef.current = null
    try {
      const result = await activeRecorder.stop()
      if (result && result.blob && result.blob.size > 0 && meta?.userId) {
        await saveRecording({
          userId: meta.userId,
          peerId: meta.peerId,
          peerName: meta.peerName,
          peerAvatar: meta.peerAvatar,
          conversationId: meta.conversationId,
          callType: meta.callType,
          mimeType: result.mimeType,
          durationSeconds: result.durationSeconds,
          blob: result.blob,
        })
        if (!silent) showNotice('Recording saved safely on this device')
        return true
      }
    } catch (err) {
      console.warn('Could not save call recording:', err)
      if (!silent) {
        setCallError('Could not save recording on this device.')
        setTimeout(() => setCallError(null), 4000)
      }
    }
    return false
  }

  // ─── Sound helpers ────────────────────────────────
  function playDialing() {
    stopSounds()
    try {
      const a = new Audio('/sounds/dialing.mp3')
      a.loop = true; a.volume = 0.5
      a.play().catch(() => {})
      dialingAudioRef.current = a
    } catch {}
  }

  function playRinging() {
    stopSounds()
    try {
      const a = new Audio('/sounds/ringtone.mp3')
      a.loop = true; a.volume = 0.7
      a.play().catch(() => {})
      ringAudioRef.current = a
    } catch {}
  }

  function stopSounds() {
    if (dialingAudioRef.current) { dialingAudioRef.current.pause(); dialingAudioRef.current = null }
    if (ringAudioRef.current) { ringAudioRef.current.pause(); ringAudioRef.current = null }
    closeCallNotification()
  }

  // ─── Save call to DB (caller only, prevents duplicate rows) ──
  async function saveCallRecord(status) {
    const meta = callMetaRef.current
    if (!meta) return
    callMetaRef.current = null

    const duration = callStartTimeRef.current
      ? Math.floor((Date.now() - callStartTimeRef.current) / 1000)
      : 0
    callStartTimeRef.current = null

    if (meta.callerId !== user?.id) return

    try {
      const { error } = await supabase.from('calls').insert({
        conversation_id: meta.convId,
        caller_id: meta.callerId,
        receiver_id: meta.receiverId,
        call_type: meta.type,
        status,
        duration_seconds: duration,
      })
      if (error) console.warn('Could not save call record:', error)
    } catch (e) {
      console.warn('Could not save call record:', e)
    }
  }

  // ─── Cleanup ──────────────────────────────────────
  function clearCallState() {
    if (recorderRef.current) {
      stopAndSaveRecording({ broadcastStop: false, silent: true })
    }
    if (endCallTimerRef.current) {
      clearTimeout(endCallTimerRef.current)
      endCallTimerRef.current = null
    }
    if (noticeTimerRef.current) {
      clearTimeout(noticeTimerRef.current)
      noticeTimerRef.current = null
    }
    if (readyResolverRef.current) {
      readyResolverRef.current()
      readyResolverRef.current = null
    }
    stopSounds()
    stopStream(screenStreamRef.current)
    screenStreamRef.current = null
    stopStream(localStreamRef.current)
    localStreamRef.current = null
    remoteStreamRef.current = null
    pendingOfferRef.current = null
    iceCandidatesQueueRef.current = []
    callMetaRef.current = null
    callStartTimeRef.current = null
    if (pcRef.current) { pcRef.current.close(); pcRef.current = null }
    if (channelRef.current) { supabase.removeChannel(channelRef.current); channelRef.current = null }
    clearInterval(durationTimerRef.current)
    durationTimerRef.current = null
    clearInterval(recordingTimerRef.current)
    recordingTimerRef.current = null
    setLocalStream(null)
    setScreenStream(null)
    setRemoteStream(null)
    setCallStatus(null)
    setCallType(null)
    setRemoteUser(null)
    setConversationId(null)
    setIsMuted(false)
    setIsVideoOff(false)
    setIsScreenSharing(false)
    setRemoteScreenSharing(false)
    setRemoteVideoOff(false)
    setIsRecording(false)
    setRecordingDuration(0)
    setRemoteIsRecording(false)
    setRemoteRecordPerm({ allowVoice: false, allowVideo: false, known: false })
    setFacingMode('user')
    setCallDuration(0)
    setCallError(null)
    setCallNotice(null)
  }

  function scheduleClearCallState(delayMs) {
    if (endCallTimerRef.current) clearTimeout(endCallTimerRef.current)
    endCallTimerRef.current = setTimeout(clearCallState, delayMs)
  }

  function startDurationTimer() {
    if (callStartTimeRef.current) return
    callStartTimeRef.current = Date.now()
    setCallDuration(0)
    clearInterval(durationTimerRef.current)
    durationTimerRef.current = setInterval(() => setCallDuration(d => d + 1), 1000)
  }

  function broadcast(event, payload) {
    if (!user?.id) return
    channelRef.current?.send({ type: 'broadcast', event, payload: { ...payload, from: user.id } })
  }

  // ─── Setup PeerConnection ──────────────────────────
  async function setupPeerConnection(stream) {
    if (pcRef.current) { pcRef.current.close() }
    const pc = createPeerConnection()
    pcRef.current = pc
    addTracksToConnection(pc, stream)

    pc.ontrack = (e) => {
      const incomingStream = e.streams?.[0]
      if (incomingStream) {
        remoteStreamRef.current = incomingStream
        setRemoteStream(incomingStream)
        recorderRef.current?.updateStreams({ remoteStream: incomingStream })
      }
    }

    pc.onicecandidate = (e) => {
      if (e.candidate) broadcast(SIGNAL.ICE, { candidate: e.candidate })
    }

    const handleConnected = () => {
      stopSounds()
      setCallStatus('connected')
      startDurationTimer()
      // Share our own recording permission preferences with the other participant
      broadcast(SIGNAL.RECORD_PERM, {
        allowVoice: myAllowVoiceRef.current,
        allowVideo: myAllowVideoRef.current,
      })
      // Apply HD bitrate tuning once connected
      if (callTypeRef.current === 'video') {
        applyVideoQuality(pc, isScreenSharingRef.current ? 'screen' : 'camera')
      }
    }

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        handleConnected()
      }
      if (['disconnected', 'failed', 'closed'].includes(pc.connectionState)) {
        if (callStatusRef.current && callStatusRef.current !== 'ended') {
          endCall(false)
        }
      }
    }

    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
        handleConnected()
      }
    }

    return pc
  }

  // ─── Signaling subscription ────────────────────────
  function subscribeSignaling(convId) {
    if (channelRef.current) supabase.removeChannel(channelRef.current)

    const channel = supabase.channel(`call:${convId}`, {
      config: { broadcast: { self: false } }
    })
    channelRef.current = channel

    return new Promise((resolve) => {
      let resolved = false
      const done = () => {
        if (!resolved) {
          resolved = true
          resolve(channel)
        }
      }
      setTimeout(done, 3000)

      channel
        .on('broadcast', { event: SIGNAL.READY }, () => {
          if (readyResolverRef.current) {
            readyResolverRef.current()
            readyResolverRef.current = null
          }
        })
        .on('broadcast', { event: SIGNAL.OFFER }, async (msg) => {
          if (msg.payload.from === user?.id) return
          pendingOfferRef.current = msg.payload.sdp
          if (localStreamRef.current) {
            await processOffer(msg.payload.sdp)
            pendingOfferRef.current = null
          }
        })
        .on('broadcast', { event: SIGNAL.ANSWER }, async (msg) => {
          if (msg.payload.from === user?.id) return
          if (pcRef.current) {
            await pcRef.current.setRemoteDescription(
              new RTCSessionDescription({ type: 'answer', sdp: msg.payload.sdp })
            )
            await processQueuedIceCandidates()
          }
        })
        .on('broadcast', { event: SIGNAL.ICE }, async (msg) => {
          if (msg.payload.from === user?.id) return
          try {
            if (pcRef.current && pcRef.current.remoteDescription && pcRef.current.remoteDescription.type) {
              await pcRef.current.addIceCandidate(new RTCIceCandidate(msg.payload.candidate))
            } else {
              iceCandidatesQueueRef.current.push(msg.payload.candidate)
            }
          } catch (e) { console.warn('ICE error:', e) }
        })
        .on('broadcast', { event: SIGNAL.SCREEN_SHARE }, (msg) => {
          if (msg.payload?.from === user?.id) return
          setRemoteScreenSharing(Boolean(msg.payload?.active))
        })
        .on('broadcast', { event: SIGNAL.VIDEO_STATE }, (msg) => {
          if (msg.payload?.from === user?.id) return
          setRemoteVideoOff(Boolean(msg.payload?.off))
        })
        .on('broadcast', { event: SIGNAL.RECORD_PERM }, (msg) => {
          if (msg.payload?.from === user?.id) return
          const nextPerm = {
            allowVoice: Boolean(msg.payload?.allowVoice),
            allowVideo: Boolean(msg.payload?.allowVideo),
            known: true,
          }
          setRemoteRecordPerm(nextPerm)
          // Reply with our own permission once so both sides stay synced
          if (!msg.payload?.reply) {
            broadcast(SIGNAL.RECORD_PERM, {
              allowVoice: myAllowVoiceRef.current,
              allowVideo: myAllowVideoRef.current,
              reply: true,
            })
          }
        })
        .on('broadcast', { event: SIGNAL.RECORD_STATE }, (msg) => {
          if (msg.payload?.from === user?.id) return
          setRemoteIsRecording(Boolean(msg.payload?.active))
        })
        .on('broadcast', { event: SIGNAL.HANGUP }, async () => {
          const status = callStartTimeRef.current ? 'completed' : 'missed'
          await saveCallRecord(status)
          endCall(false)
        })
        .on('broadcast', { event: SIGNAL.REJECT }, async () => {
          stopSounds()
          await saveCallRecord('declined')
          setCallError('Call declined')
          scheduleClearCallState(2000)
        })
        .on('broadcast', { event: SIGNAL.BUSY }, async () => {
          stopSounds()
          await saveCallRecord('missed')
          setCallError('User is busy')
          scheduleClearCallState(2000)
        })
        .subscribe((status) => {
          if (status === 'SUBSCRIBED') done()
        })
    })
  }

  async function processQueuedIceCandidates() {
    if (!pcRef.current || !pcRef.current.remoteDescription) return
    const queue = [...iceCandidatesQueueRef.current]
    iceCandidatesQueueRef.current = []
    for (const candidate of queue) {
      try {
        await pcRef.current.addIceCandidate(new RTCIceCandidate(candidate))
      } catch (e) {
        console.warn('Error adding queued ICE candidate:', e)
      }
    }
  }

  async function processOffer(sdp) {
    const pc = await setupPeerConnection(localStreamRef.current)
    await pc.setRemoteDescription(new RTCSessionDescription({ type: 'offer', sdp }))
    await processQueuedIceCandidates()
    const answer = await pc.createAnswer()
    await pc.setLocalDescription(answer)
    broadcast(SIGNAL.ANSWER, { sdp: answer.sdp })
    stopSounds()
    setCallStatus('connecting')
  }

  // ─── Screen sharing helpers ────────────────────────
  const stopScreenShare = useCallback(async () => {
    const activeScreen = screenStreamRef.current
    if (!activeScreen && !isScreenSharingRef.current) return

    stopStream(activeScreen)
    screenStreamRef.current = null
    setScreenStream(null)
    setIsScreenSharing(false)
    broadcast(SIGNAL.SCREEN_SHARE, { active: false })

    // Seamlessly restore the camera video track on the existing peer connection
    const pc = pcRef.current
    const videoSender = pc?.getSenders().find(s => s.track?.kind === 'video')
    let cameraTrack = localStreamRef.current?.getVideoTracks?.()[0]

    if (!cameraTrack || cameraTrack.readyState === 'ended') {
      const { stream: freshCam } = await getLocalStream({
        video: true,
        audio: false,
        facingMode: facingModeRef.current,
      })
      const freshTrack = freshCam?.getVideoTracks?.()[0]
      if (freshTrack) {
        const audioTracks = localStreamRef.current ? localStreamRef.current.getAudioTracks() : []
        const combined = new MediaStream([...audioTracks, freshTrack])
        localStreamRef.current = combined
        setLocalStream(combined)
        cameraTrack = freshTrack
      }
    }

    if (pc && cameraTrack && videoSender) {
      cameraTrack.enabled = !isVideoOffRef.current
      try {
        await videoSender.replaceTrack(cameraTrack)
        await applyVideoQuality(pc, 'camera')
      } catch (err) {
        console.warn('Failed to restore camera track:', err)
      }
    }
    broadcast(SIGNAL.VIDEO_STATE, { off: isVideoOffRef.current })
    recorderRef.current?.updateStreams({ localStream: localStreamRef.current })
  }, [user])

  const toggleScreenShare = useCallback(async () => {
    if (callTypeRef.current !== 'video' || !pcRef.current) return { error: null }
    setCallError(null)

    if (isScreenSharingRef.current) {
      await stopScreenShare()
      return { error: null }
    }

    const { stream, error } = await getScreenShareStream()
    if (error || !stream) {
      if (error && error !== 'Screen sharing cancelled.') {
        setCallError(error)
        setTimeout(() => setCallError(null), 4000)
      }
      return { error }
    }

    const screenTrack = stream.getVideoTracks()[0]
    if (!screenTrack) {
      stopStream(stream)
      return { error: 'No screen track available.' }
    }

    const pc = pcRef.current
    const videoSender = pc.getSenders().find(s => s.track?.kind === 'video')
    if (!videoSender) {
      stopStream(stream)
      setCallError('Video track is not ready yet.')
      setTimeout(() => setCallError(null), 3500)
      return { error: 'Video track is not ready yet.' }
    }

    try {
      await videoSender.replaceTrack(screenTrack)
      await applyVideoQuality(pc, 'screen')
    } catch (err) {
      stopStream(stream)
      setCallError('Could not start screen share.')
      setTimeout(() => setCallError(null), 3500)
      return { error: err?.message }
    }

    screenStreamRef.current = stream
    setScreenStream(stream)
    setIsScreenSharing(true)
    recorderRef.current?.updateStreams({ localStream: stream })
    broadcast(SIGNAL.SCREEN_SHARE, { active: true })
    broadcast(SIGNAL.VIDEO_STATE, { off: false })

    // Handle user clicking browser's native "Stop sharing" button
    screenTrack.onended = () => {
      stopScreenShare()
    }

    return { error: null }
  }, [stopScreenShare, user])

  // ─── Flip front / back camera ──────────────────────
  const switchCamera = useCallback(async () => {
    if (callTypeRef.current !== 'video' || isScreenSharingRef.current) return
    const nextFacing = facingModeRef.current === 'user' ? 'environment' : 'user'
    const { stream: newCamStream, error } = await getLocalStream({
      video: true,
      audio: false,
      facingMode: nextFacing,
    })
    if (error || !newCamStream) {
      setCallError('Could not switch camera.')
      setTimeout(() => setCallError(null), 3000)
      return
    }

    const newVideoTrack = newCamStream.getVideoTracks()[0]
    if (!newVideoTrack) {
      stopStream(newCamStream)
      return
    }

    newVideoTrack.enabled = !isVideoOffRef.current

    // Replace video track in live RTCPeerConnection
    const pc = pcRef.current
    if (pc) {
      const videoSender = pc.getSenders().find(s => s.track?.kind === 'video')
      if (videoSender) {
        try {
          await videoSender.replaceTrack(newVideoTrack)
          await applyVideoQuality(pc, 'camera')
        } catch (err) {
          console.warn('Could not replace camera track:', err)
        }
      }
    }

    // Update localStreamRef keeping the existing audio track intact
    const currentStream = localStreamRef.current
    const oldVideoTracks = currentStream ? currentStream.getVideoTracks() : []
    const audioTracks = currentStream ? currentStream.getAudioTracks() : []
    oldVideoTracks.forEach(t => t.stop())

    const combined = new MediaStream([...audioTracks, newVideoTrack])
    localStreamRef.current = combined
    setLocalStream(combined)
    recorderRef.current?.updateStreams({ localStream: combined })
    setFacingMode(nextFacing)
  }, [])

  // ─── Public API ────────────────────────────────────

  const startCall = useCallback(async (targetUser, convId, rawType = 'audio') => {
    if (callStatusRef.current || !user?.id || !targetUser?.id) return
    const type = rawType === 'voice' ? 'audio' : rawType

    setCallError(null)
    setRemoteUser(targetUser)
    setCallType(type)
    setConversationId(convId)
    setCallStatus('outgoing')

    callMetaRef.current = {
      callerId: user.id,
      receiverId: targetUser.id,
      convId,
      type,
    }

    playDialing()
    await subscribeSignaling(convId)

    const { stream, error } = await getLocalStream({ video: type === 'video', audio: true, facingMode: 'user' })
    if (error) {
      stopSounds()
      await saveCallRecord('failed')
      setCallError(type === 'video' ? 'Camera or microphone access denied' : 'Microphone access denied')
      scheduleClearCallState(3000)
      return
    }
    localStreamRef.current = stream
    setLocalStream(stream)

    // Prepare to wait for receiver READY signal (with 1500ms fallback)
    const readyPromise = new Promise((resolve) => {
      readyResolverRef.current = resolve
      setTimeout(() => {
        if (readyResolverRef.current === resolve) {
          readyResolverRef.current = null
          resolve()
        }
      }, 1500)
    })

    // Notify receiver
    const notifyCh = supabase.channel(`user-call:${targetUser.id}`, {
      config: { broadcast: { self: false } }
    })
    await new Promise((resolve) => {
      const t = setTimeout(resolve, 2500)
      notifyCh.subscribe((s) => {
        if (s === 'SUBSCRIBED') {
          clearTimeout(t)
          resolve()
        }
      })
    })
    await notifyCh.send({
      type: 'broadcast',
      event: SIGNAL.RING,
      payload: {
        from: user.id,
        caller_name: profile?.display_name,
        caller_avatar: profile?.avatar_url,
        type,
        conv_id: convId,
      }
    })
    setTimeout(() => supabase.removeChannel(notifyCh), 3000)

    await readyPromise
    if (!localStreamRef.current || callStatusRef.current === 'ended') return

    const pc = await setupPeerConnection(stream)
    const offer = await pc.createOffer({
      offerToReceiveAudio: true,
      offerToReceiveVideo: type === 'video',
    })
    await pc.setLocalDescription(offer)
    broadcast(SIGNAL.OFFER, { sdp: offer.sdp })
  }, [profile, user])

  const acceptCall = useCallback(async () => {
    stopSounds()
    const type = callType

    const { stream, error } = await getLocalStream({ video: type === 'video', audio: true, facingMode: 'user' })
    if (error) {
      broadcast(SIGNAL.REJECT, {})
      setCallError(type === 'video' ? 'Camera or microphone access denied' : 'Microphone access denied')
      scheduleClearCallState(2500)
      return
    }
    localStreamRef.current = stream
    setLocalStream(stream)
    setCallStatus('connecting')

    if (pendingOfferRef.current) {
      await processOffer(pendingOfferRef.current)
      pendingOfferRef.current = null
    }
  }, [callType, user])

  const rejectCall = useCallback(async () => {
    stopSounds()
    broadcast(SIGNAL.REJECT, {})
    callMetaRef.current = null
    clearCallState()
  }, [user])

  const toggleRecording = useCallback(async () => {
    if (isRecordingRef.current) {
      await stopAndSaveRecording({ broadcastStop: true, silent: false })
      return
    }
    if (callStatusRef.current !== 'connected') return
    const type = callTypeRef.current || 'audio'
    const myAllowed = type === 'video' ? myAllowVideoRef.current : myAllowVoiceRef.current
    if (!myAllowed) {
      setCallError(`Turn on Allow ${type === 'video' ? 'Video' : 'Voice'} Recording in Settings first.`)
      setTimeout(() => setCallError(null), 4000)
      return
    }
    const perm = remoteRecordPermRef.current
    const peerAllowed = type === 'video' ? perm.allowVideo : perm.allowVoice
    if (!peerAllowed) {
      const peerLabel = remoteUserRef.current?.display_name || 'The other person'
      setCallError(`${peerLabel} has ${type === 'video' ? 'video' : 'voice'} call recording turned off in Settings.`)
      setTimeout(() => setCallError(null), 4500)
      return
    }

    try {
      const activeLocal = isScreenSharingRef.current && screenStreamRef.current
        ? screenStreamRef.current
        : localStreamRef.current
      const rec = createCallRecorder({
        callType: type,
        localStream: activeLocal,
        remoteStream: remoteStreamRef.current,
        remoteLabel: remoteUserRef.current?.display_name || 'Caller',
      })
      recorderRef.current = rec
      recordingMetaRef.current = {
        userId: user?.id,
        peerId: remoteUserRef.current?.id || null,
        peerName: remoteUserRef.current?.display_name || 'Unknown',
        peerAvatar: remoteUserRef.current?.avatar_url || null,
        conversationId: conversationIdRef.current || null,
        callType: type,
      }
      setIsRecording(true)
      setRecordingDuration(0)
      clearInterval(recordingTimerRef.current)
      recordingTimerRef.current = setInterval(() => setRecordingDuration(d => d + 1), 1000)
      broadcast(SIGNAL.RECORD_STATE, { active: true })
    } catch (err) {
      setCallError(err?.message || 'Could not start recording.')
      setTimeout(() => setCallError(null), 4000)
    }
  }, [user])

  const endCall = useCallback(async (sendSignal = true) => {
    stopSounds()
    if (recorderRef.current) {
      await stopAndSaveRecording({ broadcastStop: sendSignal, silent: false })
    }
    if (sendSignal) {
      broadcast(SIGNAL.HANGUP, {})
      const status = callStartTimeRef.current ? 'completed' : 'missed'
      await saveCallRecord(status)
    }
    setCallStatus('ended')
    scheduleClearCallState(1200)
  }, [user])

  const toggleMute = useCallback(() => {
    if (!localStreamRef.current) return
    localStreamRef.current.getAudioTracks().forEach(t => { t.enabled = !t.enabled })
    setIsMuted(p => !p)
  }, [])

  const toggleVideo = useCallback(() => {
    if (!localStreamRef.current) return
    const nextOff = !isVideoOffRef.current
    if (!isScreenSharingRef.current) {
      localStreamRef.current.getVideoTracks().forEach(t => { t.enabled = !nextOff })
      broadcast(SIGNAL.VIDEO_STATE, { off: nextOff })
    }
    setIsVideoOff(nextOff)
  }, [user])

  // ─── Listen for incoming ring (subscribed once per user session) ──
  useEffect(() => {
    if (!user?.id) return
    const ch = supabase.channel(`user-call:${user.id}`, {
      config: { broadcast: { self: false } }
    })
      .on('broadcast', { event: SIGNAL.RING }, async (msg) => {
        const { from, caller_name, caller_avatar, type, conv_id } = msg.payload || {}
        if (!from || from === user.id) return

        // If already in a call, reply BUSY on that call's signaling channel
        if (callStatusRef.current) {
          const busyCh = supabase.channel(`call:${conv_id}`, {
            config: { broadcast: { self: false } }
          })
          await new Promise((resolve) => {
            const t = setTimeout(resolve, 1500)
            busyCh.subscribe((s) => { if (s === 'SUBSCRIBED') { clearTimeout(t); resolve() } })
          })
          await busyCh.send({ type: 'broadcast', event: SIGNAL.BUSY, payload: { from: user.id } })
          setTimeout(() => supabase.removeChannel(busyCh), 1500)
          return
        }

        const normalizedType = type === 'voice' ? 'audio' : (type || 'audio')

        callMetaRef.current = {
          callerId: from,
          receiverId: user.id,
          convId: conv_id,
          type: normalizedType,
        }

        const callerObj = applyContactOverrideToUser(user.id, {
          id: from,
          display_name: caller_name,
          avatar_url: caller_avatar,
        })

        setRemoteUser(callerObj)
        setCallType(normalizedType)
        setConversationId(conv_id)
        setCallStatus('incoming')
        playRinging()
        notifyIncomingCall({
          userId: user.id,
          profileNotifsEnabled: profile?.notifications_enabled ?? true,
          callerName: callerObj.display_name,
          callerAvatar: callerObj.avatar_url,
          callType: normalizedType,
          conversationId: conv_id,
        })

        await subscribeSignaling(conv_id)
        broadcast(SIGNAL.READY, {})
      })
      .subscribe()

    return () => supabase.removeChannel(ch)
  }, [user?.id])

  useEffect(() => () => clearCallState(), [])

  return (
    <CallContext.Provider value={{
      callStatus, callType, remoteUser, conversationId,
      localStream, screenStream, remoteStream,
      isMuted, isVideoOff, isScreenSharing,
      remoteScreenSharing, remoteVideoOff, facingMode,
      callDuration, callError, callNotice,
      isRecording, recordingDuration, remoteIsRecording,
      canRecordCurrentCall, myRecordingAllowed, remoteRecordingAllowed,
      startCall, acceptCall, rejectCall, endCall,
      toggleMute, toggleVideo, toggleScreenShare, switchCamera, toggleRecording,
    }}>
      {children}
    </CallContext.Provider>
  )
}

export const useCall = () => useContext(CallContext)
