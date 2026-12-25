import { supabase } from './supabase'
import {
  generateConversationKey, wrapKeyForMember, unwrapKeyForMe,
  cacheConversationKey, getCachedConversationKey, getPrivateKey,
} from './crypto'

const autoCreateBlocked = new Set()

export function clearAutoCreateBlocked(conversationId) {
  if (conversationId) autoCreateBlocked.delete(conversationId)
  else autoCreateBlocked.clear()
}

function formatKeyWriteError(err) {
  if (err?.code === '42501') {
    const friendly = new Error(
      'Database permission blocked updating chat encryption keys (Supabase RLS on conversation_keys). Run the updated conversation_keys policy in Supabase SQL Editor and retry.'
    )
    friendly.code = '42501'
    return friendly
  }
  return err
}

/**
 * Create a brand new conversation key and wrap it for every member
 * (including the creator). Call this ONCE right after a conversation
 * + its members have been inserted.
 */
export async function createAndDistributeConversationKey({ conversationId, memberUserIds, myUserId }) {
  const mySecretKey = getPrivateKey(myUserId)
  if (!mySecretKey) throw new Error('Missing local encryption key — cannot create secure conversation')

  const keyBytes = generateConversationKey()

  // Fetch public keys for all members (including self)
  const { data: members, error } = await supabase
    .from('profiles')
    .select('id, public_key')
    .in('id', memberUserIds)
  if (error) throw error

  const rows = []
  for (const m of members) {
    if (!m.public_key) continue // member hasn't set up encryption yet — skip, they'll see "encryption not ready"
    const { encrypted_key, nonce } = wrapKeyForMember({
      conversationKeyBytes: keyBytes,
      recipientPublicKeyBase64: m.public_key,
      mySecretKeyBase64: mySecretKey,
    })
    rows.push({
      conversation_id: conversationId,
      user_id: m.id,
      wrapped_by: myUserId,
      encrypted_key,
      nonce,
    })
  }

  if (!rows.length) {
    throw new Error('Could not set up encryption keys — no participant public keys were found.')
  }

  const { error: insErr } = await supabase
    .from('conversation_keys')
    .upsert(rows, { onConflict: 'conversation_id,user_id' })
  if (insErr) {
    if (insErr.code === '42501') autoCreateBlocked.add(conversationId)
    throw formatKeyWriteError(insErr)
  }

  autoCreateBlocked.delete(conversationId)
  cacheConversationKey(conversationId, keyBytes)
  return keyBytes
}

/**
 * Get the symmetric key for a conversation, unwrapping it the first time
 * and caching it in memory afterwards.
 */
export async function getConversationKey({ conversationId, myUserId }) {
  const cached = getCachedConversationKey(conversationId)
  if (cached) return cached

  const mySecretKey = getPrivateKey(myUserId)
  if (!mySecretKey) return null

  // 1. Fetch conversation_keys row for this user
  const { data: row, error: keyErr } = await supabase
    .from('conversation_keys')
    .select('encrypted_key, nonce, wrapped_by')
    .eq('conversation_id', conversationId)
    .eq('user_id', myUserId)
    .maybeSingle()

  if (keyErr) console.error('Error fetching conversation key:', keyErr)

  // Auto-heal ONLY if the conversation has NO keys at all yet (legacy unencrypted chat).
  // Never generate a new key if another member already created one, as that would split-brain the chat.
  if (!row) {
    if (autoCreateBlocked.has(conversationId)) return null
    try {
      const { data: anyExistingKey } = await supabase
        .from('conversation_keys')
        .select('id')
        .eq('conversation_id', conversationId)
        .limit(1)

      if (anyExistingKey && anyExistingKey.length > 0) {
        return null
      }

      const { data: members } = await supabase
        .from('conversation_members')
        .select('user_id')
        .eq('conversation_id', conversationId)

      if (members && members.length > 0) {
        const memberIds = members.map(m => m.user_id)
        const keyBytes = await createAndDistributeConversationKey({
          conversationId,
          memberUserIds: memberIds,
          myUserId,
        })
        return keyBytes
      }
    } catch (e) {
      if (e?.code === '42501') {
        autoCreateBlocked.add(conversationId)
      }
      console.warn('Could not initialize conversation key:', e?.message || e)
    }
    return null
  }

  // 2. Fetch sender public key directly
  const { data: senderProfile, error: profErr } = await supabase
    .from('profiles')
    .select('public_key')
    .eq('id', row.wrapped_by)
    .maybeSingle()

  if (profErr) console.error('Error fetching sender profile:', profErr)
  if (!senderProfile?.public_key) return null

  let keyBytes = null
  try {
    keyBytes = unwrapKeyForMe({
      encryptedKeyBase64: row.encrypted_key,
      nonceBase64: row.nonce,
      senderPublicKeyBase64: senderProfile.public_key,
      mySecretKeyBase64: mySecretKey,
    })
  } catch {
    return null
  }
  if (!keyBytes) return null

  cacheConversationKey(conversationId, keyBytes)
  return keyBytes
}

