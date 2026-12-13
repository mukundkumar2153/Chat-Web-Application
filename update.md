# Update Log (`update.md`)

> Is file me har step par user ka request aur agent ka kaam append kiya jayega (without rewriting old entries).

---

## [2026-12-13 10:34] Step 1 — Project Check & Full Codebase Analysis
- **User ne kya bola:** `"check this project ok just analysis ok"` (Sirf project analyze karne ko kaha, koi code change nahi).
- **Kya kiya:**
  - Poora codebase (`src/`, `package.json`, `vite.config.js`, `index.html`, `README.md`) inspect kiya aur `npm run build` run karke verify kiya (build pass hua, `dist/assets/index-juHvbUZo.js` `864.26 kB`).
  - Critical bugs identify kiye:
    1. **QR Device Linking (`src/lib/qrLinking.js`, `src/pages/LoginPage.jsx`):** `user.public_key` undefined hone se key unwrap fail hota hai, secondary device par Supabase auth session create nahi hota, aur `deviceName` ternary me operator precedence bug hai.
    2. **Group E2EE & Auto-Heal (`src/lib/encryption.js`, `src/components/chat/ContactInfoPanel.jsx`):** Group me naya member add karte waqt `shareKeyWithNewMember` call nahi hota, aur `getConversationKey` ka auto-heal naya key bana kar split-brain kar deta hai.
    3. **Google Drive Backup/Restore (`src/components/chat/SettingsPage.jsx`):** Backup sirf metadata + active message count save karta hai; restore sirf alert dikhata hai aur reload karta hai bina data restore kiye.
    4. **App Lock (`src/components/chat/AppLockSetupModal.jsx`, `src/components/chat/SettingsPage.jsx`):** `AppLockSetupModal` kahin import/wire nahi hai; Settings me App Lock row clickable nahi hai.
    5. **In-Chat Search (`src/pages/MainLayout.jsx`, `src/components/chat/ChatWindow.jsx`):** `MainLayout` se pass kiye gaye `searchOpen`/`setSearchOpen` props `ChatWindow` ignore karta hai.
    6. **WebRTC Calling (`src/context/CallContext.jsx`, `src/lib/webrtc.js`):** `'voice'` vs `'audio'` mismatch, caller & receiver dono `calls` table me duplicate entry dalte hain, `callStatus` dependency ki wajah se `user-call` channel baar-baar re-subscribe hota hai, hardcoded `2000ms` delay race, aur TURN server missing hai.
  - Performance, security, UI placeholders (Forward, Mute, Disappearing messages, Blocked Users, Delete Account, duplicate `section === 'chats'` in `SettingsPage.jsx`), aur missing files (`supabase_schema.sql`, `.env.example`, `public/wave.svg`, unused `framer-motion`) bhi report kiye.

---

## [2026-12-13 10:38] Step 2 — Create `update.md` Changelog File
- **User ne kya bola:** `"tum ek file bana update.md jisme mene tumhe kya bola karne ko or tumne kya kiya ye stores karna esme esme tum append karte rahna not edit full file ok taki tum or me bhi smjh sku ki kis step par kya huaa tha ok"`
- **Kya kiya:**
  - Workspace root me `update.md` create kiya aur Step 1 + Step 2 log kar diye.
  - Aage ke har task ke baad is file me sirf naya section append (`Append: true`) kiya jayega.

---

## [2026-12-13 10:42] Step 3 — Move Settings to 3-Dot Menu & Add Status Tab Between Chats and Calls
- **User ne kya bola:** `"esme setting ko upar wale 3 dot me rakh do or chat or call ke bich me status ka icon add karo usme kya ho me bad me batata hu abhi tum etna karo ok"`
- **Kya kiya:**
  - `src/components/chat/Sidebar.jsx`:
    - Bottom/nav tabs ko `Chats | Status | Calls` me update kiya (`Status` ke liye `CircleDashed` icon add kiya Chats aur Calls ke beech me, aur `Settings` tab wahan se hata diya).
    - Top-right 3-dot dropdown menu me `Settings` option (`<Settings size={15} /> Settings`) set kiya (pehle `Lock` icon ke saath `Settings & Privacy` tha).
    - `activeTab === 'status'` ke liye placeholder empty state add kiya (`Status updates will appear here`).
  - `src/pages/MainLayout.jsx`:
    - `onOpenSettings`, `Ctrl + ,`, aur `SettingsPage` `onBack` me `setActiveTab('settings')` hataya taaki `activeTab` sirf `chats` / `status` / `calls` rahe, aur kisi bhi nav tab par click karne par Settings panel clean tarike se close ho jaye.
  - `npm run build` run karke verify kiya (build pass).

