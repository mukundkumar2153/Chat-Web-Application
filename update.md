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
