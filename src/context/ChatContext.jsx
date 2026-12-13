import { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from './AuthContext'
import { encryptText, decryptText } from '../lib/crypto'
import { getConversationKey, batchLoadConversationKeys, createAndDistributeConversationKey } from '../lib/encryption'
import { encryptAndUploadFile } from '../lib/media'
import { getRestoredMessagesMap } from '../lib/localBackupCache'

const ChatContext = createContext({})

// Fallback shown when we genuinely can't decrypt (key missing, wrong key, etc.)
const UNDECRYPTABLE = '🔒 Unable to decrypt this message'

export function ChatProvider({ children }) {
  const { user } = useAuth()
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

  const activeConvRef = useRef(null)
  useEffect(() => { activeConvRef.current = activeConversation }, [activeConversation])

  const conversationIdsRef = useRef(new Set())
  useEffect(() => { conversationIdsRef.current = new Set(conversations.map(c => c.id)) }, [conversations])

  const messagesRef = useRef([])
  useEffect(() => { messagesRef.current = messages }, [messages])

  const blockedByMeRef = useRef(new Set())
  useEffect(() => { blockedByMeRef.current = blockedByMeIds }, [blockedByMeIds])

  const fetchConvosTimerRef = useRef(null)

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
              .select('id, display_name, avatar_url, status_text, last_seen, is_online, public_key')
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

        const effectiveReadCutoff = [cm.last_read_at, cm.cleared_at]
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

        // Respect cleared_at so cleared chats don't keep showing old message previews
        if (lastMsgRaw && cm.cleared_at && new Date(lastMsgRaw.created_at) <= new Date(cm.cleared_at)) {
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

    const [{ data: memberRow }, restoredMap] = await Promise.all([
      supabase
        .from('conversation_members')
        .select('cleared_at')
        .eq('conversation_id', conversationId)
        .eq('user_id', user.id)
        .maybeSingle(),
      getRestoredMessagesMap(conversationId),
    ])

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

    if (memberRow?.cleared_at) query = query.gt('created_at', memberRow.cleared_at)

    const { data: rawMessages } = await query
    const rows = rawMessages || []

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
  }, [user, decryptMessageRow])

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
    if (!key) return { error: new Error('Encryption key unavailable for this conversation') }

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
    if (!key) return { error: new Error('Encryption key unavailable for this conversation') }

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
    await supabase.from('messages').update({ deleted_at: new Date().toISOString() }).eq('id', messageId)
    setMessages(prev => prev.map(m => m.id === messageId ? { ...m, deleted_at: new Date().toISOString() } : m))
  }, [])

  // Incremental state update for reactions (avoids re-fetching & re-decrypting all messages)
  const reactToMessage = useCallback(async (messageId, emoji) => {
    const existing = await supabase
      .from('message_reactions')
      .select('id')
      .eq('message_id', messageId)
      .eq('user_id', user.id)
      .eq('emoji', emoji)
      .maybeSingle()

    if (existing.data) {
      await supabase.from('message_reactions').delete().eq('id', existing.data.id)
      setMessages(prev => prev.map(m => m.id === messageId
        ? { ...m, message_reactions: (m.message_reactions || []).filter(r => r.id !== existing.data.id) }
        : m
      ))
    } else {
      const { data: inserted } = await supabase
        .from('message_reactions')
        .insert({ message_id: messageId, user_id: user.id, emoji })
        .select('id, emoji, user_id')
        .single()
      if (inserted) {
        setMessages(prev => prev.map(m => {
          if (m.id !== messageId) return m
          const cur = m.message_reactions || []
          if (cur.some(r => r.id === inserted.id)) return m
          return { ...m, message_reactions: [...cur, inserted] }
        }))
      }
    }
  }, [user])

  const togglePinConversation = useCallback(async (conversationId, pinned) => {
    await supabase
      .from('conversation_members')
      .update({ pinned: !pinned })
      .eq('conversation_id', conversationId)
      .eq('user_id', user.id)
    fetchConversations()
  }, [user, fetchConversations])

  const toggleStarMessage = useCallback(async (msg) => {
    const isStarred = (msg.starred_by || []).includes(user.id)
    const newArr = isStarred ? msg.starred_by.filter(id => id !== user.id) : [...(msg.starred_by || []), user.id]
    await supabase.from('messages').update({ starred_by: newArr }).eq('id', msg.id)
    setMessages(prev => prev.map(m => m.id === msg.id ? { ...m, starred_by: newArr } : m))
  }, [user])

  const markAllAsRead = useCallback(async () => {
    await supabase.from('conversation_members').update({ last_read_at: new Date().toISOString() }).eq('user_id', user.id)
    fetchConversations()
  }, [user, fetchConversations])

  const deleteConversations = useCallback(async (conversationIds) => {
    await supabase.from('conversation_members').delete().eq('user_id', user.id).in('conversation_id', conversationIds)
    if (conversationIds.includes(activeConvRef.current?.id)) setActiveConversation(null)
    fetchConversations()
  }, [user, fetchConversations])

  const reinitializeConversationKey = useCallback(async (conversationId) => {
    if (!user?.id || !conversationId) return { error: new Error('Missing user or conversation') }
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
      await fetchConversations()
      return { error: null }
    } catch (error) {
      return { error }
    }
  }, [user, fetchConversations])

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
          ? { ...m, deleted_at: payload.new.deleted_at, starred_by: payload.new.starred_by ?? m.starred_by }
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
        if (payload.payload.user_id === user.id) return
        if (blockedByMeRef.current.has(payload.payload.user_id)) return
        setTypingUsers(prev => ({ ...prev, [payload.payload.user_id]: payload.payload.display_name }))
        setTimeout(() => {
          setTypingUsers(prev => { const n = { ...prev }; delete n[payload.payload.user_id]; return n })
        }, 3000)
      })
      .subscribe()

    return () => supabase.removeChannel(channel)
  }, [user, activeConversation, decryptMessageRow, scheduleFetchConversations])

  // ---------- global listener (updates sidebar even for chats not currently open) ----------

  useEffect(() => {
    if (!user) return
    const channel = supabase
      .channel('global-messages')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (payload) => {
        const convId = payload.new.conversation_id
        if (!conversationIdsRef.current.has(convId)) return
        if (blockedByMeRef.current.has(payload.new.sender_id)) return
        scheduleFetchConversations()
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
    const existingChannels = supabase.getChannels()
    let channel = existingChannels.find(c => c.topic === `realtime:${channelName}`)
    if (!channel) {
      channel = supabase.channel(channelName)
      await channel.subscribe()
    }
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
      sendTypingIndicator,
    }}>
      {children}
    </ChatContext.Provider>
  )
}

export const useChat = () => useContext(ChatContext)