---

## [2026-12-13 10:47] Step 4 — Prioritized Issues List Shared
- **User ne kya bola:** `"ho gaya ab tum list karo ki tumhe kya issues laga es project me"`
- **Kya kiya:**
  - Project ke saare verified issues ko priority-wise (Critical, Security, Performance/Data, Incomplete UI/UX, Repo Hygiene) list kiya — including sidebar chat preview me raw encrypted base64 ciphertext dikhne wala bug jab conversation key `null` ho.

---

## [2026-12-13 10:57] Step 5 — Fix QR Linking, Drive Backup/Restore, WebRTC Calls, Contact Search, Security & Performance Bugs
- **User ne kya bola:** `"1 QR Device Linking flow broken hai / 2 Google Drive Backup / Restore adhura hai / 3 WebRTC Calling bugs / 4 Contact Info se In-Chat Search kaam nahi karta / fixed all Security Issues / fixed all Performance & Data Bugs / baki ke changes ye verify karne ke me bolta hu ok"`
- **Kya kiya:**
  1. **QR Device Linking (`src/lib/qrLinking.js`, `src/components/chat/QRLinkModal.jsx`, `src/components/chat/QRScanModal.jsx`, `src/components/chat/SettingsPage.jsx`, `src/pages/LoginPage.jsx`):**
     - `QRLinkModal` ko `profile` pass kiya taaki `primaryPublicKey` sahi aaye (`user.public_key` undefined bug fix).
     - `startPrimaryQRSession` me crypto-random `sessionId`, `expiresAt` expiry validation, aur explicit **Approve / Decline** prompt UI add kiya (auto-approve hataya).
     - `LoginPage` QR scan (`needsSession={true}`) ke liye encrypted payload me session transfer + `supabase.auth.setSession` support add kiya aur `deviceName` ternary precedence bug fix kiya.
     - `QRScanModal` retry par full page reload ki jagah clean scanner reset + 45s timeout add kiya.
  2. **Google Drive Backup & Restore (`src/lib/googleDrive.js`, `src/lib/localBackupCache.js`, `src/components/chat/SettingsPage.jsx`, `src/context/ChatContext.jsx`):**
     - Backup ab sabhi conversations ke messages decrypt karke (+ local E2EE private key if available) passphrase se AES-GCM encrypt karke Drive AppData me upload karta hai.
     - Restore ab backup decrypt karke missing local E2EE private key restore karta hai aur decrypted messages ko IndexedDB (`wavechat_backup_db`) me save karta hai jise `ChatContext` undecryptable messages ke fallback ke roop me use karta hai.
     - Drive UI me last backup timestamp/size aur accurate progress/count messages add kiye.
  3. **WebRTC Calling (`src/context/CallContext.jsx`, `src/lib/webrtc.js`, `src/components/chat/ChatWindow.jsx`):**
     - `callType` ko `'audio'` / `'video'` par normalize kiya (`ChatWindow` me `'voice'` -> `'audio'`).
     - `saveCallRecord` sirf caller side se aur single-insert guard ke saath run hota hai (duplicate call logs fix).
     - Incoming ring listener ki dependency `[user?.id]` kar di (`callStatusRef` use karke) taaki har state change par channel re-subscribe na ho, aur active call ke dauran incoming call par `SIGNAL.BUSY` bheja.
     - Blind `2000ms` delay hata kar `SIGNAL.READY` handshake + `subscribeSignaling` await add kiya; `processOffer` me premature `connected`/timer hata kar actual ICE connection par shift kiya; `webrtc.js` me optional `VITE_TURN_*` env support + `iceCandidatePoolSize: 10` add kiya.
  4. **Contact Info In-Chat Search (`src/components/chat/ChatWindow.jsx`):**
     - `ChatWindow` me `MainLayout` ke `searchOpen` / `setSearchOpen` props wire kiye aur conversation switch par search reset kiya.
  5. **Security Issues (`src/lib/appLock.js`, `src/components/chat/AppLockScreen.jsx`, `src/components/chat/AppLockSetupModal.jsx`, `src/lib/crypto.js`, `src/context/AuthContext.jsx`, `src/lib/passphraseWords.js`, `src/lib/keyBackup.js`, `src/context/ChatContext.jsx`):**
     - App Lock PIN ab plaintext ki jagah salted PBKDF2-SHA256 hash me store hota hai (legacy plaintext PIN verify par auto-migrate hota hai).
     - `crypto.js` me `isValidSecretKey` validation aur `AuthContext.signOut()` par `clearKeyCache()` add kiya.
     - Recovery passphrase wordlist ko `src/lib/passphraseWords.js` me 2048 unique words (11 bits/word = 132 bits entropy, `Uint16Array` bitmask, zero modulo bias) par expand kiya.
     - `blocked_users` ko `ChatContext` aur `ChatWindow` me enforce kiya (blocked user ko message/media send block, realtime incoming message/typing ignore, aur blocked notice banner).
  6. **Performance & Data Bugs (`src/context/ChatContext.jsx`, `src/lib/encryption.js`, `src/components/chat/NewChatModal.jsx`, `src/components/chat/ContactInfoPanel.jsx`, `src/components/chat/StarredMessagesModal.jsx`):**
     - `fetchConversations` ko batched queries me refactor kiya (N+1 storm fix) + realtime `fetchConversations` debounce (`250ms`).
     - Sidebar aur `StarredMessagesModal` me key missing / decrypt fail par raw base64 ciphertext dikhne ka bug fix kiya (`'🔒 Unable to decrypt this message'`).
     - `cleared_at` ko `last_message` aur `unread_count` me respect kiya; `members_count` populate kiya; group chat switch par `otherUserLastReadAt` reset kiya.
     - `reactToMessage` aur `message_reactions` realtime listener ko incremental state updates par shift kiya (poora thread re-fetch/re-decrypt hataya).
     - `NewChatModal` DM check ko single batched `.in()` query me convert kiya.
     - `ContactInfoPanel` me `addMemberToGroup` ke andar `shareKeyWithNewMember` wire kiya aur `encryption.js` ke auto-heal ko guard kiya taaki existing encrypted chats par split-brain key na bane.
  - `npm run build` run karke verify kiya (build pass in 4.50s).

