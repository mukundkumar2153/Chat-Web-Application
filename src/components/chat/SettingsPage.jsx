import { useState, useRef, useEffect } from 'react'
import {
  ArrowLeft, Camera, Bell, Lock, Shield, UserX, LogOut, Trash2,
  ChevronRight, Eye, ShieldCheck, AlertTriangle, KeyRound,
  Monitor, MessageSquare, Video, Keyboard, HelpCircle, Key,
  Mic, VideoIcon, Smartphone, QrCode, Cloud, Upload, Download, Plus, CheckCircle, RefreshCw, Volume2
} from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useChat } from '../../context/ChatContext'
import { supabase } from '../../lib/supabase'
import { fingerprint, clearPrivateKey } from '../../lib/crypto'
import { isAppLockEnabled } from '../../lib/appLock'
import Avatar from '../ui/Avatar'
import PassphraseSetupModal from './PassphraseSetupModal'
import QRLinkModal from './QRLinkModal'
import AppLockSetupModal from './AppLockSetupModal'
import ConfirmDialog from './ConfirmDialog'
import { FaqView, ContactUsView, PrivacyPolicyView } from './HelpViews'
import { fetchKeyBackupFromSupabase } from '../../lib/keyBackup'
import { fetchLinkedDevices, revokeLinkedDevice, detectBrowserDeviceName } from '../../lib/qrLinking'
import { getLocalRecordingPref, setLocalRecordingPref } from '../../lib/callRecordingStore'
import CallRecordingsList from './CallRecordingsList'
import {
  isNotificationsEnabled,
  setNotificationsEnabled,
  isSoundEnabled,
  setSoundEnabled,
  getNotificationPermission,
  requestNotificationPermission,
  sendTestNotification,
} from '../../lib/notifications'
import {
  signInWithGoogleDrive,
  getGoogleAccessToken,
  signOutGoogleDrive,
  initGoogleAuth,
  getGoogleUser,
  uploadChatBackupToDrive,
  downloadChatBackupFromDrive,
  findDriveBackupFile,
  deleteDriveBackupFile,
} from '../../lib/googleDrive'
import GoogleSignInButton from '../ui/GoogleSignInButton'

function Toggle({ on, onToggle }) {
  return (
    <div className={`toggle ${on ? 'on' : ''}`} onClick={onToggle} style={{ cursor: 'pointer' }}>
      <div className="toggle-thumb" />
    </div>
  )
}

function SettingRow({ icon, label, sub, right, onClick, danger }) {
  return (
    <div className="settings-row" onClick={onClick} style={{ cursor: onClick ? 'pointer' : 'default' }}>
      <div className="settings-row-left">
        <div className="settings-row-icon" style={danger ? { color: 'var(--danger)' } : {}}>{icon}</div>
        <div>
          <div className="settings-row-label" style={danger ? { color: 'var(--danger)' } : {}}>{label}</div>
          {sub && <div className="settings-row-sub">{sub}</div>}
        </div>
      </div>
      {right}
    </div>
  )
}

