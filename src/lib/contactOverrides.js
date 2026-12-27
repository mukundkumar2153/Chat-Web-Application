const OVERRIDES_PREFIX = 'wavechat_contact_overrides_'
const CLEARED_PREFIX = 'wavechat_cleared_at_'

export const CONTACT_OVERRIDES_CHANGED_EVENT = 'wavechat:contact-overrides-changed'

function emitOverridesChanged(userId) {
  try {
    window.dispatchEvent(new CustomEvent(CONTACT_OVERRIDES_CHANGED_EVENT, { detail: { userId } }))
  } catch {}
}

export function getAllContactOverrides(userId) {
  if (!userId) return {}
  try {
    const raw = JSON.parse(localStorage.getItem(`${OVERRIDES_PREFIX}${userId}`) || '{}')
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  } catch {
    return {}
  }
}

export function getContactOverride(userId, contactId) {
  if (!userId || !contactId) return null
  const all = getAllContactOverrides(userId)
  return all[contactId] || null
}

export function saveContactOverride(userId, contactId, { firstName = '', lastName = '', phoneNumber = '' }) {
  if (!userId || !contactId) return null
  const all = getAllContactOverrides(userId)
  const fn = String(firstName || '').trim()
  const ln = String(lastName || '').trim()
  const phone = String(phoneNumber || '').trim()

  if (!fn && !ln && !phone) {
    delete all[contactId]
  } else {
    all[contactId] = {
      firstName: fn,
      lastName: ln,
      displayName: `${fn} ${ln}`.trim(),
      phoneNumber: phone,
      updatedAt: new Date().toISOString(),
    }
  }

  try {
    localStorage.setItem(`${OVERRIDES_PREFIX}${userId}`, JSON.stringify(all))
  } catch {}
  emitOverridesChanged(userId)
  return all[contactId] || null
}

export function deleteContactOverride(userId, contactId) {
  if (!userId || !contactId) return
  const all = getAllContactOverrides(userId)
  delete all[contactId]
  try {
    localStorage.setItem(`${OVERRIDES_PREFIX}${userId}`, JSON.stringify(all))
  } catch {}
  emitOverridesChanged(userId)
}

export function applyContactOverrideToUser(userId, targetUser) {
  if (!userId || !targetUser?.id) return targetUser
  const ov = getContactOverride(userId, targetUser.id)
  if (!ov) return targetUser
  return {
    ...targetUser,
    ...(ov.displayName ? { display_name: ov.displayName, _hasCustomName: true } : {}),
    ...(ov.phoneNumber ? { phone_number: ov.phoneNumber, _hasCustomPhone: true } : {}),
    _original_display_name: targetUser._original_display_name || targetUser.display_name,
    _original_phone_number: targetUser._original_phone_number ?? targetUser.phone_number,
  }
}

export function getLocalClearedAt(userId, conversationId) {
  if (!userId || !conversationId) return null
  try {
    const raw = JSON.parse(localStorage.getItem(`${CLEARED_PREFIX}${userId}`) || '{}')
    return raw?.[conversationId] || null
  } catch {
    return null
  }
}

export function setLocalClearedAt(userId, conversationId, isoString = new Date().toISOString()) {
  if (!userId || !conversationId) return isoString
  try {
    const raw = JSON.parse(localStorage.getItem(`${CLEARED_PREFIX}${userId}`) || '{}')
    const next = raw && typeof raw === 'object' ? { ...raw } : {}
    next[conversationId] = isoString
    localStorage.setItem(`${CLEARED_PREFIX}${userId}`, JSON.stringify(next))
  } catch {}
  return isoString
}