---

## [2026-12-13 11:01] Step 6 — Commit & Push Changes to GitHub
- **User ne kya bola:** `"push on gith hub ok"`
- **Kya kiya:**
  - Saare modified/added files (`src/`, `update.md`) stage aur commit karke `origin/main` (`https://github.com/mukundkumar2153/Chat-Web-Application.git`) par push kiya.

---

## [2026-12-13 11:15] Step 7 — Fix Mobile LoginPage QR Scan Camera & Pairing Errors
- **User ne kya bola:** `"issues jab me linked device ke option se qr phone ke login page se scann kar raha hu to waha error aa raha hai fix that"`
- **Kya kiya:**
  - `src/components/chat/QRScanModal.jsx`:
    - `React.StrictMode` double-mount camera start/stop race condition fix kiya (`cancelled` flag + serialized cleanup).
    - `{ facingMode: 'environment' }` fail hone par `Html5Qrcode.getCameras()` fallback add kiya.
    - Non-HTTPS (`!window.isSecureContext`) par phone browser me camera block hone ki wajah dikhai aur 2 fallback options add kiye: **Scan QR from Photo / Screenshot** (`html5Qrcode.scanFile` + mobile camera capture) aur **Paste Pairing Code**.
  - `src/components/chat/QRLinkModal.jsx`:
    - QR canvas drawing ko `useEffect` me shift kiya taaki Decline/Reload ke baad bhi QR dubara render ho (`canvasRef` null bug fix).
    - `Copy Pairing Code` button add kiya fallback ke liye.
  - `src/lib/qrLinking.js`:
    - `qrDataString.trim()`, `CHANNEL_ERROR`/`TIMED_OUT` realtime failure handling, aur `approve()` me expiring session ke liye `refreshSession()` check add kiya.
  - `npm run build` run karke verify kiya.

---

## [2026-12-13 11:16] Step 8 — Run Dev Server on Local Network
- **User ne kya bola:** `"es ko tum mere network me run karo"`
- **Kya kiya:**
  - Wi-Fi LAN IP check kiya (`192.168.1.2`) aur `npx vite --host 0.0.0.0 --port 5173` background daemon ke roop me start kiya taaki desktop (`http://localhost:5173`) aur phone (`http://192.168.1.2:5173`) dono par access ho sake.

---