export default function SettingsPage({ onBack, initialSection = null }) {
  const { user, profile, updateProfile, signOut, encryptionStatus, resetEncryptionKeys } = useAuth()
  const { messages, conversations, reinitializeAllConversationKeys } = useChat()
  const [section, setSection] = useState(initialSection)
  const [helpSubPage, setHelpSubPage] = useState(null) // null | 'faq' | 'contact' | 'privacy'
  const [resetting, setResetting] = useState(false)
  const [editName, setEditName] = useState(false)
  const [editStatus, setEditStatus] = useState(false)
  const [displayName, setDisplayName] = useState(profile?.display_name || '')
  const [statusText, setStatusText] = useState(profile?.status_text || '')
  const [saving, setSaving] = useState(false)
  const fileRef = useRef()

  const [showPassphraseModal, setShowPassphraseModal] = useState(false)
  const [showQRLinkModal, setShowQRLinkModal] = useState(false)
  const [qrLinkInitialMode, setQrLinkInitialMode] = useState('code')
  const [showAppLockModal, setShowAppLockModal] = useState(false)

  useEffect(() => {
    if (initialSection) setSection(initialSection)
  }, [initialSection])
  const [appLockOn, setAppLockOn] = useState(() => isAppLockEnabled())
  const [showBlockedUsers, setShowBlockedUsers] = useState(false)
  const [blockedUsersList, setBlockedUsersList] = useState([])
  const [loadingBlocked, setLoadingBlocked] = useState(false)
  const [unlinkDeviceId, setUnlinkDeviceId] = useState(null)
  const [showDeleteAccountConfirm, setShowDeleteAccountConfirm] = useState(false)
  const [deletingAccount, setDeletingAccount] = useState(false)
  const [accountNotice, setAccountNotice] = useState('')
  const [avatarError, setAvatarError] = useState('')
  const [hasKeyBackup, setHasKeyBackup] = useState(false)
  const [linkedDevices, setLinkedDevices] = useState([])
  const [loadingDevices, setLoadingDevices] = useState(false)

  // Google Drive Chat Backup state (token kept strictly in memory via googleAuth.js)
  const [gdriveToken, setGdriveToken] = useState(() => getGoogleAccessToken())
  const [gdriveUser, setGdriveUser] = useState(() => getGoogleUser())
  const [gdriveStatus, setGdriveStatus] = useState('')
  const [gdriveError, setGdriveError] = useState('')
  const [gdriveLoading, setGdriveLoading] = useState(false)
  const [gdriveChecking, setGdriveChecking] = useState(false)
  const [gdriveBackupMeta, setGdriveBackupMeta] = useState(null)
  const [gdriveFreq, setGdriveFreq] = useState(() => localStorage.getItem('wavechat_gdrive_freq') || 'manual')
  const [needsLegacyPassphrase, setNeedsLegacyPassphrase] = useState(false)
  const [legacyPassphrase, setLegacyPassphrase] = useState('')
  const [showOverwriteBackupConfirm, setShowOverwriteBackupConfirm] = useState(false)
  const [showDeleteBackupConfirm, setShowDeleteBackupConfirm] = useState(false)

  useEffect(() => {
    const unsubscribe = initGoogleAuth(
      (signedInUser, accessToken) => {
        setGdriveUser(signedInUser)
        setGdriveToken(accessToken)
      },
      () => {
        setGdriveToken(null)
        setGdriveUser(null)
        setGdriveBackupMeta(null)
      }
    )
    return unsubscribe
  }, [])

  useEffect(() => {
    if (user?.id) {
      fetchKeyBackupFromSupabase(user.id).then(b => setHasKeyBackup(!!b)).catch(() => {})
      loadDevices()
    }
  }, [user])

  useEffect(() => {
    if (!gdriveToken) return
    let active = true
    setGdriveChecking(true)
    setGdriveError('')
    findDriveBackupFile()
      .then(meta => {
        if (active) setGdriveBackupMeta(meta)
      })
      .catch(err => {
        if (!active) return
        if (err?.code === 401) {
          setGdriveToken(null)
          setGdriveBackupMeta(null)
        }
        setGdriveError(err.message || 'Could not check Google Drive.')
      })
      .finally(() => {
        if (active) setGdriveChecking(false)
      })
    return () => { active = false }
  }, [gdriveToken])

  async function loadDevices() {
    if (!user?.id) return
    setLoadingDevices(true)
    try {
      const devs = await fetchLinkedDevices(user.id)
      setLinkedDevices(devs)
    } catch (e) { console.error(e) }
    finally { setLoadingDevices(false) }
  }

  async function loadBlockedUsers() {
    if (!user?.id) return
    setLoadingBlocked(true)
    const { data: rows } = await supabase
      .from('blocked_users')
      .select('id, blocked_id')
      .eq('blocker_id', user.id)
    const blockedIds = (rows || []).map(r => r.blocked_id).filter(Boolean)
    if (blockedIds.length === 0) {
      setBlockedUsersList([])
      setLoadingBlocked(false)
      return
    }
    const { data: profs } = await supabase
      .from('profiles')
      .select('id, display_name, avatar_url')
      .in('id', blockedIds)
    const map = Object.fromEntries((profs || []).map(p => [p.id, p]))
    setBlockedUsersList(blockedIds.map(id => map[id] || { id, display_name: 'Unknown user' }))
    setLoadingBlocked(false)
  }

  async function handleUnblockUser(blockedId) {
    const { error } = await supabase
      .from('blocked_users')
      .delete()
      .eq('blocker_id', user.id)
      .eq('blocked_id', blockedId)
    if (!error) {
      setBlockedUsersList(prev => prev.filter(u => u.id !== blockedId))
    }
  }

  async function confirmUnlinkDevice() {
    if (!unlinkDeviceId) return
    try {
      await revokeLinkedDevice(user.id, unlinkDeviceId)
      setUnlinkDeviceId(null)
      loadDevices()
      setAccountNotice('Device unlinked. For full revocation if a device was lost, reset your encryption key.')
    } catch (e) {
      setAccountNotice('Could not unlink device: ' + (e.message || 'error'))
      setUnlinkDeviceId(null)
    }
  }

  async function confirmDeleteAccount() {
    if (!user?.id) return
    setDeletingAccount(true)
    try {
      await supabase.from('conversation_members').delete().eq('user_id', user.id)
      await supabase.from('linked_devices').delete().eq('user_id', user.id)
      await supabase.from('encrypted_key_backups').delete().eq('user_id', user.id)
      await supabase.from('blocked_users').delete().or(`blocker_id.eq.${user.id},blocked_id.eq.${user.id}`)
      await supabase.from('profiles').delete().eq('id', user.id)
      clearPrivateKey(user.id)
      setShowDeleteAccountConfirm(false)
      await signOut()
    } catch (e) {
      setAccountNotice('Could not delete account data: ' + (e.message || 'error'))
      setShowDeleteAccountConfirm(false)
    } finally {
      setDeletingAccount(false)
    }
  }

  async function handleGoogleDriveConnect() {
    setGdriveError('')
    setGdriveStatus('')
    setGdriveLoading(true)
    try {
      const result = await signInWithGoogleDrive()
      setGdriveUser(result.user)
      setGdriveToken(result.accessToken)
      setNeedsLegacyPassphrase(false)
      setGdriveStatus('Google account connected! Ready to back up.')
    } catch (err) {
      setGdriveError(err?.code === 'auth/popup-closed-by-user'
        ? 'Sign-in was cancelled. Please try again.'
        : 'Could not connect Google Drive. Please allow pop-ups and try again.')
    } finally {
      setGdriveLoading(false)
    }
  }

  async function handleGoogleDriveDisconnect() {
    try {
      await signOutGoogleDrive()
    } catch {
      // ignore sign-out error
    }
    setGdriveToken(null)
    setGdriveUser(null)
    setGdriveBackupMeta(null)
    setNeedsLegacyPassphrase(false)
    setLegacyPassphrase('')
    setGdriveError('')
    setGdriveStatus('Google account disconnected.')
  }

  function handleBackupButtonClick() {
    if (!gdriveToken) {
      handleGoogleDriveConnect()
      return
    }
    if (gdriveBackupMeta) {
      setShowOverwriteBackupConfirm(true)
      return
    }
    executeBackupToDrive()
  }

  async function executeBackupToDrive() {
    setShowOverwriteBackupConfirm(false)
    setGdriveLoading(true)
    setGdriveError('')
    setGdriveStatus('Preparing backup...')
    try {
      const res = await uploadChatBackupToDrive({
        userId: user.id,
        existingFile: gdriveBackupMeta || null,
        onProgress: setGdriveStatus,
      })
      setGdriveBackupMeta(res)
      setGdriveStatus(`Backup complete! ${res.messageCount} messages across ${res.conversationCount} chats saved to Google Drive.`)
    } catch (err) {
      if (err?.code === 401) {
        setGdriveToken(null)
        setGdriveBackupMeta(null)
      }
      setGdriveStatus('')
      setGdriveError(err.message || 'Backup failed.')
    } finally {
      setGdriveLoading(false)
    }
  }

  async function handleRestoreFromDrive() {
    setGdriveLoading(true)
    setGdriveError('')
    setGdriveStatus('Restoring backup from Google Drive...')
    try {
      const data = await downloadChatBackupFromDrive({
        userId: user.id,
        passphrase: legacyPassphrase.trim() || undefined,
        onProgress: setGdriveStatus,
      })
      setNeedsLegacyPassphrase(false)
      setLegacyPassphrase('')
      setGdriveStatus(`Restored ${data.messageCount} messages across ${data.conversationCount} chats!`)
      if (data.keyRestored) {
        window.location.reload()
      }
    } catch (err) {
      if (err?.code === 401) {
        setGdriveToken(null)
        setGdriveBackupMeta(null)
      }
      if (err?.needsPassphrase) {
        setNeedsLegacyPassphrase(true)
      }
      setGdriveStatus('')
      setGdriveError(err.message || 'Restore failed.')
    } finally {
      setGdriveLoading(false)
    }
  }

  async function confirmDeleteDriveBackup() {
    if (!gdriveBackupMeta?.id) return
    setGdriveLoading(true)
    setGdriveError('')
    try {
      await deleteDriveBackupFile(gdriveBackupMeta.id)
      setGdriveBackupMeta(null)
      setNeedsLegacyPassphrase(false)
      setShowDeleteBackupConfirm(false)
      setGdriveStatus('Google Drive backup deleted.')
    } catch (err) {
      if (err?.code === 401) {
        setGdriveToken(null)
      }
      setShowDeleteBackupConfirm(false)
      setGdriveError(err.message || 'Could not delete backup.')
    } finally {
      setGdriveLoading(false)
    }
  }

  const [notifs, setNotifs] = useState(() => isNotificationsEnabled(user?.id, profile?.notifications_enabled ?? true))
  const [notifSound, setNotifSound] = useState(() => isSoundEnabled(user?.id))
  const [notifPerm, setNotifPerm] = useState(() => getNotificationPermission())
  const [notifTestNotice, setNotifTestNotice] = useState('')
  const [privacyLastSeen, setPrivacyLastSeen] = useState(profile?.privacy_last_seen || 'everyone')
  const [privacyPhoto, setPrivacyPhoto] = useState(profile?.privacy_profile_photo || 'everyone')
  const [allowVoiceRec, setAllowVoiceRec] = useState(() => getLocalRecordingPref(user?.id, 'audio', profile?.allow_voice_recording ?? false))
  const [allowVideoRec, setAllowVideoRec] = useState(() => getLocalRecordingPref(user?.id, 'video', profile?.allow_video_recording ?? false))
  const [currentTheme, setCurrentTheme] = useState(() => localStorage.getItem('wavechat_theme') || 'default')
  const [readReceipts, setReadReceipts] = useState(() => localStorage.getItem('wavechat_read_receipts') !== 'false')
  const [tickColor, setTickColor] = useState(() => localStorage.getItem('wavechat_tick_color') || '#00a884')
  const [currentWallpaper, setCurrentWallpaper] = useState(() => localStorage.getItem('wavechat_wallpaper') || 'none')

  function applyTheme(themeId) {
    setCurrentTheme(themeId)
    localStorage.setItem('wavechat_theme', themeId)
    document.documentElement.setAttribute('data-theme', themeId)
  }

  function applyWallpaper(wpId) {
    setCurrentWallpaper(wpId)
    localStorage.setItem('wavechat_wallpaper', wpId)
    document.documentElement.setAttribute('data-wallpaper', wpId)
  }

  async function saveField(field, value) {
    setSaving(true)
    await updateProfile({ [field]: value })
    setSaving(false)
  }

  async function handleAvatarChange(e) {
    const file = e.target.files[0]
    e.target.value = ''
    if (!file) return
    setAvatarError('')
    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']
    const ext = (file.name.split('.').pop() || '').toLowerCase()
    const allowedExts = ['jpg', 'jpeg', 'png', 'webp', 'gif']
    if (!allowedTypes.includes(file.type) || !allowedExts.includes(ext)) {
      setAvatarError('Please choose a JPG, PNG, WebP, or GIF image.')
      return
    }
    if (file.size > 5 * 1024 * 1024) {
      setAvatarError('Profile photo must be smaller than 5 MB.')
      return
    }
    const path = `avatars/${user.id}.${ext}`
    const { error } = await supabase.storage.from('avatars').upload(path, file, { upsert: true, contentType: file.type })
    if (error) {
      setAvatarError(error.message || 'Could not upload profile photo.')
      return
    }
    const { data: { publicUrl } } = supabase.storage.from('avatars').getPublicUrl(path)
    await updateProfile({ avatar_url: `${publicUrl}?t=${Date.now()}` })
  }

  const categories = [
    { id: 'general', icon: <Monitor size={20} />, label: 'General', sub: 'Startup and close' },
    { id: 'account', icon: <Key size={20} />, label: 'Account', sub: 'Security, encryption, passphrase backup' },
    { id: 'devices', icon: <Smartphone size={20} />, label: 'Linked Devices', sub: 'Multi-device pairing & QR' },
    { id: 'privacy', icon: <Shield size={20} />, label: 'Privacy', sub: 'Blocked contacts, recording, app lock' },
    { id: 'chats', icon: <MessageSquare size={20} />, label: 'Chats', sub: 'Theme, Google Drive backup' },
    { id: 'voice', icon: <Video size={20} />, label: 'Video & voice', sub: 'Camera, microphone & speakers' },
    { id: 'notifications', icon: <Bell size={20} />, label: 'Notifications', sub: 'Message notifications' },
    { id: 'keyboard', icon: <Keyboard size={20} />, label: 'Keyboard shortcuts', sub: 'Quick actions' },
    { id: 'help', icon: <HelpCircle size={20} />, label: 'Help and feedback', sub: 'Help centre, contact us, privacy policy' },
  ]

  const helpTitleMap = { faq: 'FAQ', contact: 'Contact Us', privacy: 'Privacy Policy' }

  const settingsModals = (
    <>
      {showPassphraseModal && (
        <PassphraseSetupModal
          userId={user?.id}
          onClose={() => setShowPassphraseModal(false)}
          onComplete={() => setHasKeyBackup(true)}
        />
      )}
      {showQRLinkModal && (
        <QRLinkModal
          user={user}
          profile={profile}
          initialMode={qrLinkInitialMode}
          onClose={() => setShowQRLinkModal(false)}
        />
      )}
      {showAppLockModal && (
        <AppLockSetupModal
          onClose={() => {
            setShowAppLockModal(false)
            setAppLockOn(isAppLockEnabled())
          }}
        />
      )}
      {unlinkDeviceId && (
        <ConfirmDialog
          title="Unlink Device?"
          message="This removes the device from your linked devices list. If the device was lost or stolen, reset your encryption key afterwards so it cannot decrypt new messages."
          confirmLabel="Unlink"
          danger
          onConfirm={confirmUnlinkDevice}
          onCancel={() => setUnlinkDeviceId(null)}
        />
      )}
      {showDeleteAccountConfirm && (
        <ConfirmDialog
          title="Delete Account Data?"
          message="This permanently removes your profile, memberships, linked devices, and encrypted key backup, then signs you out."
          confirmLabel="Delete Account"
          danger
          loading={deletingAccount}
          onConfirm={confirmDeleteAccount}
          onCancel={() => setShowDeleteAccountConfirm(false)}
        />
      )}
      {showOverwriteBackupConfirm && (
        <ConfirmDialog
          title="Replace Google Drive Backup?"
          message={`Your existing backup${gdriveBackupMeta?.modifiedTime ? ` from ${new Date(gdriveBackupMeta.modifiedTime).toLocaleString()}` : ''} will be overwritten with your latest chats.`}
          confirmLabel="Back Up & Replace"
          loading={gdriveLoading}
          onConfirm={executeBackupToDrive}
          onCancel={() => setShowOverwriteBackupConfirm(false)}
        />
      )}
      {showDeleteBackupConfirm && (
        <ConfirmDialog
          title="Delete Drive Backup?"
          message="This permanently deletes your WaveChat backup file from Google Drive. Your current messages in WaveChat will not be affected."
          confirmLabel="Delete Backup"
          danger
          loading={gdriveLoading}
          onConfirm={confirmDeleteDriveBackup}
          onCancel={() => setShowDeleteBackupConfirm(false)}
        />
      )}
    </>
  )

  // ── Sub-section render ─────────────────────────────────────────
  if (section) {
    return (
      <div className="settings-page">
        <div className="settings-header">
          <button
            className="icon-btn"
            onClick={() => {
              if (section === 'help' && helpSubPage) setHelpSubPage(null)
              else { setHelpSubPage(null); setSection(null) }
            }}
          >
            <ArrowLeft size={20} />
          </button>
          <div className="settings-header-title">
            {section === 'help' && helpSubPage
              ? helpTitleMap[helpSubPage]
              : (categories.find(c => c.id === section)?.label || section)}
          </div>
        </div>
        <div
          className="settings-body"
          style={section === 'help' && helpSubPage === 'privacy' ? { maxWidth: 780 } : undefined}
        >
          {avatarError && (
            <div style={{ marginBottom: 12, padding: '8px 12px', borderRadius: 8, background: 'rgba(239,68,68,0.12)', color: 'var(--danger)', fontSize: 12 }}>
              {avatarError}
            </div>
          )}
          {accountNotice && (
            <div style={{ marginBottom: 12, padding: '8px 12px', borderRadius: 8, background: 'var(--bg-elevated)', border: '1px solid var(--border)', color: 'var(--text-secondary)', fontSize: 12 }}>
              {accountNotice}
            </div>
          )}

          {/* ── ACCOUNT ── */}
          {section === 'account' && (
            <>
              <div className="settings-section">
                <div className="settings-section-title">Profile</div>
                {/* Avatar */}
                <div style={{ display: 'flex', justifyContent: 'center', padding: '20px 0 8px' }}>
                  <div style={{ position: 'relative' }}>
                    <Avatar src={profile?.avatar_url} name={profile?.display_name} size={16} />
                    <div onClick={() => fileRef.current?.click()} style={{
                      position: 'absolute', bottom: 0, right: 0,
                      width: 32, height: 32, borderRadius: '50%',
                      background: 'var(--accent)', display: 'flex',
                      alignItems: 'center', justifyContent: 'center',
                      cursor: 'pointer', border: '2px solid var(--bg-surface)'
                    }}>
                      <Camera size={15} color="white" />
                    </div>
                    <input ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={handleAvatarChange} />
                  </div>
                </div>
                {/* Name */}
                <div className="settings-row">
                  <div className="settings-row-left">
                    <div className="settings-row-icon"><UserX size={16} /></div>
                    <div style={{ flex: 1 }}>
                      <div className="settings-row-label">Name</div>
                      {editName ? (
                        <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                          <input className="form-input" value={displayName} onChange={e => setDisplayName(e.target.value)} autoFocus style={{ flex: 1, padding: '5px 8px', fontSize: 13 }} />
                          <button className="btn-primary" style={{ width: 'auto', padding: '5px 12px', fontSize: 12 }} onClick={() => { saveField('display_name', displayName); setEditName(false) }}>Save</button>
                        </div>
                      ) : (
                        <div className="settings-row-sub" style={{ cursor: 'pointer' }} onClick={() => setEditName(true)}>{profile?.display_name}</div>
                      )}
                    </div>
                  </div>
                </div>
                {/* Status */}
                <div className="settings-row">
                  <div className="settings-row-left">
                    <div className="settings-row-icon"><MessageSquare size={16} /></div>
                    <div style={{ flex: 1 }}>
                      <div className="settings-row-label">About</div>
                      {editStatus ? (
                        <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                          <input className="form-input" value={statusText} onChange={e => setStatusText(e.target.value)} autoFocus style={{ flex: 1, padding: '5px 8px', fontSize: 13 }} />
                          <button className="btn-primary" style={{ width: 'auto', padding: '5px 12px', fontSize: 12 }} onClick={() => { saveField('status_text', statusText); setEditStatus(false) }}>Save</button>
                        </div>
                      ) : (
                        <div className="settings-row-sub" style={{ cursor: 'pointer' }} onClick={() => setEditStatus(true)}>{profile?.status_text || 'Add status...'}</div>
                      )}
                    </div>
                  </div>
                </div>
                <div className="settings-row" style={{ cursor: 'default' }}>
                  <div className="settings-row-left">
                    <div className="settings-row-icon"><Key size={16} /></div>
                    <div>
                      <div className="settings-row-label">Email</div>
                      <div className="settings-row-sub">{user?.email}</div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Encryption */}
              <div className="settings-section">
                <div className="settings-section-title">Encryption</div>
                <div className="settings-row" style={{ cursor: 'default' }}>
                  <div className="settings-row-left">
                    <div className="settings-row-icon" style={{ color: encryptionStatus === 'ready' ? 'var(--online)' : 'var(--warning)' }}>
                      {encryptionStatus === 'ready' ? <ShieldCheck size={16} /> : <AlertTriangle size={16} />}
                    </div>
                    <div>
                      <div className="settings-row-label">{encryptionStatus === 'ready' ? 'E2E Encryption active' : 'Encryption key missing'}</div>
                      <div className="settings-row-sub">{encryptionStatus === 'ready' ? 'Messages encrypted before leaving device' : 'Reset keys to start fresh on this device'}</div>
                    </div>
                  </div>
                </div>
                {encryptionStatus === 'ready' && profile?.public_key && (
                  <div className="settings-row" style={{ cursor: 'default' }}>
                    <div className="settings-row-left">
                      <div className="settings-row-icon"><KeyRound size={16} /></div>
                      <div>
                        <div className="settings-row-label">Security code</div>
                        <div className="settings-row-sub" style={{ fontFamily: 'monospace' }}>{fingerprint(profile.public_key)}</div>
                      </div>
                    </div>
                  </div>
                )}
                {encryptionStatus === 'missing-local-key' && (
                  <div className="settings-row" onClick={async () => {
                    if (resetting) return
                    setResetting(true)
                    setAccountNotice('')
                    const res = await resetEncryptionKeys()
                    if (res?.error) {
                      setAccountNotice('Could not reset encryption key: ' + (res.error.message || 'error'))
                    } else {
                      const rotRes = await reinitializeAllConversationKeys()
                      if (rotRes?.error) {
                        setAccountNotice(rotRes.error.message || 'Could not update chat encryption keys.')
                      } else {
                        setAccountNotice('Encryption keys reset and all chats updated.')
                      }
                    }
                    setResetting(false)
                  }}>
                    <div className="settings-row-left">
                      <div className="settings-row-icon" style={{ color: 'var(--danger)' }}><KeyRound size={16} /></div>
                      <div>
                        <div className="settings-row-label" style={{ color: 'var(--danger)' }}>Reset encryption keys</div>
                        <div className="settings-row-sub">Old chats will be unreadable</div>
                      </div>
                    </div>
                    {resetting && <div className="spinner" style={{ width: 16, height: 16 }} />}
                  </div>
                )}
                {/* Encrypted Key Backup */}
                <div className="settings-row" onClick={() => setShowPassphraseModal(true)} style={{ cursor: 'pointer' }}>
                  <div className="settings-row-left">
                    <div className="settings-row-icon" style={{ color: 'var(--accent)' }}><Key size={16} /></div>
                    <div>
                      <div className="settings-row-label">12-Word Recovery Passphrase</div>
                      <div className="settings-row-sub">
                        {hasKeyBackup ? '✓ Encrypted backup saved to cloud' : 'Create 12-word recovery backup'}
                      </div>
                    </div>
                  </div>
                  <ChevronRight size={16} color="var(--text-muted)" />
                </div>
              </div>

              {/* Danger zone */}
              <div className="settings-section">
                <div className="settings-section-title">Account</div>
                <SettingRow icon={<LogOut size={16} />} label="Log Out" danger onClick={signOut} />
                <SettingRow
                  icon={<Trash2 size={16} />}
                  label="Delete Account"
                  sub="Permanently delete your account and data"
                  danger
                  onClick={() => setShowDeleteAccountConfirm(true)}
                />
              </div>
            </>
          )}

          {/* ── LINKED DEVICES ── */}
          {section === 'devices' && (
            <>
              <div className="settings-section">
                <div className="settings-section-title">This Browser</div>
                <div className="settings-row" style={{ cursor: 'default' }}>
                  <div className="settings-row-left">
                    <div className="settings-row-icon" style={{ color: 'var(--online)' }}><Monitor size={18} /></div>
                    <div>
                      <div className="settings-row-label" style={{ fontWeight: 600 }}>{detectBrowserDeviceName()}</div>
                      <div className="settings-row-sub">
                        {user?.email ? `Signed in as ${user.email}` : 'Active primary session'}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="settings-section">
                <div className="settings-section-title">Switch Browser / Pair Device</div>
                <div
                  className="settings-row"
                  onClick={() => { setQrLinkInitialMode('code'); setShowQRLinkModal(true) }}
                  style={{ cursor: 'pointer' }}
                >
                  <div className="settings-row-left">
                    <div className="settings-row-icon" style={{ color: 'var(--accent)' }}><KeyRound size={18} /></div>
                    <div>
                      <div className="settings-row-label" style={{ fontWeight: 600 }}>Link via 8-Char Browser Code</div>
                      <div className="settings-row-sub">Easiest way to move to Chrome, Edge, Firefox, or Brave</div>
                    </div>
                  </div>
                  <ChevronRight size={16} color="var(--text-muted)" />
                </div>
                <div
                  className="settings-row"
                  onClick={() => { setQrLinkInitialMode('qr'); setShowQRLinkModal(true) }}
                  style={{ cursor: 'pointer' }}
                >
                  <div className="settings-row-left">
                    <div className="settings-row-icon" style={{ color: 'var(--accent)' }}><QrCode size={18} /></div>
                    <div>
                      <div className="settings-row-label" style={{ fontWeight: 600 }}>Link via QR Code</div>
                      <div className="settings-row-sub">Scan QR code to pair another phone or browser</div>
                    </div>
                  </div>
                  <ChevronRight size={16} color="var(--text-muted)" />
                </div>
              </div>

              <div className="settings-section">
                <div className="settings-section-title">Linked Devices</div>
                {loadingDevices ? (
                  <div style={{ padding: 16, fontSize: 13, color: 'var(--text-muted)' }}>Loading devices...</div>
                ) : linkedDevices.length === 0 ? (
                  <div style={{ padding: 16, fontSize: 13, color: 'var(--text-muted)' }}>
                    No secondary devices linked yet.
                  </div>
                ) : (
                  linkedDevices.map(dev => (
                    <div key={dev.id} className="settings-row" style={{ cursor: 'default' }}>
                      <div className="settings-row-left">
                        <div className="settings-row-icon"><Smartphone size={16} /></div>
                        <div>
                          <div className="settings-row-label">{dev.device_name}</div>
                          <div className="settings-row-sub">Linked: {new Date(dev.linked_at).toLocaleDateString()}</div>
                        </div>
                      </div>
                      <button
                        onClick={() => setUnlinkDeviceId(dev.device_id)}
                        style={{
                          background: 'none', border: 'none', color: 'var(--danger)',
                          fontSize: 12, fontWeight: 600, cursor: 'pointer'
                        }}
                      >
                        Unlink
                      </button>
                    </div>
                  ))
                )}
              </div>
            </>
          )}

          {/* ── PRIVACY ── */}
          {section === 'privacy' && (
            <>
              <div className="settings-section">
                <div className="settings-section-title">Who can see my info</div>
                <div className="settings-row">
                  <div className="settings-row-left">
                    <div className="settings-row-icon"><Eye size={16} /></div>
                    <div>
                      <div className="settings-row-label">Last Seen</div>
                      <div className="settings-row-sub">Who can see when you were last online</div>
                    </div>
                  </div>
                  <select value={privacyLastSeen}
                    onChange={e => { setPrivacyLastSeen(e.target.value); saveField('privacy_last_seen', e.target.value) }}
                    style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)', color: 'var(--text-primary)', borderRadius: 'var(--radius-sm)', padding: '4px 8px', fontSize: 13 }}>
                    <option value="everyone">Everyone</option>
                    <option value="contacts">Contacts</option>
                    <option value="nobody">Nobody</option>
                  </select>
                </div>
                <div className="settings-row">
                  <div className="settings-row-left">
                    <div className="settings-row-icon"><Camera size={16} /></div>
                    <div>
                      <div className="settings-row-label">Profile Photo</div>
                      <div className="settings-row-sub">Who can see your profile picture</div>
                    </div>
                  </div>
                  <select value={privacyPhoto}
                    onChange={e => { setPrivacyPhoto(e.target.value); saveField('privacy_profile_photo', e.target.value) }}
                    style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)', color: 'var(--text-primary)', borderRadius: 'var(--radius-sm)', padding: '4px 8px', fontSize: 13 }}>
                    <option value="everyone">Everyone</option>
                    <option value="contacts">Contacts</option>
                    <option value="nobody">Nobody</option>
                  </select>
                </div>
              </div>

              {/* Recording Permissions */}
              <div className="settings-section">
                <div className="settings-section-title">Call Recording (On-Device)</div>
                <div className="settings-row">
                  <div className="settings-row-left">
                    <div className="settings-row-icon"><Mic size={16} /></div>
                    <div>
                      <div className="settings-row-label">Allow Voice Recording</div>
                      <div className="settings-row-sub">Enable recording on voice calls (saved privately on this device)</div>
                    </div>
                  </div>
                  <Toggle on={allowVoiceRec} onToggle={() => {
                    const val = !allowVoiceRec
                    setAllowVoiceRec(val)
                    setLocalRecordingPref(user?.id, 'audio', val)
                    saveField('allow_voice_recording', val)
                  }} />
                </div>
                <div className="settings-row">
                  <div className="settings-row-left">
                    <div className="settings-row-icon"><VideoIcon size={16} /></div>
                    <div>
                      <div className="settings-row-label">Allow Video Recording</div>
                      <div className="settings-row-sub">Enable recording on video calls (saved privately on this device)</div>
                    </div>
                  </div>
                  <Toggle on={allowVideoRec} onToggle={() => {
                    const val = !allowVideoRec
                    setAllowVideoRec(val)
                    setLocalRecordingPref(user?.id, 'video', val)
                    saveField('allow_video_recording', val)
                  }} />
                </div>
                <div className="settings-row" style={{ cursor: 'pointer' }} onClick={() => setSection('voice')}>
                  <div className="settings-row-left">
                    <div className="settings-row-icon"><Download size={16} /></div>
                    <div>
                      <div className="settings-row-label">Saved Call Recordings</div>
                      <div className="settings-row-sub">Play, download or delete recordings stored on this device</div>
                    </div>
                  </div>
                  <ChevronRight size={16} color="var(--text-muted)" />
                </div>
              </div>

              {/* App Lock */}
              <div className="settings-section">
                <div className="settings-section-title">App Lock</div>
                <div className="settings-row" style={{ cursor: 'pointer' }} onClick={() => setShowAppLockModal(true)}>
                  <div className="settings-row-left">
                    <div className="settings-row-icon"><Lock size={16} /></div>
                    <div>
                      <div className="settings-row-label">PIN Lock</div>
                      <div className="settings-row-sub">{appLockOn ? '🔒 App lock is enabled' : 'App lock is disabled'}</div>
                    </div>
                  </div>
                  <ChevronRight size={16} color="var(--text-muted)" />
                </div>
              </div>

              <div className="settings-section">
                <SettingRow
                  icon={<UserX size={16} />}
                  label="Blocked Users"
                  sub="Manage blocked contacts"
                  onClick={() => {
                    const next = !showBlockedUsers
                    setShowBlockedUsers(next)
                    if (next) loadBlockedUsers()
                  }}
                  right={<ChevronRight size={16} color="var(--text-muted)" style={{ transform: showBlockedUsers ? 'rotate(90deg)' : 'none', transition: 'transform 0.2s' }} />}
                />
                {showBlockedUsers && (
                  <div style={{ padding: '0 16px 14px' }}>
                    {loadingBlocked ? (
                      <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '6px 0' }}>Loading blocked users...</div>
                    ) : blockedUsersList.length === 0 ? (
                      <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '6px 0' }}>You haven&apos;t blocked anyone.</div>
                    ) : (
                      blockedUsersList.map(b => (
                        <div key={b.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 0', borderTop: '1px solid var(--border)' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                            <Avatar src={b.avatar_url} name={b.display_name} size={8} />
                            <span style={{ fontSize: 13 }}>{b.display_name}</span>
                          </div>
                          <button
                            onClick={() => handleUnblockUser(b.id)}
                            style={{ background: 'none', border: 'none', color: 'var(--accent)', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
                          >
                            Unblock
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            </>
          )}

          {/* ── NOTIFICATIONS ── */}
          {section === 'notifications' && (
            <div className="settings-section">
              <div className="settings-section-title">Notifications</div>
              <div
                className="settings-row"
                onClick={() => {
                  const val = !notifs
                  setNotifs(val)
                  setNotificationsEnabled(user?.id, val)
                  saveField('notifications_enabled', val)
                }}
              >
                <div className="settings-row-left">
                  <div className="settings-row-icon"><Bell size={16} /></div>
                  <div>
                    <div className="settings-row-label">Message &amp; Call Alerts</div>
                    <div className="settings-row-sub">Show alerts for incoming messages &amp; calls</div>
                  </div>
                </div>
                <Toggle
                  on={notifs}
                  onToggle={() => {
                    const val = !notifs
                    setNotifs(val)
                    setNotificationsEnabled(user?.id, val)
                    saveField('notifications_enabled', val)
                  }}
                />
              </div>

              <div
                className="settings-row"
                onClick={() => {
                  const val = !notifSound
                  setNotifSound(val)
                  setSoundEnabled(user?.id, val)
                }}
              >
                <div className="settings-row-left">
                  <div className="settings-row-icon"><Volume2 size={16} /></div>
                  <div>
                    <div className="settings-row-label">Message Sound</div>
                    <div className="settings-row-sub">Play chime when a message arrives</div>
                  </div>
                </div>
                <Toggle
                  on={notifSound}
                  onToggle={() => {
                    const val = !notifSound
                    setNotifSound(val)
                    setSoundEnabled(user?.id, val)
                  }}
                />
              </div>

              <div className="settings-row" style={{ cursor: 'default' }}>
                <div className="settings-row-left">
                  <div className="settings-row-icon"><Smartphone size={16} /></div>
                  <div>
                    <div className="settings-row-label">Browser / System Alerts</div>
                    <div className="settings-row-sub">
                      {notifPerm === 'granted' && 'Allowed — alerts show even in background'}
                      {notifPerm === 'denied' && 'Blocked — enable in browser site settings'}
                      {notifPerm === 'default' && 'Not enabled yet — tap Enable for system alerts'}
                      {notifPerm === 'unsupported' && 'Not supported in this browser (in-app alerts still work)'}
                    </div>
                  </div>
                </div>
                {notifPerm === 'default' && (
                  <button
                    type="button"
                    className="btn-primary"
                    style={{ width: 'auto', padding: '7px 14px', fontSize: 12, marginTop: 0, flexShrink: 0 }}
                    onClick={async () => {
                      const res = await requestNotificationPermission()
                      setNotifPerm(res)
                      if (res === 'granted') {
                        setNotifTestNotice('System notifications enabled!')
                        setTimeout(() => setNotifTestNotice(''), 3500)
                      }
                    }}
                  >
                    Enable
                  </button>
                )}
                {notifPerm === 'granted' && (
                  <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--online)', flexShrink: 0 }}>On</span>
                )}
                {notifPerm === 'denied' && (
                  <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--danger)', flexShrink: 0 }}>Blocked</span>
                )}
              </div>

              <div style={{ padding: '12px 16px 6px', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}
                  onClick={() => {
                    const systemSent = sendTestNotification(profile?.display_name || 'you')
                    setNotifTestNotice(
                      systemSent
                        ? 'Test notification sent (in-app + browser)!'
                        : 'In-app test alert sent! Enable browser alerts for background popups.'
                    )
                    setTimeout(() => setNotifTestNotice(''), 4000)
                  }}
                >
                  <Bell size={15} />
                  Send test notification
                </button>
                {notifTestNotice && (
                  <div style={{ fontSize: 12, color: 'var(--online)', textAlign: 'center' }}>
                    {notifTestNotice}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ── VIDEO & VOICE ── */}
          {section === 'voice' && (
            <>
              <div className="settings-section">
                <div className="settings-section-title">Camera & Microphone</div>
                <div className="settings-row" style={{ cursor: 'default' }}>
                  <div className="settings-row-left">
                    <div className="settings-row-icon"><Mic size={16} /></div>
                    <div>
                      <div className="settings-row-label">Microphone</div>
                      <div className="settings-row-sub">Used for voice and video calls</div>
                    </div>
                  </div>
                </div>
                <div className="settings-row" style={{ cursor: 'default' }}>
                  <div className="settings-row-left">
                    <div className="settings-row-icon"><VideoIcon size={16} /></div>
                    <div>
                      <div className="settings-row-label">Camera</div>
                      <div className="settings-row-sub">Used for video calls</div>
                    </div>
                  </div>
                </div>
                <div style={{ padding: '12px 16px', fontSize: 12, color: 'var(--text-muted)' }}>
                  Allow microphone and camera access in browser settings for calls to work.
                </div>
              </div>

              <div className="settings-section">
                <div className="settings-section-title">Saved Call Recordings</div>
                <div className="settings-row">
                  <div className="settings-row-left">
                    <div className="settings-row-icon"><Mic size={16} /></div>
                    <div>
                      <div className="settings-row-label">Voice Call Recording</div>
                      <div className="settings-row-sub">{allowVoiceRec ? 'Enabled — saved on this device' : 'Off'}</div>
                    </div>
                  </div>
                  <Toggle on={allowVoiceRec} onToggle={() => {
                    const val = !allowVoiceRec
                    setAllowVoiceRec(val)
                    setLocalRecordingPref(user?.id, 'audio', val)
                    saveField('allow_voice_recording', val)
                  }} />
                </div>
                <div className="settings-row">
                  <div className="settings-row-left">
                    <div className="settings-row-icon"><VideoIcon size={16} /></div>
                    <div>
                      <div className="settings-row-label">Video Call Recording</div>
                      <div className="settings-row-sub">{allowVideoRec ? 'Enabled — saved on this device' : 'Off'}</div>
                    </div>
                  </div>
                  <Toggle on={allowVideoRec} onToggle={() => {
                    const val = !allowVideoRec
                    setAllowVideoRec(val)
                    setLocalRecordingPref(user?.id, 'video', val)
                    saveField('allow_video_recording', val)
                  }} />
                </div>
                <div style={{ padding: '4px 12px 12px' }}>
                  <CallRecordingsList userId={user?.id} compact />
                </div>
              </div>
            </>
          )}

          {/* ── KEYBOARD SHORTCUTS ── */}
          {section === 'keyboard' && (
            <div className="settings-section">
              <div className="settings-section-title">Keyboard Shortcuts</div>
              {[
                ['Ctrl + N', 'New chat'],
                ['Ctrl + G', 'New group'],
                ['Ctrl + F', 'Search conversations'],
                ['Ctrl + /', 'Search in current chat'],
                ['Ctrl + ,', 'Open Settings'],
                ['Ctrl + Shift + M', 'Mark all as read'],
                ['Ctrl + Backspace', 'Delete message'],
                ['Ctrl + R', 'Reply to message'],
                ['Ctrl + E', 'React with emoji'],
                ['Ctrl + D', 'Star / unstar message'],
                ['Alt + ↑', 'Previous conversation'],
                ['Alt + ↓', 'Next conversation'],
                ['Esc', 'Close panel / cancel'],
                ['Enter', 'Send message'],
                ['Shift + Enter', 'New line in message'],
                ['Ctrl + Enter', 'Send (alternative)'],
              ].map(([key, action]) => (
                <div key={key} className="settings-row" style={{ cursor: 'default' }}>
                  <div className="settings-row-left">
                    <div>
                      <div className="settings-row-label">{action}</div>
                    </div>
                  </div>
                  <kbd style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 4, padding: '3px 8px', fontSize: 12, fontFamily: 'monospace', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>{key}</kbd>
                </div>
              ))}
            </div>
          )}

          {/* ── HELP ── */}
          {section === 'help' && !helpSubPage && (
            <div className="settings-section">
              <div className="settings-section-title">Help & Support</div>
              <SettingRow
                icon={<HelpCircle size={16} />}
                label="FAQ"
                sub="18 frequently asked questions & interactive search"
                right={<ChevronRight size={16} color="var(--text-muted)" />}
                onClick={() => setHelpSubPage('faq')}
              />
              <SettingRow
                icon={<MessageSquare size={16} />}
                label="Contact Us"
                sub="Send feedback or report issues via Gmail"
                right={<ChevronRight size={16} color="var(--text-muted)" />}
                onClick={() => setHelpSubPage('contact')}
              />
              <SettingRow
                icon={<Shield size={16} />}
                label="Privacy Policy"
                sub="14-section security architecture & privacy policy"
                right={<ChevronRight size={16} color="var(--text-muted)" />}
                onClick={() => setHelpSubPage('privacy')}
              />
              <div style={{ padding: '20px 16px', textAlign: 'center', fontSize: 12, color: 'var(--text-muted)' }}>
                WaveChat v2.0.0<br />Built with ❤️ using React + Supabase
              </div>
            </div>
          )}

          {section === 'help' && helpSubPage === 'faq' && (
            <FaqView onOpenContact={() => setHelpSubPage('contact')} />
          )}

          {section === 'help' && helpSubPage === 'contact' && (
            <ContactUsView user={user} profile={profile} encryptionStatus={encryptionStatus} />
          )}

          {section === 'help' && helpSubPage === 'privacy' && (
            <PrivacyPolicyView onOpenContact={() => setHelpSubPage('contact')} />
          )}

          {/* ── GENERAL & THEMES ── */}
          {section === 'general' && (
            <>
              <div className="settings-section">
                <div className="settings-section-title">App Theme</div>
                <div style={{ padding: '0 16px 16px' }}>
                  <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 12 }}>
                    Select your preferred color theme
                  </div>
                  <div className="theme-picker-grid">
                    {[
                      { id: 'default', name: 'Dark Indigo', base: '#0D0E1A', accent: '#7C5CFC' },
                      { id: 'emerald', name: 'WhatsApp Dark', base: '#0B141A', accent: '#00A884' },
                      { id: 'cyberpunk', name: 'Cyber Neon', base: '#07070E', accent: '#00E5FF' },
                      { id: 'amoled', name: 'Midnight OLED', base: '#000000', accent: '#2979FF' },
                      { id: 'nord', name: 'Nordic Frost', base: '#2E3440', accent: '#88C0D0' },
                      { id: 'light', name: 'Clean Light', base: '#F0F2F5', accent: '#0066FF' },
                      { id: 'rose', name: 'Rose Blush', base: '#1A0D14', accent: '#E85D75' },
                      { id: 'forest', name: 'Forest Green', base: '#0D1A14', accent: '#2E7D32' },
                      { id: 'ocean', name: 'Ocean Blue', base: '#0D161A', accent: '#0288D1' },
                      { id: 'sunset', name: 'Sunset Orange', base: '#1A120D', accent: '#F57C00' },
                      { id: 'grape', name: 'Grape Purple', base: '#150D1A', accent: '#8E24AA' },
                      { id: 'slate', name: 'Slate Grey', base: '#1E242B', accent: '#607D8B' },
                    ].map(t => (
                      <div
                        key={t.id}
                        className={`theme-card ${currentTheme === t.id ? 'active' : ''}`}
                        onClick={() => applyTheme(t.id)}
                      >
                        <div className="theme-preview-dots">
                          <div className="theme-dot" style={{ background: t.base }} />
                          <div className="theme-dot" style={{ background: t.accent }} />
                        </div>
                        <span className="theme-card-name">{t.name}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="settings-section">
                <div className="settings-section-title">Chat Wallpaper</div>
                <div style={{ padding: '0 16px 16px' }}>
                  <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 12 }}>
                    Background pattern in chat windows
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
                    {[
                      { id: 'none', label: 'None' },
                      { id: 'dots', label: 'Subtle Dots' },
                      { id: 'grid', label: 'Grid Lines' },
                      { id: 'waves', label: 'Wave Pattern' },
                      { id: 'gradient', label: 'Soft Gradient' },
                      { id: 'topaz', label: 'Dark Topaz' },
                    ].map(wp => (
                      <button
                        key={wp.id}
                        onClick={() => applyWallpaper(wp.id)}
                        style={{
                          padding: '10px 8px', borderRadius: 8,
                          border: currentWallpaper === wp.id ? '2px solid var(--accent)' : '1px solid var(--border)',
                          background: currentWallpaper === wp.id ? 'var(--accent-dim)' : 'var(--bg-elevated)',
                          color: currentWallpaper === wp.id ? 'var(--accent)' : 'var(--text-primary)',
                          fontWeight: 600, fontSize: 12, cursor: 'pointer'
                        }}
                      >
                        {wp.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </>
          )}

          {/* ── CHATS: THEME, READ RECEIPTS & GOOGLE DRIVE BACKUP ── */}
          {section === 'chats' && (
            <>
              <div className="settings-section">
                <div className="settings-section-title">App Theme</div>
                <div style={{ padding: '0 16px 12px' }}>
                  <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 12 }}>
                    Select your preferred color theme
                  </div>
                  <div className="theme-picker-grid">
                    {[
                      { id: 'default', name: 'Dark Indigo', base: '#0D0E1A', accent: '#7C5CFC' },
                      { id: 'emerald', name: 'WhatsApp Dark', base: '#0B141A', accent: '#00A884' },
                      { id: 'cyberpunk', name: 'Cyber Neon', base: '#07070E', accent: '#00E5FF' },
                      { id: 'amoled', name: 'Midnight OLED', base: '#000000', accent: '#2979FF' },
                      { id: 'nord', name: 'Nordic Frost', base: '#2E3440', accent: '#88C0D0' },
                      { id: 'light', name: 'Clean Light', base: '#F0F2F5', accent: '#0066FF' },
                    ].map(t => (
                      <div
                        key={t.id}
                        className={`theme-card ${currentTheme === t.id ? 'active' : ''}`}
                        onClick={() => applyTheme(t.id)}
                      >
                        <div className="theme-preview-dots">
                          <div className="theme-dot" style={{ background: t.base }} />
                          <div className="theme-dot" style={{ background: t.accent }} />
                        </div>
                        <span className="theme-card-name">{t.name}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
              <div className="settings-section">
                <div className="settings-section-title">Read Receipts & Ticks</div>
                <div className="settings-row" onClick={() => {
                  const val = !readReceipts
                  setReadReceipts(val)
                  localStorage.setItem('wavechat_read_receipts', val ? 'true' : 'false')
                  window.dispatchEvent(new Event('wavechat-settings-change'))
                }}>
                  <div className="settings-row-left">
                    <div className="settings-row-icon" style={{ color: tickColor }}>✓✓</div>
                    <div>
                      <div className="settings-row-label">Read Receipts</div>
                      <div className="settings-row-sub">Show when you've read messages (double ticks)</div>
                    </div>
                  </div>
                  <Toggle on={readReceipts} onToggle={() => {
                    const val = !readReceipts
                    setReadReceipts(val)
                    localStorage.setItem('wavechat_read_receipts', val ? 'true' : 'false')
                    window.dispatchEvent(new Event('wavechat-settings-change'))
                  }} />
                </div>

                {readReceipts && (
                  <div className="settings-row" style={{ cursor: 'default' }}>
                    <div className="settings-row-left">
                      <div className="settings-row-icon" style={{ color: tickColor }}>🎨</div>
                      <div>
                        <div className="settings-row-label">Read Tick Color</div>
                        <div className="settings-row-sub">Select double tick color when read</div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      {['#00a884', '#7C5CFC', '#2979FF', '#e85d75', '#ff6f00', '#4caf50', '#00E5FF', '#FFD700'].map(c => (
                        <div
                          key={c}
                          onClick={() => {
                            setTickColor(c)
                            localStorage.setItem('wavechat_tick_color', c)
                            window.dispatchEvent(new Event('wavechat-settings-change'))
                          }}
                          style={{
                            width: 22, height: 22, borderRadius: '50%',
                            background: c,
                            cursor: 'pointer',
                            border: tickColor === c ? '2px solid white' : '2px solid transparent',
                            boxShadow: tickColor === c ? '0 0 0 1px var(--accent)' : 'none',
                            transition: 'box-shadow 0.15s',
                          }}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </div>
              <div className="settings-section">
                <div className="settings-section-title">Chat Backup</div>
                <div style={{ padding: '12px 16px 16px' }}>
                  {/* Last Backup Summary (WhatsApp style) */}
                  <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start', marginBottom: 16 }}>
                    <div style={{
                      width: 40, height: 40, borderRadius: '50%',
                      background: 'rgba(0, 168, 132, 0.14)',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      flexShrink: 0,
                    }}>
                      <Cloud size={20} color="#00a884" />
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 2 }}>
                        Last Backup
                      </div>
                      {!gdriveToken ? (
                        <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.5 }}>
                          Connect your Google account to save and restore your WaveChat chats in your private Google Drive app folder.
                        </div>
                      ) : gdriveChecking ? (
                        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                          Checking Google Drive...
                        </div>
                      ) : gdriveBackupMeta?.modifiedTime ? (
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                          <div>Google Drive: {new Date(gdriveBackupMeta.modifiedTime).toLocaleString()}</div>
                          <div>
                            {gdriveBackupMeta.appProperties?.messageCount
                              ? `${gdriveBackupMeta.appProperties.messageCount} messages`
                              : gdriveBackupMeta.name === 'wavechat_backup.enc'
                                ? 'Older encrypted backup'
                                : 'Backup saved'}
                            {gdriveBackupMeta.appProperties?.conversationCount
                              ? ` · ${gdriveBackupMeta.appProperties.conversationCount} chats`
                              : ''}
                            {gdriveBackupMeta.size
                              ? ` · ${Math.max(1, Math.round(Number(gdriveBackupMeta.size) / 1024))} KB`
                              : ''}
                          </div>
                        </div>
                      ) : (
                        <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.5 }}>
                          No backup found yet in this Google Drive account.
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Primary Action Button (WhatsApp style single button) */}
                  <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 16 }}>
                    {gdriveToken ? (
                      <>
                        <button
                          type="button"
                          onClick={handleBackupButtonClick}
                          disabled={gdriveLoading}
                          style={{
                            background: '#00a884',
                            color: '#ffffff',
                            border: 'none',
                            borderRadius: 20,
                            padding: '10px 24px',
                            fontSize: 13,
                            fontWeight: 600,
                            letterSpacing: '0.4px',
                            cursor: gdriveLoading ? 'not-allowed' : 'pointer',
                            opacity: gdriveLoading ? 0.65 : 1,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 8,
                          }}
                        >
                          <Upload size={15} />
                          {gdriveLoading ? 'BACKING UP...' : 'BACK UP'}
                        </button>
                        {gdriveBackupMeta && (
                          <button
                            type="button"
                            onClick={handleRestoreFromDrive}
                            disabled={gdriveLoading}
                            className="secondary-btn"
                            style={{
                              borderRadius: 20,
                              padding: '9px 18px',
                              fontSize: 13,
                              fontWeight: 500,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 6,
                            }}
                          >
                            <Download size={14} />
                            Restore
                          </button>
                        )}
                      </>
                    ) : (
                      <GoogleSignInButton
                        onClick={handleGoogleDriveConnect}
                        disabled={gdriveLoading}
                        label={gdriveLoading ? 'Connecting...' : 'Sign in with Google'}
                      />
                    )}
                  </div>

                  {/* Optional legacy passphrase prompt — only shown if restoring an older v2 encrypted backup */}
                  {needsLegacyPassphrase && (
                    <div style={{ marginBottom: 14, padding: 12, borderRadius: 10, background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}>
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 8 }}>
                        Your saved backup uses the older recovery passphrase format. Enter it once to restore:
                      </div>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <input
                          type="password"
                          className="form-input"
                          placeholder="Enter old 12-word passphrase"
                          value={legacyPassphrase}
                          onChange={e => setLegacyPassphrase(e.target.value)}
                          style={{ fontSize: 12, padding: '7px 10px', flex: 1 }}
                        />
                        <button
                          type="button"
                          onClick={handleRestoreFromDrive}
                          disabled={gdriveLoading || !legacyPassphrase.trim()}
                          className="primary-btn"
                          style={{ width: 'auto', fontSize: 12, padding: '7px 14px' }}
                        >
                          Unlock
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Google Account & Frequency Rows (WhatsApp style) */}
                  <div style={{ borderTop: '1px solid var(--border)', margin: '4px -16px 0', paddingTop: 4 }}>
                    <div className="settings-row" style={{ cursor: 'default' }}>
                      <div className="settings-row-left">
                        <div className="settings-row-icon"><Cloud size={16} /></div>
                        <div>
                          <div className="settings-row-label">Google account</div>
                          <div className="settings-row-sub">
                            {gdriveToken && gdriveUser?.email
                              ? gdriveUser.email
                              : 'Not connected'}
                          </div>
                        </div>
                      </div>
                      {gdriveToken ? (
                        <button
                          type="button"
                          onClick={handleGoogleDriveDisconnect}
                          style={{
                            background: 'none',
                            border: 'none',
                            color: 'var(--danger)',
                            fontSize: 12,
                            fontWeight: 500,
                            cursor: 'pointer',
                          }}
                        >
                          Disconnect
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={handleGoogleDriveConnect}
                          disabled={gdriveLoading}
                          style={{
                            background: 'none',
                            border: 'none',
                            color: 'var(--accent)',
                            fontSize: 12,
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          Connect
                        </button>
                      )}
                    </div>

                    <div className="settings-row" style={{ cursor: 'default' }}>
                      <div className="settings-row-left">
                        <div className="settings-row-icon"><RefreshCw size={16} /></div>
                        <div>
                          <div className="settings-row-label">Back up to Google Drive</div>
                          <div className="settings-row-sub">Saved privately in your Drive app folder</div>
                        </div>
                      </div>
                      <select
                        value={gdriveFreq}
                        onChange={e => {
                          setGdriveFreq(e.target.value)
                          localStorage.setItem('wavechat_gdrive_freq', e.target.value)
                        }}
                        style={{
                          background: 'var(--bg-elevated)',
                          border: '1px solid var(--border)',
                          borderRadius: 6,
                          color: 'var(--text-primary)',
                          fontSize: 12,
                          padding: '5px 8px',
                        }}
                      >
                        <option value="manual">Only when I tap "Back up"</option>
                        <option value="daily">Daily</option>
                        <option value="weekly">Weekly</option>
                        <option value="monthly">Monthly</option>
                      </select>
                    </div>

                    {gdriveToken && gdriveBackupMeta?.id && (
                      <div className="settings-row" onClick={() => setShowDeleteBackupConfirm(true)} style={{ cursor: 'pointer' }}>
                        <div className="settings-row-left">
                          <div className="settings-row-icon" style={{ color: 'var(--danger)' }}><Trash2 size={16} /></div>
                          <div>
                            <div className="settings-row-label" style={{ color: 'var(--danger)' }}>Delete Drive backup</div>
                            <div className="settings-row-sub">Remove saved backup file from Google Drive</div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {gdriveError && (
                    <div style={{ marginTop: 10, fontSize: 12, color: 'var(--danger)', background: 'rgba(239,68,68,0.12)', padding: '8px 12px', borderRadius: 8 }}>
                      {gdriveError}
                    </div>
                  )}
                  {gdriveStatus && !gdriveError && (
                    <div style={{ marginTop: 10, fontSize: 12, color: '#00a884', background: 'rgba(0,168,132,0.1)', padding: '8px 12px', borderRadius: 8 }}>
                      {gdriveStatus}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
          {/* Remaining content omitted for brevity */}
        </div>
        {settingsModals}
      </div>
    )
  }

  // ── Main Settings List ─────────────────────────────────────────
  return (
    <div className="settings-page">
      <div className="settings-header">
        <button className="icon-btn" onClick={onBack}><ArrowLeft size={20} /></button>
        <div className="settings-header-title">Settings</div>
      </div>

      <div className="settings-body">
        {/* Profile Card */}
        <div className="settings-profile-card" onClick={() => setSection('account')} style={{ cursor: 'pointer' }}>
          <div style={{ position: 'relative' }}>
            <Avatar src={profile?.avatar_url} name={profile?.display_name} size={14} />
            <div style={{
              position: 'absolute', bottom: 0, right: 0,
              width: 26, height: 26, borderRadius: '50%',
              background: 'var(--accent)', display: 'flex',
              alignItems: 'center', justifyContent: 'center',
              cursor: 'pointer', border: '2px solid var(--bg-surface)'
            }} onClick={e => { e.stopPropagation(); fileRef.current?.click() }}>
              <Camera size={12} color="white" />
            </div>
            <input ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={handleAvatarChange} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 17, fontWeight: 700, fontFamily: 'var(--font-display)' }}>{profile?.display_name}</div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 2 }}>{profile?.status_text || 'Add status...'}</div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>{user?.email}</div>
          </div>
          <ChevronRight size={18} color="var(--text-muted)" />
        </div>

        {/* Category list */}
        <div className="settings-section">
          {categories.map(cat => (
            <div key={cat.id} className="settings-row" onClick={() => setSection(cat.id)} style={{ cursor: 'pointer' }}>
              <div className="settings-row-left">
                <div className="settings-row-icon" style={{ color: 'var(--accent)' }}>{cat.icon}</div>
                <div>
                  <div className="settings-row-label">{cat.label}</div>
                  {cat.sub && <div className="settings-row-sub">{cat.sub}</div>}
                </div>
              </div>
              <ChevronRight size={16} color="var(--text-muted)" />
            </div>
          ))}
        </div>

        {/* Log out */}
        <div className="settings-section">
          <div className="settings-row" onClick={signOut} style={{ cursor: 'pointer' }}>
            <div className="settings-row-left">
              <div className="settings-row-icon" style={{ color: 'var(--danger)' }}><LogOut size={18} /></div>
              <div className="settings-row-label" style={{ color: 'var(--danger)' }}>Log Out</div>
            </div>
          </div>
        </div>

        <div style={{ textAlign: 'center', fontSize: 12, color: 'var(--text-muted)', padding: '8px 0 20px' }}>
          WaveChat v2.0.0 · Made with ❤️
        </div>
      </div>

      {settingsModals}
    </div>
  )
}