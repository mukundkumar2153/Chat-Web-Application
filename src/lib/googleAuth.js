import { initializeApp, getApps, getApp } from 'firebase/app'
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  onAuthStateChanged,
  signOut as firebaseSignOut,
} from 'firebase/auth'
import firebaseConfig from '../../firebase-applet-config.json'

export const DRIVE_APPDATA_SCOPE = 'https://www.googleapis.com/auth/drive.appdata'

const app = getApps().length ? getApp() : initializeApp(firebaseConfig)
const auth = getAuth(app)

const provider = new GoogleAuthProvider()
provider.addScope(DRIVE_APPDATA_SCOPE)
provider.setCustomParameters({ prompt: 'select_account' })

let isSigningIn = false
// Keep Google OAuth access token strictly in memory (never localStorage/sessionStorage)
let cachedAccessToken = null
let cachedUser = null

export function initGoogleAuth(onAuthSuccess, onAuthFailure) {
  return onAuthStateChanged(auth, (user) => {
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
    const result = await signInWithPopup(auth, provider)
    const credential = GoogleAuthProvider.credentialFromResult(result)
    if (!credential?.accessToken) {
      throw new Error('Could not get Google Drive permission. Please try again.')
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
  return cachedUser || auth.currentUser
}

export async function signOutGoogleDrive() {
  cachedAccessToken = null
  cachedUser = null
  await firebaseSignOut(auth)
}