## [2026-12-13 11:25] Step 9 — Support Clickable QR URLs (Phone Camera / Lens) + 180s Expiry
- **User ne kya bola:** `"scan karne ke bad badd ye mil raha hai {"sessionId":"qr_4844bd3d91ebf277cd45f3cc2f22d973","userId":"866c95aa-84b7-4621-9c2a-7c053b119631","displayName":"Mukund 😂😂","expiresAt":1797141127720}"`
- **Kya kiya:**
  - `src/lib/qrLinking.js`:
    - Non-localhost host (jaise `http://192.168.1.2:5173` ya production domain) par QR code ab clickable URL (`<origin>/login?qr=<base64url>`) encode karta hai taaki phone ke native Camera / Google Lens se scan karne par seedha WaveChat browser me open ho aur auto-pair ho (raw JSON text na dikhe).
    - `decodeQrPayload` dono formats (clickable URL aur raw JSON) parse karta hai.
    - QR expiry `60s` se badha kar `180s` (3 minutes) kar di.
  - `src/pages/LoginPage.jsx` & `src/components/chat/QRScanModal.jsx`:
    - `?qr=` query param aane par `LoginPage` automatically `QRScanModal` ko `initialQrData` ke saath open karke auto-pairing start karta hai.
    - Image upload input se `capture="environment"` hataya taaki phone par Camera aur Gallery/Screenshot dono options milein.
  - `npm run build` run karke verify kiya.

---

## [2026-12-13 11:29] Step 10 — Fix Phone Error After Laptop QR Approval
- **User ne kya bola:** `"scan hone ke bad laptop me tick aaya but phone me error aaya"`
- **Kya kiya:**
  - `src/lib/crypto.js` & `src/lib/qrLinking.js`:
    - `derivePublicKeyFromSecret(primarySecretKey)` add kiya taaki `approve-link` me `primaryPublicKey` hamesha `primarySecretKey` se mathematically match kare (agar `profile.public_key` stale/out-of-sync ho toh bhi phone par `unwrapKeyForMe` fail na ho).
    - `approve-link` broadcast ka return status verify kiya (`sendRes !== 'ok'`).
  - `src/components/chat/QRScanModal.jsx`:
    - `initialQrData` (`?qr=` URL) flow me `React.StrictMode` double-mount bug fix kiya (pehle unmount cleanup `cleanupPairRef` channel ko remove kar deta tha aur `isScanningRef` `true` rehne se 2nd mount reconnect nahi karta tha). Ab 60ms debounced start + clean unmount reset hai.
  - `npm run build` run karke verify kiya.

---

## [2026-12-13 11:35] Step 11 — Fix Missing Sidebar Chat List & Add Re-sync Chat Key
- **User ne kya bola:** `"yaha par mere chat nahi dikh raha fix"` (screenshot me sidebar me `"No conversations yet"` dikh raha tha aur open chat me `"Unable to decrypt"` / `"Encryption key unavailable"` tha).
- **Kya kiya:**
  - `src/context/ChatContext.jsx`:
    - `fetchConversations` ki primary `conversation_members` query se `cleared_at` hata kar alag optional `try/catch` lookup me shift kiya taaki DB me `cleared_at` column missing hone par poori sidebar query fail na ho.
    - `memErr` check add kiya taaki query error par `conversations` ko blank `[]` se overwrite na kare.
    - `reinitializeConversationKey(conversationId)` add kiya.
  - `src/lib/encryption.js`:
    - `createAndDistributeConversationKey` me `.insert` ki jagah `.upsert(..., { onConflict: 'conversation_id,user_id' })` use kiya taaki stuck chats ka key cleanly re-sync ho sake.
  - `src/components/chat/ChatWindow.jsx`:
    - `"Encryption key unavailable"` error ke saath **Re-sync Chat Key** button add kiya.
  - `npm run build` run karke verify kiya.

---