/**
 * When a new member joins a group, wrap the EXISTING conversation key
 * for them too (requires the inviter to already have the key cached/unwrapped).
 */
export async function shareKeyWithNewMember({ conversationId, newMemberUserId, myUserId }) {
  const keyBytes = await getConversationKey({ conversationId, myUserId })
  if (!keyBytes) throw new Error('You do not have the conversation key cached — reopen the chat first')

  const mySecretKey = getPrivateKey(myUserId)
  const { data: member } = await supabase
    .from('profiles')
    .select('id, public_key')
    .eq('id', newMemberUserId)
    .single()
  if (!member?.public_key) throw new Error('That user has not set up encryption yet')

  const { encrypted_key, nonce } = wrapKeyForMember({
    conversationKeyBytes: keyBytes,
    recipientPublicKeyBase64: member.public_key,
    mySecretKeyBase64: mySecretKey,
  })

  const { error: shareErr } = await supabase.from('conversation_keys').upsert({
    conversation_id: conversationId,
    user_id: newMemberUserId,
    wrapped_by: myUserId,
    encrypted_key,
    nonce,
  }, { onConflict: 'conversation_id,user_id' })
  if (shareErr) throw formatKeyWriteError(shareErr)
}

/**
 * Batch-load and unwrap conversation keys for many conversations at once (avoids N+1 queries).
 * Returns a Map<conversationId, Uint8Array>.
 */
export async function batchLoadConversationKeys({ conversationIds, myUserId }) {
  const result = new Map()
  if (!conversationIds?.length || !myUserId) return result

  const missingIds = []
  for (const id of conversationIds) {
    const cached = getCachedConversationKey(id)
    if (cached) result.set(id, cached)
    else missingIds.push(id)
  }

  if (missingIds.length === 0) return result

  const mySecretKey = getPrivateKey(myUserId)
  if (!mySecretKey) return result

  const { data: keyRows, error } = await supabase
    .from('conversation_keys')
    .select('conversation_id, encrypted_key, nonce, wrapped_by')
    .eq('user_id', myUserId)
    .in('conversation_id', missingIds)

  if (error || !keyRows?.length) return result

  const senderIds = [...new Set(keyRows.map(r => r.wrapped_by).filter(Boolean))]
  let pubKeyMap = {}
  if (senderIds.length > 0) {
    const { data: senders } = await supabase
      .from('profiles')
      .select('id, public_key')
      .in('id', senderIds)
    if (senders) {
      pubKeyMap = Object.fromEntries(senders.map(s => [s.id, s.public_key]))
    }
  }

  for (const row of keyRows) {
    const senderPub = pubKeyMap[row.wrapped_by]
    if (!senderPub) continue
    try {
      const keyBytes = unwrapKeyForMe({
        encryptedKeyBase64: row.encrypted_key,
        nonceBase64: row.nonce,
        senderPublicKeyBase64: senderPub,
        mySecretKeyBase64: mySecretKey,
      })
      if (keyBytes) {
        cacheConversationKey(row.conversation_id, keyBytes)
        result.set(row.conversation_id, keyBytes)
      }
    } catch {
      // Skip undecryptable key row (e.g. wrapped for old public key)
    }
  }

  return result
}

export async function memberHasEncryptionSetUp(userId) {
  const { data } = await supabase.from('profiles').select('public_key').eq('id', userId).single()
  return !!data?.public_key
}