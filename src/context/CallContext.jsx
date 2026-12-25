import { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from './AuthContext'
import { createPeerConnection, getLocalStream, addTracksToConnection, stopStream, SIGNAL } from '../lib/webrtc'

const CallContext = createContext({})

export function CallProvider({ children }) {
  const { user, profile } = useAuth()

  const [callStatus, setCallStatus] = useState(null)
  const [callType, setCallType] = useState(null)
  const [remoteUser, setRemoteUser] = useState(null)
  const [conversationId, setConversationId] = useState(null)
  const [localStream, setLocalStream] = useState(null)
  const [remoteStream, setRemoteStream] = useState(null)
  const [isMuted, setIsMuted] = useState(false)
  const [isVideoOff, setIsVideoOff] = useState(false)
  const [callDuration, setCallDuration] = useState(0)
  const [callError, setCallError] = useState(null)

  const pcRef = useRef(null)
  const channelRef = useRef(null)
  const durationTimerRef = useRef(null)
  const endCallTimerRef = useRef(null)
  const localStreamRef = useRef(null)
  const dialingAudioRef = useRef(null)
  const ringAudioRef = useRef(null)
  const pendingOfferRef = useRef(null)
  const iceCandidatesQueueRef = useRef([])
  const readyResolverRef = useRef(null)
  const callStatusRef = useRef(null)
  callStatusRef.current = callStatus

  // Call tracking refs
  const callStartTimeRef = useRef(null)
  const callMetaRef = useRef(null) // { callerId, receiverId, convId, type }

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
  }

  // ─── Save call to DB (caller only, prevents duplicate rows) ──
  async function saveCallRecord(status) {
    const meta = callMetaRef.current
    if (!meta) return
    callMetaRef.current = null // clear immediately so concurrent calls cannot double-insert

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
    if (endCallTimerRef.current) {
      clearTimeout(endCallTimerRef.current)
      endCallTimerRef.current = null
    }
    if (readyResolverRef.current) {
      readyResolverRef.current()
      readyResolverRef.current = null
    }
    stopSounds()
    stopStream(localStreamRef.current)
    localStreamRef.current = null
    pendingOfferRef.current = null
    iceCandidatesQueueRef.current = []
    callMetaRef.current = null
    callStartTimeRef.current = null
    if (pcRef.current) { pcRef.current.close(); pcRef.current = null }
    if (channelRef.current) { supabase.removeChannel(channelRef.current); channelRef.current = null }
    clearInterval(durationTimerRef.current)
    durationTimerRef.current = null
    setLocalStream(null)
    setRemoteStream(null)
    setCallStatus(null)
    setCallType(null)
    setRemoteUser(null)
    setConversationId(null)
    setIsMuted(false)
    setIsVideoOff(false)
    setCallDuration(0)
    setCallError(null)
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
      const stream = e.streams?.[0]
      if (stream) setRemoteStream(stream)
    }

    pc.onicecandidate = (e) => {
      if (e.candidate) broadcast(SIGNAL.ICE, { candidate: e.candidate })
    }

    const handleConnected = () => {
      stopSounds()
      setCallStatus('connected')
      startDurationTimer()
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

    const { stream, error } = await getLocalStream({ video: type === 'video', audio: true })
    if (error) {
      stopSounds()
      await saveCallRecord('failed')
      setCallError('Microphone access denied')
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

    const { stream, error } = await getLocalStream({ video: type === 'video', audio: true })
    if (error) {
      broadcast(SIGNAL.REJECT, {})
      setCallError('Microphone access denied')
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

  const endCall = useCallback(async (sendSignal = true) => {
    stopSounds()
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
    localStreamRef.current.getVideoTracks().forEach(t => { t.enabled = !t.enabled })
    setIsVideoOff(p => !p)
  }, [])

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

        setRemoteUser({ id: from, display_name: caller_name, avatar_url: caller_avatar })
        setCallType(normalizedType)
        setConversationId(conv_id)
        setCallStatus('incoming')
        playRinging()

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
      localStream, remoteStream,
      isMuted, isVideoOff, callDuration, callError,
      startCall, acceptCall, rejectCall, endCall,
      toggleMute, toggleVideo,
    }}>
      {children}
    </CallContext.Provider>
  )
}

export const useCall = () => useContext(CallContext)