## [2026-12-13 11:41] Step 12 — Build Interactive FAQ, Contact Us (Gmail) & Comprehensive Privacy Policy
- **User ne kya bola:** `"Settings page mein Help and Feedback ka option hai. Wahan par teen options hain: FAQ, Contact Us, aur Privacy Policy. In sabhi ko functional kar do taaki user zyada se zyada interactive ho sake is application se. FAQ mein 15-20 questions daal do. Contact Us mein mera email ID use karke Gmail se contact karwa dena. Privacy Policy mein 10-15 pages ka content add kar do ki kya-kya hone wala hai aur kya security provide karte hain. ok build this"`
- **Kya kiya:**
  - `src/data/helpContent.js` create kiya:
    - **18 FAQs** (Encryption, Devices & Backup, Privacy, Messaging & Calls categories me).
    - **14-section comprehensive Privacy & Security Policy** + 6-card `SECURITY_HIGHLIGHTS` summary (X25519, XSalsa20-Poly1305, AES-256-GCM PBKDF2, WebRTC DTLS-SRTP, Google Drive `drive.appdata`, salted PIN hashing, data retention, user rights, subprocessors).
  - `src/components/chat/HelpViews.jsx` create kiya:
    - `FaqView`: Live search, category filter pills, Expand/Collapse all, accordion cards, aur per-question helpfulness (`Yes`/`No`) micro-feedback + Contact CTA.
    - `ContactUsView`: `mukundkumar2153@gmail.com` direct email card + Copy button, topic & priority selector, Subject/Message form, non-sensitive diagnostics toggle, **Send via Gmail** (`mail.google.com/mail/?view=cm...`), **Default Mail App** (`mailto:`), aur **Copy Message**.
    - `PrivacyPolicyView`: Scroll reading-progress bar, live search, Print/PDF button, Security At A Glance grid, interactive Table of Contents (smooth jump-to-section), aur collapsible 14-section policy reader.
  - `src/components/chat/SettingsPage.jsx`:
    - Help & Support section me `helpSubPage` state (`'faq' | 'contact' | 'privacy'`) aur sub-page back navigation wire kiya.
  - `npm run build` run karke verify kiya.

---

## [2026-12-13 11:44] Step 13 — Fix Privacy Policy Scroll Clipping, Width & Print Layout
- **User ne kya bola:** `"Privacy Policy mein thoda issue hua hai, woh fix kar do."`
- **Kya kiya:**
  - `src/components/chat/HelpViews.jsx`:
    - `PrivacyPolicyView` se nested `maxHeight: 'calc(100vh - 130px)'` aur `overflowY: 'auto'` hataya (jiski wajah se flex column ke andar `.settings-section` cards shrink/clip ho rahe the).
    - Reading progress bar ko parent `.settings-page` scroll event se attach kiya.
    - **Expand/Collapse all sections** aur **Save .txt** download buttons add kiye.
  - `src/components/chat/SettingsPage.jsx`:
    - Privacy Policy view ke liye `.settings-body` ki `maxWidth` `780px` ki taaki lamba document comfortably read ho sake.
  - `src/index.css`:
    - `@media print` rules add kiye taaki **Print / PDF** par saare 14 sections bina cut/clip hue print hon.
  - `npm run build` run karke verify kiya.

---

## [2026-12-13 11:44] Step 14 — Commit & Push Latest Fixes & Help Section to GitHub
- **User ne kya bola:** `"github par upload kar do"`
- **Kya kiya:**
  - QR mobile pairing fixes, sidebar chat list fix + Re-sync Chat Key, interactive FAQ / Gmail Contact Us / 14-section Privacy Policy, aur `update.md` ko commit karke `origin/main` par push kiya.

---

## [2026-12-13 11:58] Step 15 — Restore Classic EncryptionKeyMissingBanner & Detect Key Mismatch
- **User ne kya bola:** `"mujhe ye bata raha hai but pahle to kuch or hi aata tha jab aisa kuch hota hai vesa hi karo"` (bottom me `Re-sync Chat Key` button ki jagah pehle wala `EncryptionKeyMissingBanner` chahiye).
- **Kya kiya:**
  - `src/context/AuthContext.jsx`:
    - `ensureEncryptionKeys` me ab sirf `hasPrivateKey(userId)` nahi balki `derivePublicKeyFromSecret(getPrivateKey(userId)) === profileData.public_key` bhi verify hota hai—agar local key missing ya mismatched ho toh `encryptionStatus = 'missing-local-key'` set hota hai.
    - `resetEncryptionKeys` me `clearKeyCache()` add kiya.
  - `src/components/chat/ChatWindow.jsx`:
    - Bottom `fileError` bar se `Re-sync Chat Key` button hata kar pehle jaisa clean error bar rakha.
    - Top `EncryptionKeyMissingBanner` (`🔑 Encryption Key Missing on this Device` — **Restore via Passphrase**, **Scan QR Code**, **Reset Key**) ab missing/mismatched local key, undecryptable messages, ya conversation key error par dikhta hai, aur **Reset Key** active chat ki conversation key ko bhi re-initialize karta hai.
  - `npm run build` run karke verify kiya.

---

## [2026-12-13 12:00] Step 16 — Commit & Push Key Mismatch & Classic Banner Fix to GitHub
- **User ne kya bola:** `"git par push karo"`
- **Kya kiya:**
  - `src/context/AuthContext.jsx`, `src/components/chat/ChatWindow.jsx`, aur `update.md` ko commit karke `origin/main` par push kiya.
