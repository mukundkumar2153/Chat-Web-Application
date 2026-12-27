import { supabase } from './supabase'
import { decryptText, getPrivateKey, storePrivateKey, isValidSecretKey } from './crypto'
import { batchLoadConversationKeys } from './encryption'
import { isMessageStarred } from './starredMessages'
import { decryptPrivateKeyWithPassphrase } from './keyBackup'
import { saveRestoredMessages } from './localBackupCache'
import {
  signInWithGoogleDrive,
  getGoogleAccessToken,
  clearGoogleAccessToken,
  signOutGoogleDrive,
  initGoogleAuth,
  getGoogleUser,
} from './googleAuth'

const BACKUP_FILE_NAME = 'wavechat_backup.json'
const LEGACY_BACKUP_FILE_NAME = 'wavechat_backup.enc'

export {
  signInWithGoogleDrive,
  getGoogleAccessToken,
  clearGoogleAccessToken,
  signOutGoogleDrive,
  initGoogleAuth,
  getGoogleUser,
}

async function driveFetch(url, options = {}) {
  const token = getGoogleAccessToken()
  if (!token) {
    const err = new Error('Please connect your Google account first.')
    err.code = 401
    throw err
  }
  const res = await fetch(url, {
    ...options,
    headers: {
      ...(options.headers || {}),
      Authorization: `Bearer ${token}`,
    },
  })
  if (res.status === 401) {
    clearGoogleAccessToken()
    const err = new Error('Google Drive session expired. Please reconnect your Google account.')
    err.code = 401
    throw err
  }
  return res
}

/**
 * Search for an existing WaveChat backup file in the user's hidden Google Drive AppData folder.
 * Prefers the current simple backup format (wavechat_backup.json), falling back to legacy encrypted backups.
 */
export async function findDriveBackupFile() {
  const query = encodeURIComponent(`name='${BACKUP_FILE_NAME}' or name='${LEGACY_BACKUP_FILE_NAME}'`)
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${query}&fields=files(id,name,size,modifiedTime,appProperties)&orderBy=modifiedTime desc`
  )

  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error?.message || 'Could not check Google Drive backups.')
  }

  const data = await res.json()
  const files = data.files || []
  const current = files.find(f => f.name === BACKUP_FILE_NAME)
  return current || files[0] || null
}

/**
 * Export user conversations and decrypted messages from Supabase and save them
 * straight into the user's hidden Google Drive AppData folder (WhatsApp-style).
 */
export async function uploadChatBackupToDrive({ userId, existingFile, onProgress }) {
  if (!userId) throw new Error('You must be signed in to WaveChat to back up chats.')

  onProgress?.('Preparing chats...')
  const { data: memberships, error: memErr } = await supabase
    .from('conversation_members')
    .select('conversation_id, cleared_at, conversations(id, name, is_group, created_at)')
    .eq('user_id', userId)

  if (memErr) throw memErr

  const convList = (memberships || [])
    .map(m => ({ ...m.conversations, cleared_at: m.cleared_at }))
    .filter(c => c?.id)

  const convIds = convList.map(c => c.id)

  onProgress?.('Reading chat messages...')
  const keyMap = convIds.length > 0
    ? await batchLoadConversationKeys({ conversationIds: convIds, myUserId: userId })
    : new Map()

  const exportedMessages = []
  if (convIds.length > 0) {
    const { data: rawMessages, error: msgErr } = await supabase
      .from('messages')
      .select('id, conversation_id, sender_id, content, nonce, message_type, created_at, deleted_at, reply_to_id')
      .in('conversation_id', convIds)
      .is('deleted_at', null)
      .order('created_at', { ascending: true })

    if (msgErr) throw msgErr

    const clearedMap = Object.fromEntries(convList.map(c => [c.id, c.cleared_at]))

    for (const m of rawMessages || []) {
      const clearedAt = clearedMap[m.conversation_id]
      if (clearedAt && new Date(m.created_at) <= new Date(clearedAt)) continue

      const key = keyMap.get(m.conversation_id)
      let plainContent = null
      if (key && m.content && m.nonce) {
        plainContent = decryptText(m.content, m.nonce, key)
      }
      if (plainContent !== null) {
        exportedMessages.push({
          id: m.id,
          conversation_id: m.conversation_id,
          sender_id: m.sender_id,
          content: plainContent,
          message_type: m.message_type,
          created_at: m.created_at,
          reply_to_id: m.reply_to_id || null,
          starred_by: isMessageStarred(userId, m.id) ? [userId] : [],
        })
      }
    }
  }

  onProgress?.(`Uploading ${exportedMessages.length} messages to Google Drive...`)
  const backupPayload = {
    version: 3,
    userId,
    exported_at: new Date().toISOString(),
    privateKey: getPrivateKey(userId) || null,
    conversations: convList,
    messages: exportedMessages,
  }
  const fileContent = JSON.stringify(backupPayload)

  const targetFile = existingFile !== undefined ? existingFile : await findDriveBackupFile()
  const isUpdatingCurrent = targetFile && targetFile.name === BACKUP_FILE_NAME

  const metadata = {
    name: BACKUP_FILE_NAME,
    parents: isUpdatingCurrent ? undefined : ['appDataFolder'],
    mimeType: 'application/json',
    appProperties: {
      messageCount: String(exportedMessages.length),
      conversationCount: String(convList.length),
      version: '3',
    },
  }

  const formData = new FormData()
  formData.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }))
  formData.append('file', new Blob([fileContent], { type: 'application/json' }))

  const uploadUrl = isUpdatingCurrent
    ? `https://www.googleapis.com/upload/drive/v3/files/${targetFile.id}?uploadType=multipart&fields=id,name,size,modifiedTime,appProperties`
    : `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&spaces=appDataFolder&fields=id,name,size,modifiedTime,appProperties`

  const res = await driveFetch(uploadUrl, {
    method: isUpdatingCurrent ? 'PATCH' : 'POST',
    body: formData,
  })

  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error?.message || 'Could not upload backup to Google Drive.')
  }

  const uploaded = await res.json()
  return {
    ...uploaded,
    messageCount: exportedMessages.length,
    conversationCount: convList.length,
  }
}

