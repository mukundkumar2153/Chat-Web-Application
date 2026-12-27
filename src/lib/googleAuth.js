import {
  GoogleAuthProvider,
  signInWithPopup,
  onAuthStateChanged,
  signOut as firebaseSignOut,
} from 'firebase/auth'
import { firebaseAuth } from './firebase'

export const DRIVE_APPDATA_SCOPE = 'https://www.googleapis.com/auth/drive.appdata'

const provider = new GoogleAuthProvider()
provider.addScope(DRIVE_APPDATA_SCOPE)
provider.setCustomParameters({ prompt: 'select_account' })

let isSigningIn = false
// Keep Google OAuth access token strictly in memory (never localStorage/sessionStorage)
let cachedAccessToken = null
let cachedUser = null

export function initGoogleAuth(onAuthSuccess, onAuthFailure) {
  return onAuthStateChanged(firebaseAuth, (user) => {
    if (user) {
      cachedUser = user
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken)
      } else if (!isSigningIn) {
        cachedAccessToken = null
        onAuthFailure?.(user)
      }
    } else {
      cachedUser = null
      cachedAccessToken = null
      onAuthFailure?.(null)
    }
  })
}

export async function signInWithGoogleDrive() {
  try {
    isSigningIn = true
    const result = await signInWithPopup(firebaseAuth, provider)
    const credential = GoogleAuthProvider.credentialFromResult(result)
    if (!credential?.accessToken) {
      throw new Error('Could not get Google permission. Please try again.')
    }
    cachedUser = result.user
    cachedAccessToken = credential.accessToken
    return { user: result.user, accessToken: cachedAccessToken }
  } finally {
    isSigningIn = false
  }
}

export function getGoogleAccessToken() {
  return cachedAccessToken
}

export function clearGoogleAccessToken() {
  cachedAccessToken = null
}

export function getGoogleUser() {
  return cachedUser || firebaseAuth.currentUser
}

export async function signOutGoogleDrive() {
  cachedAccessToken = null
  cachedUser = null
  await firebaseSignOut(firebaseAuth)
}
