import { useEffect, useRef, useState } from 'react'
import {
  Phone,
  PhoneOff,
  Mic,
  MicOff,
  Video,
  VideoOff,
  MonitorUp,
  MonitorOff,
  Maximize2,
  Minimize2,
  SwitchCamera,
  Lock,
  Scan,
  Disc,
  Square,
} from 'lucide-react'
import { useCall } from '../../context/CallContext'
import Avatar from '../ui/Avatar'

function formatDuration(seconds) {
  const m = Math.floor(seconds / 60).toString().padStart(2, '0')
  const s = (seconds % 60).toString().padStart(2, '0')
  return `${m}:${s}`
}

export default function CallModal() {
  const {
    callStatus,
    callType,
    remoteUser,
    callDuration,
    callError,
    callNotice,
    localStream,
    screenStream,
    remoteStream,
    isMuted,
    isVideoOff,
    isScreenSharing,
    remoteScreenSharing,
    remoteVideoOff,
    facingMode,
    isRecording,
    recordingDuration,
    remoteIsRecording,
    myRecordingAllowed,
    remoteRecordingAllowed,
    acceptCall,
    rejectCall,
    endCall,
    toggleMute,
    toggleVideo,
    toggleScreenShare,
    switchCamera,
    toggleRecording,
  } = useCall()

  const containerRef = useRef(null)
  const mainVideoRef = useRef(null)
  const pipVideoRef = useRef(null)
  const remoteAudioRef = useRef(null)

  const [isFullscreen, setIsFullscreen] = useState(false)
  const [swapped, setSwapped] = useState(false)
  // Auto-fit ('contain') during screen shares so text/code is never cropped; user can toggle anytime
  const [manualFit, setManualFit] = useState(null)

  const isVideo = callType === 'video'
  const isIncoming = callStatus === 'incoming'
  const isConnected = callStatus === 'connected'
  const isConnecting = callStatus === 'connecting'
  const isOutgoing = callStatus === 'outgoing'

  const activeLocalStream = isScreenSharing && screenStream ? screenStream : localStream
  const showMainAsLocal = isVideo && (!remoteStream || !isConnected || swapped)

  const mainStream = showMainAsLocal ? activeLocalStream : remoteStream
  const pipStream = isConnected && remoteStream
    ? (swapped ? remoteStream : activeLocalStream)
    : null

  const mainIsScreen = showMainAsLocal ? isScreenSharing : remoteScreenSharing
  const pipIsScreen = swapped ? remoteScreenSharing : isScreenSharing

  const mainMirrored = showMainAsLocal && !isScreenSharing && facingMode === 'user'
  const pipMirrored = !swapped && !isScreenSharing && facingMode === 'user'

  const mainFitMode = manualFit || (mainIsScreen ? 'contain' : 'cover')

  // Sync browser fullscreen state
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement))
    }
    document.addEventListener('fullscreenchange', onFsChange)
    return () => document.removeEventListener('fullscreenchange', onFsChange)
  }, [])

  // Reset layout prefs when call ends or changes
  useEffect(() => {
    if (!callStatus) {
      setSwapped(false)
      setManualFit(null)
      if (document.fullscreenElement) {
        document.exitFullscreen?.().catch(() => {})
      }
    }
  }, [callStatus])

  // Always auto-fit uncropped when screen share starts/stops
  useEffect(() => {
    setManualFit(null)
  }, [remoteScreenSharing, isScreenSharing])

  // Attach streams cleanly whenever refs or streams update
  useEffect(() => {
    if (isVideo && mainVideoRef.current && mainStream) {
      if (mainVideoRef.current.srcObject !== mainStream) {
        mainVideoRef.current.srcObject = mainStream
      }
      mainVideoRef.current.play?.().catch(() => {})
    }
  }, [isVideo, mainStream, showMainAsLocal])

  useEffect(() => {
    if (isVideo && pipVideoRef.current && pipStream) {
      if (pipVideoRef.current.srcObject !== pipStream) {
        pipVideoRef.current.srcObject = pipStream
      }
      pipVideoRef.current.play?.().catch(() => {})
    }
  }, [isVideo, pipStream, swapped])

  // Audio playback: always play remote audio separately on voice calls,
  // and ALSO ensure remote audio plays when remote stream is docked in PiP during a swapped video call
  const needsSeparateAudio = Boolean(remoteStream && (!isVideo || (swapped && pipStream === remoteStream)))
  useEffect(() => {
    if (needsSeparateAudio && remoteAudioRef.current && remoteStream) {
      if (remoteAudioRef.current.srcObject !== remoteStream) {
        remoteAudioRef.current.srcObject = remoteStream
      }
      remoteAudioRef.current.play?.().catch(() => {})
    }
  }, [needsSeparateAudio, remoteStream])

  async function toggleFullscreen() {
    try {
      if (!document.fullscreenElement) {
        await containerRef.current?.requestFullscreen?.()
      } else {
        await document.exitFullscreen?.()
      }
    } catch {
      // Fullscreen may be restricted in some embedded frames or mobile browsers
    }
  }

  if (!callStatus || !remoteUser) return null

  const showCenterCard = !isVideo || !isConnected || !remoteStream || (!showMainAsLocal && remoteVideoOff && !remoteScreenSharing)

  return (
    <div ref={containerRef} className="call-modal-overlay">
      {/* Remote audio output (voice calls + swapped PiP video calls) */}
      {needsSeparateAudio && (
        <audio ref={remoteAudioRef} autoPlay playsInline style={{ display: 'none' }} />
      )}

      {/* Full-screen main video stage (100% opacity, never dimmed during active call) */}
      {isVideo && mainStream && (
        <video
          ref={mainVideoRef}
          autoPlay
          playsInline
          muted={showMainAsLocal}
          className={`call-stage-video fit-${mainFitMode}${mainMirrored ? ' mirrored' : ''}`}
        />
      )}

      {/* Soft dark scrim only when showing the center avatar/ringing card */}
      {showCenterCard && <div className="call-video-scrim" />}

      {/* WhatsApp-style top header during video calls */}
      {isVideo && (isConnected || isOutgoing || isConnecting) && (
        <div className="call-topbar">
          <div className="call-topbar-info">
            <div className="call-topbar-name">{remoteUser?.display_name}</div>
            <div className="call-topbar-meta">
              <Lock size={12} />
              <span>
                {isOutgoing && 'Calling...'}
                {isConnecting && 'Connecting...'}
                {isConnected && formatDuration(callDuration)}
              </span>
            </div>
          </div>
          <div className="call-topbar-actions">
            {isConnected && remoteStream && (
              <button
                type="button"
                className={`call-icon-chip${mainFitMode === 'contain' ? ' active' : ''}`}
                onClick={() => setManualFit(prev => {
                  const cur = prev || (mainIsScreen ? 'contain' : 'cover')
                  return cur === 'contain' ? 'cover' : 'contain'
                })}
                title={mainFitMode === 'contain' ? 'Fill screen' : 'Fit full frame'}
                aria-label={mainFitMode === 'contain' ? 'Fill screen' : 'Fit full frame'}
              >
                <Scan size={17} />
              </button>
            )}
            <button
              type="button"
              className="call-icon-chip"
              onClick={toggleFullscreen}
              title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
            >
              {isFullscreen ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
            </button>
          </div>
        </div>
      )}

      {/* Live recording indicator banner (shown to both participants for transparency) */}
      {isConnected && (isRecording || remoteIsRecording) && (
        <div className="call-rec-banner">
          <span className="call-rec-dot" />
          <span>
            {isRecording
              ? `REC ${formatDuration(recordingDuration)}`
              : `${remoteUser?.display_name || 'User'} is recording`}
          </span>
        </div>
      )}

      {/* Live screen share status badge */}
      {isVideo && (isScreenSharing || remoteScreenSharing) && isConnected && (
        <div
          className="call-share-banner"
          style={(isRecording || remoteIsRecording) ? { top: 112 } : undefined}
        >
          <MonitorUp size={14} />
          <span>
            {isScreenSharing
              ? 'You are sharing your screen'
              : `${remoteUser?.display_name || 'User'} is sharing their screen`}
          </span>
          {isScreenSharing && (
            <button
              type="button"
              className="call-share-stop-btn"
              onClick={toggleScreenShare}
            >
              Stop
            </button>
          )}
        </div>
      )}

      {/* Center user card for voice calls, ringing states, or when remote camera is off */}
      {showCenterCard && (
        <div className="call-center-content">
          <div className="call-avatar-wrap">
            <Avatar src={remoteUser?.avatar_url} name={remoteUser?.display_name} size={22} />
            {isIncoming && <div className="call-ring-pulse" />}
          </div>
          <div className="call-user-name">{remoteUser?.display_name}</div>
          <div className="call-status-text">
            {isIncoming && (isVideo ? 'Incoming video call...' : 'Incoming voice call...')}
            {isOutgoing && 'Calling...'}
            {isConnecting && 'Connecting...'}
            {isConnected && (remoteVideoOff && isVideo ? `${formatDuration(callDuration)} · Camera off` : formatDuration(callDuration))}
            {callStatus === 'ended' && 'Call ended'}
          </div>
        </div>
      )}

      {/* Floating PiP corner video (tap to swap with main screen!) */}
      {isVideo && isConnected && remoteStream && (
        <div
          className="call-pip-wrap"
          onClick={() => setSwapped(s => !s)}
          title="Tap to swap view"
        >
          {(!swapped && isVideoOff && !isScreenSharing) || (swapped && remoteVideoOff && !remoteScreenSharing) ? (
            <div className="call-pip-fallback">
              <VideoOff size={20} />
              <span>{swapped ? remoteUser?.display_name : 'Camera off'}</span>
            </div>
          ) : pipStream ? (
            <video
              ref={pipVideoRef}
              autoPlay
              playsInline
              muted={!swapped}
              className={`call-pip-video${pipIsScreen ? ' fit-contain' : ''}${pipMirrored ? ' mirrored' : ''}`}
            />
          ) : null}
          <span className="call-pip-label">
            {swapped
              ? (remoteScreenSharing ? 'Screen' : remoteUser?.display_name)
              : (isScreenSharing ? 'Your screen' : 'You')}
          </span>
        </div>
      )}

      {/* Inline error / saved toast */}
      {callError && (
        <div className="call-error-toast">{callError}</div>
      )}
      {!callError && callNotice && (
        <div className="call-notice-toast">{callNotice}</div>
      )}

      {/* Floating WhatsApp-style controls bar */}
      <div className="call-controls-bar">
        {(isConnected || isOutgoing || isConnecting) && (
          <button
            type="button"
            className={`call-btn${isMuted ? ' call-btn-active' : ''}`}
            onClick={toggleMute}
            title={isMuted ? 'Unmute' : 'Mute'}
            aria-label={isMuted ? 'Unmute' : 'Mute'}
          >
            {isMuted ? <MicOff size={22} /> : <Mic size={22} />}
          </button>
        )}

        {isVideo && (isConnected || isOutgoing || isConnecting) && (
          <button
            type="button"
            className={`call-btn${isVideoOff ? ' call-btn-active' : ''}`}
            onClick={toggleVideo}
            title={isVideoOff ? 'Turn camera on' : 'Turn camera off'}
            aria-label={isVideoOff ? 'Turn camera on' : 'Turn camera off'}
          >
            {isVideoOff ? <VideoOff size={22} /> : <Video size={22} />}
          </button>
        )}

        {isVideo && isConnected && (
          <button
            type="button"
            className={`call-btn${isScreenSharing ? ' call-btn-share-active' : ''}`}
            onClick={toggleScreenShare}
            title={isScreenSharing ? 'Stop sharing screen' : 'Share screen'}
            aria-label={isScreenSharing ? 'Stop sharing screen' : 'Share screen'}
          >
            {isScreenSharing ? <MonitorOff size={22} /> : <MonitorUp size={22} />}
          </button>
        )}

        {isConnected && myRecordingAllowed && (
          <button
            type="button"
            className={`call-btn${isRecording ? ' call-btn-rec-active' : (!remoteRecordingAllowed ? ' call-btn-rec-locked' : '')}`}
            onClick={toggleRecording}
            title={isRecording ? 'Stop & save recording' : (remoteRecordingAllowed ? 'Record call on this device' : 'Other person has recording off')}
            aria-label={isRecording ? 'Stop & save recording' : 'Record call'}
          >
            {isRecording ? <Square size={18} fill="currentColor" /> : <Disc size={22} />}
          </button>
        )}

        {isVideo && (isConnected || isOutgoing) && !isScreenSharing && (
          <button
            type="button"
            className="call-btn"
            onClick={switchCamera}
            title="Flip camera"
            aria-label="Flip camera"
          >
            <SwitchCamera size={22} />
          </button>
        )}

        {isIncoming && (
          <button
            type="button"
            className="call-btn call-btn-accept"
            onClick={acceptCall}
            title="Accept"
            aria-label="Accept"
          >
            {isVideo ? <Video size={22} /> : <Phone size={22} />}
          </button>
        )}

        <button
          type="button"
          className="call-btn call-btn-end"
          onClick={() => (isIncoming ? rejectCall() : endCall())}
          title={isIncoming ? 'Decline' : 'End call'}
          aria-label={isIncoming ? 'Decline' : 'End call'}
        >
          <PhoneOff size={22} />
        </button>
      </div>
    </div>
  )
}