/**
 * Download and restore backup from Google Drive AppData.
 * Supports one-tap restore for v3 backups and optional passphrase unlock for legacy v2 backups.
 */
export async function downloadChatBackupFromDrive({ userId, passphrase, onProgress }) {
  onProgress?.('Finding your backup in Google Drive...')
  const backupFile = await findDriveBackupFile()
  if (!backupFile) throw new Error('No WaveChat backup found in this Google Drive account.')

  onProgress?.('Downloading backup...')
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${backupFile.id}?alt=media`
  )
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error?.message || 'Could not download backup from Google Drive.')
  }

  const rawText = await res.text()
  let parsed
  try {
    parsed = JSON.parse(rawText)
  } catch {
    throw new Error('The backup file in Google Drive appears to be damaged.')
  }

  let backupData = parsed
  // Legacy v2 passphrase-encrypted backup support
  if (parsed?.encrypted_private_key && parsed?.salt && parsed?.iv) {
    if (!passphrase) {
      const err = new Error('This older backup requires your 12-word recovery passphrase to unlock.')
      err.needsPassphrase = true
      throw err
    }
    onProgress?.('Unlocking older encrypted backup...')
    const decryptedJson = await decryptPrivateKeyWithPassphrase(
      parsed.encrypted_private_key,
      parsed.salt,
      parsed.iv,
      passphrase
    )
    backupData = JSON.parse(decryptedJson)
  }

  if (backupData.userId && userId && backupData.userId !== userId) {
    throw new Error('This backup belongs to a different WaveChat account.')
  }

  let keyRestored = false
  if (userId && backupData.privateKey && isValidSecretKey(backupData.privateKey) && !getPrivateKey(userId)) {
    storePrivateKey(userId, backupData.privateKey)
    keyRestored = true
  }

  const restoredMessages = Array.isArray(backupData.messages) ? backupData.messages : []
  if (restoredMessages.length > 0) {
    onProgress?.(`Restoring ${restoredMessages.length} messages...`)
    await saveRestoredMessages(restoredMessages)
  }

  const convCount = Array.isArray(backupData.conversations) ? backupData.conversations.length : 0
  return {
    ...backupData,
    messageCount: restoredMessages.length,
    conversationCount: convCount,
    keyRestored,
  }
}

/**
 * Permanently remove the WaveChat backup file from Google Drive AppData.
 */
export async function deleteDriveBackupFile(fileId) {
  if (!fileId) return
  const res = await driveFetch(`https://www.googleapis.com/drive/v3/files/${fileId}`, {
    method: 'DELETE',
  })
  if (!res.ok && res.status !== 204) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error?.message || 'Could not delete backup from Google Drive.')
  }
}
