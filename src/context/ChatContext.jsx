import { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from './AuthContext'
import { encryptText, decryptText, hasPrivateKey } from '../lib/crypto'
import { getConversationKey, batchLoadConversationKeys, createAndDistributeConversationKey, clearAutoCreateBlocked } from '../lib/encryption'
import { encryptAndUploadFile } from '../lib/media'
import { getRestoredMessagesMap } from '../lib/localBackupCache'
import { mergeStarredBy, isMessageStarred, setMessageStarred } from '../lib/starredMessages'
import { applyContactOverrideToUser, getLocalClearedAt, CONTACT_OVERRIDES_CHANGED_EVENT } from '../lib/contactOverrides'
import { notifyIncomingMessage, formatMessageNotificationBody, setTabUnreadCount } from '../lib/notifications'

const ChatContext = createContext({})

// Fallback shown when we genuinely can't decrypt (key missing, wrong key, etc.)
const UNDECRYPTABLE = '🔒 Unable to decrypt this message'

export function ChatProvider({ children }) {
  const { user, profile } = useAuth()
  const [conversations, setConversations] = useState([])
  const [activeConversation, setActiveConversation] = useState(null)
  const [messages, setMessages] = useState([])
  const [onlineUsers, setOnlineUsers] = useState(new Set())
  const [loadingConvos, setLoadingConvos] = useState(false)
  const [loadingMessages, setLoadingMessages] = useState(false)
  const [typingUsers, setTypingUsers] = useState({})
  const [searchQuery, setSearchQuery] = useState('')
  const [uploadProgress, setUploadProgress] = useState(null) // { fileName, percent } | null
  // Tracks when the OTHER user last read this conversation (for WhatsApp-style ticks)
  const [otherUserLastReadAt, setOtherUserLastReadAt] = useState(null)
  const [blockedByMeIds, setBlockedByMeIds] = useState(new Set())
  const [blockedMeIds, setBlockedMeIds] = useState(new Set())
  const [mutedConvIds, setMutedConvIds] = useState(new Set())
  const [disappearingMap, setDisappearingMap] = useState({})

  const activeConvRef = useRef(null)
  useEffect(() => { activeConvRef.current = activeConversation }, [activeConversation])

  const conversationsRef = useRef([])
  const conversationIdsRef = useRef(new Set())
  useEffect(() => {
    conversationsRef.current = conversations
    conversationIdsRef.current = new Set(conversations.map(c => c.id))
    const totalUnread = conversations.reduce((sum, c) => (
      mutedConvIds.has(c.id) ? sum : sum + (c.unread_count || 0)
    ), 0)
    setTabUnreadCount(totalUnread)
  }, [conversations, mutedConvIds])

  const messagesRef = useRef([])
  useEffect(() => { messagesRef.current = messages }, [messages])

  const blockedByMeRef = useRef(new Set())
  useEffect(() => { blockedByMeRef.current = blockedByMeIds }, [blockedByMeIds])

  const mutedConvIdsRef = useRef(new Set())
  useEffect(() => { mutedConvIdsRef.current = mutedConvIds }, [mutedConvIds])

  const profileRef = useRef(null)
  useEffect(() => { profileRef.current = profile }, [profile])

  const fetchConvosTimerRef = useRef(null)
  const typingTimersRef = useRef(new Map())

  // Load persisted mute & disappearing message preferences per user
  useEffect(() => {
    if (!user?.id) {
      setMutedConvIds(new Set())
      setDisappearingMap({})
      return
    }
    try {
      const muted = JSON.parse(localStorage.getItem(`wavechat_muted_convs_${user.id}`) || '[]')
      setMutedConvIds(new Set(Array.isArray(muted) ? muted : []))
    } catch {
      setMutedConvIds(new Set())
    }
    try {
      const disp = JSON.parse(localStorage.getItem(`wavechat_disappearing_${user.id}`) || '{}')
      setDisappearingMap(disp && typeof disp === 'object' ? disp : {})
    } catch {
      setDisappearingMap({})
    }
  }, [user?.id])

  useEffect(() => {
    if (!user?.id) return
    const onOverridesChanged = () => {
      setConversations(prev => prev.map(c => (
        !c.is_group && c.other_user?.id
          ? { ...c, other_user: applyContactOverrideToUser(user.id, c.other_user) }
          : c
      )))
      setActiveConversation(prev => (
        prev && !prev.is_group && prev.other_user?.id
          ? { ...prev, other_user: applyContactOverrideToUser(user.id, prev.other_user) }
          : prev
      ))
    }
    window.addEventListener(CONTACT_OVERRIDES_CHANGED_EVENT, onOverridesChanged)
    return () => window.removeEventListener(CONTACT_OVERRIDES_CHANGED_EVENT, onOverridesChanged)
  }, [user?.id])

  const toggleMuteConversation = useCallback((conversationId) => {
    if (!user?.id || !conversationId) return false
    let nextMuted = false
    setMutedConvIds(prev => {
      const next = new Set(prev)
      if (next.has(conversationId)) {
        next.delete(conversationId)
        nextMuted = false
      } else {
        next.add(conversationId)
        nextMuted = true
      }
      try {
        localStorage.setItem(`wavechat_muted_convs_${user.id}`, JSON.stringify(Array.from(next)))
      } catch {}
      return next
    })
    return nextMuted
  }, [user?.id])

  const setConversationDisappearing = useCallback((conversationId, value) => {
    if (!user?.id || !conversationId) return
    setDisappearingMap(prev => {
      const next = { ...prev, [conversationId]: value }
      try {
        localStorage.setItem(`wavechat_disappearing_${user.id}`, JSON.stringify(next))
      } catch {}
      return next
    })
  }, [user?.id])

  // ---------- blocked users ----------

  const refreshBlockedUsers = useCallback(async () => {
    if (!user?.id) {
      setBlockedByMeIds(new Set())
      setBlockedMeIds(new Set())
      return
    }
    const { data } = await supabase
      .from('blocked_users')
      .select('blocker_id, blocked_id')
      .or(`blocker_id.eq.${user.id},blocked_id.eq.${user.id}`)

    const byMe = new Set()
    const againstMe = new Set()
    for (const row of data || []) {
      if (row.blocker_id === user.id && row.blocked_id) byMe.add(row.blocked_id)
      if (row.blocked_id === user.id && row.blocker_id) againstMe.add(row.blocker_id)
    }
    setBlockedByMeIds(byMe)
    setBlockedMeIds(againstMe)
  }, [user?.id])

  // ---------- decryption helpers ----------

  const decryptMessageRow = useCallback(async (row, conversationId, restoredMap = null) => {
    const key = await getConversationKey({ conversationId, myUserId: user.id })
    const restored = restoredMap?.get?.(row.id)

    if (!key) {
      if (restored?.content) {
        return { ...row, content: restored.content, thumbnail_data_url: null, _restoredFromBackup: true }
      }
      return { ...row, content: UNDECRYPTABLE, thumbnail_data_url: null, _decryptFailed: true }
    }

    let content = row.content
    let _decryptFailed = false
    if (row.content && row.nonce) {
      const plain = decryptText(row.content, row.nonce, key)
      if (plain !== null) {
        content = plain
      } else if (restored?.content) {
        content = restored.content
      } else {
        content = UNDECRYPTABLE
        _decryptFailed = true
      }
    }

    let thumbnail_data_url = null
    if (row.thumbnail_ciphertext && row.thumbnail_nonce) {
      thumbnail_data_url = decryptText(row.thumbnail_ciphertext, row.thumbnail_nonce, key)
    }

    let reply_to = row.reply_to
    if (reply_to?.content && reply_to?.nonce) {
      const replyPlain = decryptText(reply_to.content, reply_to.nonce, key)
      reply_to = {
        ...reply_to,
        content: replyPlain ?? restoredMap?.get?.(reply_to.id)?.content ?? UNDECRYPTABLE,
      }
    }

    return { ...row, content, thumbnail_data_url, reply_to, _decryptFailed }
  }, [user])

  // ---------- conversations (batched to avoid N+1 query storm) ----------

  const fetchConversations = useCallback(async () => {
    if (!user) return
    setLoadingConvos(true)

    try {
      const { data: memberships, error: memErr } = await supabase
        .from('conversation_members')
        .select(`
          conversation_id,
          pinned,
          last_read_at,
          conversations (
            id, name, is_group, group_avatar_url, created_at
          )
        `)
        .eq('user_id', user.id)
        .order('created_at', { foreignTable: 'conversations', ascending: false })

      if (memErr) {
        console.error('Error fetching conversations:', memErr)
        setLoadingConvos(false)
        return
      }

      if (!memberships?.length) {
        setConversations([])
        setLoadingConvos(false)
        return
      }

      // Optional cleared_at lookup (kept separate so missing column never breaks chat list)
      let clearedAtMap = {}
      try {
        const { data: clearedRows } = await supabase
          .from('conversation_members')
          .select('conversation_id, cleared_at')
          .eq('user_id', user.id)
        if (clearedRows) {
          clearedAtMap = Object.fromEntries(clearedRows.map(r => [r.conversation_id, r.cleared_at]))
        }
      } catch {
        // cleared_at column optional
      }

      const validMemberships = memberships
        .filter(cm => cm.conversations?.id)
        .map(cm => ({ ...cm, cleared_at: clearedAtMap[cm.conversation_id] || null }))
      const convIds = validMemberships.map(cm => cm.conversations.id)

      // 1. Batch-fetch all members across user's conversations (for 1:1 other_user + group members_count)
      const { data: allMembers } = await supabase
        .from('conversation_members')
        .select('conversation_id, user_id')
        .in('conversation_id', convIds)

      const membersByConv = new Map()
      const otherUserIds = new Set()
      for (const m of allMembers || []) {
        if (!membersByConv.has(m.conversation_id)) membersByConv.set(m.conversation_id, [])
        membersByConv.get(m.conversation_id).push(m.user_id)
        if (m.user_id !== user.id) otherUserIds.add(m.user_id)
      }

      // 2. Batch-fetch profiles, nicknames, conversation keys, and recent messages in parallel
      const otherIdsArr = Array.from(otherUserIds)
      const [profilesRes, nicknamesRes, keyMap, recentMsgsRes] = await Promise.all([
        otherIdsArr.length > 0
          ? supabase
              .from('profiles')
              .select('id, display_name, avatar_url, status_text, last_seen, is_online, public_key, privacy_last_seen, privacy_profile_photo, allow_voice_recording, allow_video_recording')
              .in('id', otherIdsArr)
          : Promise.resolve({ data: [] }),
        otherIdsArr.length > 0
          ? supabase
              .from('contact_nicknames')
              .select('contact_id, first_name, last_name')
              .eq('owner_id', user.id)
              .in('contact_id', otherIdsArr)
          : Promise.resolve({ data: [] }),
        batchLoadConversationKeys({ conversationIds: convIds, myUserId: user.id }),
        supabase
          .from('messages')
          .select('conversation_id, content, nonce, message_type, created_at, sender_id, deleted_at')
          .in('conversation_id', convIds)
          .order('created_at', { ascending: false })
          .limit(Math.max(convIds.length * 10, 120)),
      ])

      const profileMap = Object.fromEntries((profilesRes.data || []).map(p => [p.id, { ...p }]))
      for (const nick of nicknamesRes.data || []) {
        if (profileMap[nick.contact_id] && (nick.first_name || nick.last_name)) {
          profileMap[nick.contact_id].display_name = `${nick.first_name || ''} ${nick.last_name || ''}`.trim()
        }
      }
      // Apply private per-user contact overrides (name + phone number) on top
      for (const id of Object.keys(profileMap)) {
        profileMap[id] = applyContactOverrideToUser(user.id, profileMap[id])
      }

      // Group recent messages by conversation_id (first hit per conv is the latest because of DESC order)
      const latestMsgByConv = new Map()
      const msgsByConv = new Map()
      for (const msg of recentMsgsRes.data || []) {
        if (!latestMsgByConv.has(msg.conversation_id)) {
          latestMsgByConv.set(msg.conversation_id, msg)
        }
        if (!msgsByConv.has(msg.conversation_id)) msgsByConv.set(msg.conversation_id, [])
        msgsByConv.get(msg.conversation_id).push(msg)
      }

      // Compute unread counts; only query DB individually if a conv might have more unread rows than the recent batch
      const enriched = await Promise.all(validMemberships.map(async (cm) => {
        const conv = { ...cm.conversations }
        const memberIds = membersByConv.get(conv.id) || []
        conv.members_count = memberIds.length

        if (!conv.is_group) {
          const otherId = memberIds.find(id => id !== user.id)
          conv.other_user = otherId ? (profileMap[otherId] || null) : null
        }

        const localCleared = getLocalClearedAt(user.id, conv.id)
        const effectiveCleared = [cm.cleared_at, localCleared]
          .filter(Boolean)
          .sort((a, b) => new Date(a) - new Date(b))
          .pop() || null

        const effectiveReadCutoff = [cm.last_read_at, effectiveCleared]
          .filter(Boolean)
          .sort((a, b) => new Date(a) - new Date(b))
          .pop() || '1970-01-01'

        // Check unread count via lightweight head query when needed
        const recentForConv = msgsByConv.get(conv.id) || []
        let unreadCount = 0
        if (recentForConv.length > 0 && new Date(recentForConv[recentForConv.length - 1].created_at) <= new Date(effectiveReadCutoff)) {
          // Entire unread window is contained in our single batch fetch!
          unreadCount = recentForConv.filter(
            m => m.sender_id !== user.id && new Date(m.created_at) > new Date(effectiveReadCutoff)
          ).length
        } else if (recentForConv.length > 0) {
          const { count } = await supabase
            .from('messages')
            .select('id', { count: 'exact', head: true })
            .eq('conversation_id', conv.id)
            .gt('created_at', effectiveReadCutoff)
            .neq('sender_id', user.id)
          unreadCount = count || 0
        }

        let lastMsgRaw = latestMsgByConv.get(conv.id) || null
        if (!lastMsgRaw) {
          const { data: fallbackLast } = await supabase
            .from('messages')
            .select('content, nonce, message_type, created_at, sender_id, deleted_at')
            .eq('conversation_id', conv.id)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle()
          lastMsgRaw = fallbackLast || null
        }

        // Respect cleared_at (remote + local) so cleared chats don't keep showing old message previews
        if (lastMsgRaw && effectiveCleared && new Date(lastMsgRaw.created_at) <= new Date(effectiveCleared)) {
          lastMsgRaw = null
        }

        let lastMsg = lastMsgRaw
        if (lastMsgRaw && !lastMsgRaw.deleted_at) {
          const key = keyMap.get(conv.id) ?? await getConversationKey({ conversationId: conv.id, myUserId: user.id })
          if (key && lastMsgRaw.content && lastMsgRaw.nonce) {
            lastMsg = {
              ...lastMsgRaw,
              content: decryptText(lastMsgRaw.content, lastMsgRaw.nonce, key) ?? UNDECRYPTABLE,
            }
          } else if (lastMsgRaw.nonce) {
            // Never expose raw base64 ciphertext in sidebar preview when key is unavailable
            lastMsg = { ...lastMsgRaw, content: UNDECRYPTABLE }
          }
        }

        return {
          ...conv,
          pinned: cm.pinned,
          unread_count: unreadCount,
          last_message: lastMsg || null,
        }
      }))

      const cleaned = enriched.filter(Boolean)
      setConversations(cleaned.sort((a, b) => {
        if (a.pinned && !b.pinned) return -1
        if (!a.pinned && b.pinned) return 1
        const aTime = a.last_message?.created_at || a.created_at
        const bTime = b.last_message?.created_at || b.created_at
        return new Date(bTime) - new Date(aTime)
      }))
    } finally {
      setLoadingConvos(false)
    }
  }, [user])

  const scheduleFetchConversations = useCallback(() => {
    if (fetchConvosTimerRef.current) clearTimeout(fetchConvosTimerRef.current)
    fetchConvosTimerRef.current = setTimeout(() => {
      fetchConversations()
    }, 250)
  }, [fetchConversations])

  // ---------- messages ----------

  const fetchMessages = useCallback(async (conversationId) => {
    if (!conversationId || !user) return
    setLoadingMessages(true)

    let remoteClearedAt = null
    try {
      const { data: memberRow } = await supabase
        .from('conversation_members')
        .select('cleared_at')
        .eq('conversation_id', conversationId)
        .eq('user_id', user.id)
        .maybeSingle()
      remoteClearedAt = memberRow?.cleared_at || null
    } catch {
      // cleared_at column optional
    }
    const localClearedAt = getLocalClearedAt(user.id, conversationId)
    const clearedAt = [remoteClearedAt, localClearedAt]
      .filter(Boolean)
      .sort((a, b) => new Date(a).getTime() - new Date(b).getTime())
      .pop() || null

    const restoredMap = await getRestoredMessagesMap(conversationId)

    let query = supabase
      .from('messages')
      .select(`
        *,
        reply_to:reply_to_id (
          id, content, nonce, message_type, sender_id
        ),
        message_reactions (
          id, emoji, user_id
        )
      `)
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: true })

    if (clearedAt) query = query.gt('created_at', clearedAt)

    const { data: rawMessages } = await query
    const dispSetting = disappearingMap[conversationId]
    const dispMsMap = {
      '24 hours': 24 * 60 * 60 * 1000,
      '7 days': 7 * 24 * 60 * 60 * 1000,
      '90 days': 90 * 24 * 60 * 60 * 1000,
    }
    const dispCutoff = dispMsMap[dispSetting] ? Date.now() - dispMsMap[dispSetting] : null
    const rows = (rawMessages || []).filter(m => !dispCutoff || new Date(m.created_at).getTime() >= dispCutoff)

    const userIds = new Set()
    rows.forEach(m => {
      if (m.sender_id) userIds.add(m.sender_id)
      if (m.reply_to?.sender_id) userIds.add(m.reply_to.sender_id)
      ;(m.message_reactions || []).forEach(r => { if (r.user_id) userIds.add(r.user_id) })
    })

    let profileMap = {}
    if (userIds.size > 0) {
      const { data: profiles } = await supabase
        .from('profiles')
        .select('id, display_name, avatar_url')
        .in('id', Array.from(userIds))
      if (profiles) {
        profileMap = Object.fromEntries(profiles.map(p => [p.id, p]))
      }
    }

    const populatedData = rows.map(m => ({
      ...m,
      starred_by: mergeStarredBy(user.id, m),
      profiles: profileMap[m.sender_id] || null,
      reply_to: m.reply_to ? {
        ...m.reply_to,
        profiles: profileMap[m.reply_to.sender_id] || null
      } : null,
      message_reactions: (m.message_reactions || []).map(r => ({
        ...r,
        profiles: profileMap[r.user_id] || null
      }))
    }))

    const decrypted = await Promise.all(
      populatedData.map(row => decryptMessageRow(row, conversationId, restoredMap))
    )
    setMessages(decrypted)
    setLoadingMessages(false)

    // Mark this user as having read up to now
    await supabase
      .from('conversation_members')
      .update({ last_read_at: new Date().toISOString() })
      .eq('conversation_id', conversationId)
      .eq('user_id', user.id)

    if (activeConvRef.current?.is_group) {
      setOtherUserLastReadAt(null)
    } else {
      const { data: otherMember } = await supabase
        .from('conversation_members')
        .select('last_read_at')
        .eq('conversation_id', conversationId)
        .neq('user_id', user.id)
        .maybeSingle()
      setOtherUserLastReadAt(otherMember?.last_read_at || null)
    }
  }, [user, decryptMessageRow, disappearingMap])

  // ---------- blocking check helper ----------

  function checkBlockedForConversation(conversationId) {
    const conv = activeConvRef.current?.id === conversationId
      ? activeConvRef.current
      : conversations.find(c => c.id === conversationId)
    if (!conv || conv.is_group || !conv.other_user?.id) return null
    const targetId = conv.other_user.id
    if (blockedByMeIds.has(targetId)) {
      return new Error('You blocked this contact. Unblock them in Contact Info to send messages.')
    }
    if (blockedMeIds.has(targetId)) {
      return new Error('You cannot send messages to this user.')
    }
    return null
  }

  // ---------- send text ----------

  const sendMessage = useCallback(async ({ conversationId, content, type = 'text', replyToId = null }) => {
    const blockErr = checkBlockedForConversation(conversationId)
    if (blockErr) return { error: blockErr }

    const key = await getConversationKey({ conversationId, myUserId: user.id })
    if (!key) {
      const msg = !hasPrivateKey(user.id)
        ? 'Your encryption key is missing on this browser. Restore it above or tap Reset Key to send new encrypted messages.'
        : 'This chat encryption key is out of sync. Tap "Refresh Chat Key" above to send new encrypted messages.'
      return { error: new Error(msg) }
    }

    const { ciphertext, nonce } = encryptText(content, key)

    const { data, error } = await supabase
      .from('messages')
      .insert({
        conversation_id: conversationId,
        sender_id: user.id,
        content: ciphertext,
        nonce,
        message_type: type,
        reply_to_id: replyToId,
      })
      .select(`
        *,
        profiles:sender_id (id, display_name, avatar_url),
        reply_to:reply_to_id (
          id, content, nonce, message_type, sender_id,
          profiles:sender_id (display_name)
        ),
        message_reactions (id, emoji, user_id)
      `)
      .single()

    if (!error && data) {
      const decrypted = await decryptMessageRow(data, conversationId)
      setMessages(prev => prev.some(m => m.id === decrypted.id) ? prev : [...prev, decrypted])
    }
    return { data, error }
  }, [user, decryptMessageRow, conversations, blockedByMeIds, blockedMeIds])

  // ---------- send media (image / video / document / voice) ----------

  const sendMediaMessage = useCallback(async ({ conversationId, file, replyToId = null }) => {
    const blockErr = checkBlockedForConversation(conversationId)
    if (blockErr) return { error: blockErr }

    const key = await getConversationKey({ conversationId, myUserId: user.id })
    if (!key) {
      const msg = !hasPrivateKey(user.id)
        ? 'Your encryption key is missing on this browser. Restore it above or tap Reset Key to send new encrypted messages.'
        : 'This chat encryption key is out of sync. Tap "Refresh Chat Key" above to send new encrypted messages.'
      return { error: new Error(msg) }
    }

    setUploadProgress({ fileName: file.name, percent: 10 })
    let meta
    try {
      meta = await encryptAndUploadFile({
        file, conversationId, conversationKeyBytes: key,
        onProgress: (p) => setUploadProgress({ fileName: file.name, percent: p }),
      })
    } catch (err) {
      setUploadProgress(null)
      return { error: err }
    }

    const { ciphertext, nonce } = encryptText(meta.file_name, key)
    let thumbnail_ciphertext = null, thumbnail_nonce = null
    if (meta.thumbnail_data_url) {
      const enc = encryptText(meta.thumbnail_data_url, key)
      thumbnail_ciphertext = enc.ciphertext
      thumbnail_nonce = enc.nonce
    }

    const { data, error } = await supabase
      .from('messages')
      .insert({
        conversation_id: conversationId,
        sender_id: user.id,
        content: ciphertext,
        nonce,
        message_type: meta.message_type,
        storage_path: meta.storage_path,
        file_nonce: meta.file_nonce,
        file_size: meta.file_size,
        mime_type: meta.mime_type,
        thumbnail_ciphertext,
        thumbnail_nonce,
        reply_to_id: replyToId,
      })
      .select(`
        *,
        profiles:sender_id (id, display_name, avatar_url),
        reply_to:reply_to_id (id, content, nonce, message_type, sender_id, profiles:sender_id (display_name)),
        message_reactions (id, emoji, user_id)
      `)
      .single()

    setUploadProgress(null)

    if (!error && data) {
      const decrypted = await decryptMessageRow(data, conversationId)
      setMessages(prev => prev.some(m => m.id === decrypted.id) ? prev : [...prev, decrypted])
    }
    return { data, error }
  }, [user, decryptMessageRow, conversations, blockedByMeIds, blockedMeIds])

  const deleteMessage = useCallback(async (messageId) => {
    const deletedAt = new Date().toISOString()
    const { error } = await supabase.from('messages').update({ deleted_at: deletedAt }).eq('id', messageId)
    if (error) {
      console.error('Delete message failed:', error)
      return { error }
    }
    setMessages(prev => prev.map(m => m.id === messageId ? { ...m, deleted_at: deletedAt } : m))
    return { error: null }
  }, [])

  // Incremental state update for reactions (avoids re-fetching & re-decrypting all messages)
  const reactToMessage = useCallback(async (messageId, emoji) => {
    const { data: existing, error: selErr } = await supabase
      .from('message_reactions')
      .select('id')
      .eq('message_id', messageId)
      .eq('user_id', user.id)
      .eq('emoji', emoji)
      .maybeSingle()

    if (selErr) {
      console.error('Reaction lookup failed:', selErr)
      return { error: selErr }
    }

    if (existing) {
      const { error: delErr } = await supabase.from('message_reactions').delete().eq('id', existing.id)
      if (delErr) {
        console.error('Reaction remove failed:', delErr)
        return { error: delErr }
      }
      setMessages(prev => prev.map(m => m.id === messageId
        ? { ...m, message_reactions: (m.message_reactions || []).filter(r => r.id !== existing.id) }
        : m
      ))
      return { error: null }
    } else {
      const { data: inserted, error: insErr } = await supabase
        .from('message_reactions')
        .insert({ message_id: messageId, user_id: user.id, emoji })
        .select('id, emoji, user_id')
        .single()
      if (insErr) {
        console.error('Reaction add failed:', insErr)
        return { error: insErr }
      }
      if (inserted) {
        setMessages(prev => prev.map(m => {
          if (m.id !== messageId) return m
          const cur = m.message_reactions || []
          if (cur.some(r => r.id === inserted.id)) return m
          return { ...m, message_reactions: [...cur, inserted] }
        }))
      }
      return { error: null }
    }
  }, [user])

  const togglePinConversation = useCallback(async (conversationId, pinned) => {
    const { error } = await supabase
      .from('conversation_members')
      .update({ pinned: !pinned })
      .eq('conversation_id', conversationId)
      .eq('user_id', user.id)
    if (error) {
      console.error('Pin toggle failed:', error)
      return { error }
    }
    fetchConversations()
    return { error: null }
  }, [user, fetchConversations])

  const toggleStarMessage = useCallback(async (msg) => {
    if (!user?.id || !msg?.id) return { error: new Error('Missing message or user') }
    const currentlyStarred = isMessageStarred(user.id, msg.id, msg.starred_by)
    const nextStarred = !currentlyStarred
    const convId = msg.conversation_id || activeConvRef.current?.id || null
    setMessageStarred(user.id, msg.id, convId, nextStarred)
    const base = Array.isArray(msg.starred_by) ? msg.starred_by : []
    const newArr = nextStarred
      ? (base.includes(user.id) ? base : [...base, user.id])
      : base.filter(id => id !== user.id)
    setMessages(prev => prev.map(m => m.id === msg.id ? { ...m, starred_by: newArr } : m))
    return { error: null }
  }, [user])

  const markAllAsRead = useCallback(async () => {
    const { error } = await supabase.from('conversation_members').update({ last_read_at: new Date().toISOString() }).eq('user_id', user.id)
    if (error) {
      console.error('Mark all read failed:', error)
      return { error }
    }
    fetchConversations()
    return { error: null }
  }, [user, fetchConversations])

  const deleteConversations = useCallback(async (conversationIds) => {
    const { error } = await supabase.from('conversation_members').delete().eq('user_id', user.id).in('conversation_id', conversationIds)
    if (error) {
      console.error('Delete conversations failed:', error)
      return { error }
    }
    if (conversationIds.includes(activeConvRef.current?.id)) setActiveConversation(null)
    fetchConversations()
    return { error: null }
  }, [user, fetchConversations])

  const reinitializeConversationKey = useCallback(async (conversationId) => {
    if (!user?.id || !conversationId) return { error: new Error('Missing user or conversation') }
    clearAutoCreateBlocked(conversationId)
    try {
      const { data: members, error: memErr } = await supabase
        .from('conversation_members')
        .select('user_id')
        .eq('conversation_id', conversationId)
      if (memErr) throw memErr

      const memberUserIds = (members || []).map(m => m.user_id)
      if (!memberUserIds.includes(user.id)) memberUserIds.push(user.id)

      await createAndDistributeConversationKey({
        conversationId,
        memberUserIds,
        myUserId: user.id,
      })
      if (activeConvRef.current?.id === conversationId) {
        await fetchMessages(conversationId)
      }
      await fetchConversations()
      return { error: null }
    } catch (error) {
      return { error }
    }
  }, [user, fetchConversations, fetchMessages])

  const reinitializeAllConversationKeys = useCallback(async () => {
    if (!user?.id) return { error: new Error('Missing user') }
    clearAutoCreateBlocked()
    try {
      const { data: memberships, error: memErr } = await supabase
        .from('conversation_members')
        .select('conversation_id')
        .eq('user_id', user.id)
      if (memErr) throw memErr

      const convIds = [...new Set((memberships || []).map(m => m.conversation_id).filter(Boolean))]
      let firstError = null
      for (const convId of convIds) {
        const { data: members } = await supabase
          .from('conversation_members')
          .select('user_id')
          .eq('conversation_id', convId)
        const memberUserIds = [...new Set([...(members || []).map(m => m.user_id), user.id])]
        try {
          await createAndDistributeConversationKey({
            conversationId: convId,
            memberUserIds,
            myUserId: user.id,
          })
        } catch (err) {
          if (!firstError) firstError = err
          // Stop immediately on RLS permission errors so we don't spam every conversation
          if (err?.code === '42501') {
            return { error: err }
          }
        }
      }
      await fetchConversations()
      if (activeConvRef.current?.id) {
        await fetchMessages(activeConvRef.current.id)
      }
      return { error: firstError }
    } catch (error) {
      return { error }
    }
  }, [user, fetchConversations, fetchMessages])

  // ---------- realtime (active conversation) ----------

  useEffect(() => {
    if (!user || !activeConversation) return

    const channel = supabase
      .channel(`messages:${activeConversation.id}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'messages',
        filter: `conversation_id=eq.${activeConversation.id}`,
      }, async (payload) => {
        if (payload.new.sender_id === user.id) return
        if (blockedByMeRef.current.has(payload.new.sender_id)) return
        const { data: msgData } = await supabase
          .from('messages')
          .select(`*, reply_to:reply_to_id (id, content, nonce, message_type, sender_id), message_reactions (id, emoji, user_id)`)
          .eq('id', payload.new.id)
          .single()
        if (msgData) {
          const { data: senderProf } = await supabase.from('profiles').select('id, display_name, avatar_url').eq('id', msgData.sender_id).maybeSingle()
          const fullMsg = { ...msgData, profiles: senderProf || null }
          const decrypted = await decryptMessageRow(fullMsg, activeConversation.id)
          setMessages(prev => prev.some(m => m.id === decrypted.id) ? prev : [...prev, decrypted])
        }
        scheduleFetchConversations()
      })
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'messages',
        filter: `conversation_id=eq.${activeConversation.id}`,
      }, (payload) => {
        setMessages(prev => prev.map(m => m.id === payload.new.id
          ? {
              ...m,
              deleted_at: payload.new.deleted_at,
              starred_by: mergeStarredBy(user.id, { ...m, starred_by: payload.new.starred_by ?? m.starred_by }),
            }
          : m
        ))
      })
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'message_reactions',
      }, (payload) => {
        const reaction = payload.new
        if (!reaction || !messagesRef.current.some(m => m.id === reaction.message_id)) return
        setMessages(prev => prev.map(m => {
          if (m.id !== reaction.message_id) return m
          const cur = m.message_reactions || []
          if (cur.some(r => r.id === reaction.id)) return m
          return { ...m, message_reactions: [...cur, { id: reaction.id, emoji: reaction.emoji, user_id: reaction.user_id }] }
        }))
      })
      .on('postgres_changes', {
        event: 'DELETE',
        schema: 'public',
        table: 'message_reactions',
      }, (payload) => {
        const oldReaction = payload.old
        if (!oldReaction?.id) return
        setMessages(prev => prev.map(m => {
          const cur = m.message_reactions || []
          if (!cur.some(r => r.id === oldReaction.id)) return m
          return { ...m, message_reactions: cur.filter(r => r.id !== oldReaction.id) }
        }))
      })
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'conversation_members',
        filter: `conversation_id=eq.${activeConversation.id}`,
      }, (payload) => {
        if (payload.new.user_id !== user.id && payload.new.last_read_at) {
          setOtherUserLastReadAt(payload.new.last_read_at)
        }
      })
      .on('broadcast', { event: 'typing' }, (payload) => {
        const senderId = payload.payload?.user_id
        if (!senderId || senderId === user.id) return
        if (blockedByMeRef.current.has(senderId)) return
        setTypingUsers(prev => ({ ...prev, [senderId]: payload.payload.display_name }))
        const existingTimer = typingTimersRef.current.get(senderId)
        if (existingTimer) clearTimeout(existingTimer)
        const timerId = setTimeout(() => {
          typingTimersRef.current.delete(senderId)
          setTypingUsers(prev => { const n = { ...prev }; delete n[senderId]; return n })
        }, 3000)
        typingTimersRef.current.set(senderId, timerId)
      })
      .subscribe()

    return () => {
      typingTimersRef.current.forEach(t => clearTimeout(t))
      typingTimersRef.current.clear()
      setTypingUsers({})
      supabase.removeChannel(channel)
    }
  }, [user, activeConversation, decryptMessageRow, scheduleFetchConversations])

  // ---------- global listener (updates sidebar even for chats not currently open) ----------

  useEffect(() => {
    if (!user) return
    const channel = supabase
      .channel('global-messages')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, async (payload) => {
        const incoming = payload.new
        const convId = incoming?.conversation_id
        if (!convId || !conversationIdsRef.current.has(convId)) return
        if (blockedByMeRef.current.has(incoming.sender_id)) return
        scheduleFetchConversations()

        // Notify recipient for incoming messages from others (unless muted)
        if (incoming.sender_id === user.id) return
        if (mutedConvIdsRef.current.has(convId)) return

        const isViewingThisChat = activeConvRef.current?.id === convId
        const tabHidden = typeof document !== 'undefined' && (document.visibilityState !== 'visible' || !document.hasFocus())
        if (isViewingThisChat && !tabHidden) return

        try {
          const conv = conversationsRef.current.find(c => c.id === convId)
          let senderName = conv?.other_user?.display_name || 'New message'
          let senderAvatar = conv?.other_user?.avatar_url || null
          if (conv?.is_group || !conv?.other_user || conv.other_user.id !== incoming.sender_id) {
            const { data: sp } = await supabase
              .from('profiles')
              .select('id, display_name, avatar_url')
              .eq('id', incoming.sender_id)
              .maybeSingle()
            if (sp) {
              const adjusted = applyContactOverrideToUser(user.id, sp)
              senderName = adjusted.display_name || senderName
              senderAvatar = adjusted.avatar_url || senderAvatar
            }
          } else {
            const adjusted = applyContactOverrideToUser(user.id, conv.other_user)
            senderName = adjusted.display_name || senderName
            senderAvatar = adjusted.avatar_url || senderAvatar
          }

          let plainContent = ''
          if (incoming.content && incoming.nonce) {
            try {
              const key = await getConversationKey({ conversationId: convId, myUserId: user.id })
              if (key) {
                plainContent = decryptText(incoming.content, incoming.nonce, key) || ''
              }
            } catch {}
          } else if (incoming.content && !incoming.nonce) {
            plainContent = incoming.content
          }

          const body = formatMessageNotificationBody({
            message_type: incoming.message_type,
            plainContent,
          })

          notifyIncomingMessage({
            userId: user.id,
            profileNotifsEnabled: profileRef.current?.notifications_enabled ?? true,
            messageId: incoming.id,
            conversationId: convId,
            senderName,
            senderAvatar,
            groupName: conv?.is_group ? conv.name : null,
            body,
            isViewingThisChat,
          })
        } catch {}
      })
      .on('postgres_changes', {
        event: 'INSERT', schema: 'public', table: 'conversation_members', filter: `user_id=eq.${user.id}`,
      }, () => {
        scheduleFetchConversations()
      })
      .on('postgres_changes', {
        event: '*', schema: 'public', table: 'blocked_users',
      }, () => {
        refreshBlockedUsers()
      })
      .subscribe()

    return () => {
      if (fetchConvosTimerRef.current) clearTimeout(fetchConvosTimerRef.current)
      supabase.removeChannel(channel)
    }
  }, [user, scheduleFetchConversations, refreshBlockedUsers])

  // ---------- presence ----------

  useEffect(() => {
    if (!user) return
    const channel = supabase.channel('online-users')
      .on('presence', { event: 'sync' }, () => {
        const state = channel.presenceState()
        setOnlineUsers(new Set(Object.keys(state)))
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await channel.track({ user_id: user.id, online_at: new Date().toISOString() })
        }
      })
    return () => supabase.removeChannel(channel)
  }, [user])

  const sendTypingIndicator = useCallback(async (conversationId, displayName) => {
    if (!user || !conversationId) return
    const channelName = `messages:${conversationId}`
    const existingChannels = supabase.getChannels?.() || []
    const channel = existingChannels.find(c => c.topic === `realtime:${channelName}`)
    if (!channel) return
    await channel.send({ type: 'broadcast', event: 'typing', payload: { user_id: user.id, display_name: displayName } })
  }, [user])

  useEffect(() => {
    if (user) {
      fetchConversations()
      refreshBlockedUsers()
    }
  }, [user, fetchConversations, refreshBlockedUsers])

  useEffect(() => {
    if (activeConversation) fetchMessages(activeConversation.id)
    else {
      setMessages([])
      setOtherUserLastReadAt(null)
    }
  }, [activeConversation, fetchMessages])

  return (
    <ChatContext.Provider value={{
      conversations, setConversations,
      activeConversation, setActiveConversation,
      messages, setMessages,
      onlineUsers,
      loadingConvos, loadingMessages,
      typingUsers,
      searchQuery, setSearchQuery,
      uploadProgress,
      otherUserLastReadAt,
      blockedByMeIds,
      blockedMeIds,
      mutedConvIds,
      disappearingMap,
      toggleMuteConversation,
      setConversationDisappearing,
      refreshBlockedUsers,
      fetchConversations,
      fetchMessages,
      sendMessage,
      sendMediaMessage,
      deleteMessage,
      reactToMessage,
      togglePinConversation,
      toggleStarMessage,
      markAllAsRead,
      deleteConversations,
      reinitializeConversationKey,
      reinitializeAllConversationKeys,
      sendTypingIndicator,
    }}>
      {children}
    </ChatContext.Provider>
  )
}

export const useChat = () => useContext(ChatContext)
