export const SUPPORT_EMAIL = 'mukundkumar2153@gmail.com'

export const FAQ_CATEGORIES = [
  'All',
  'Encryption',
  'Devices & Backup',
  'Privacy',
  'Messaging & Calls',
]

export const FAQ_ITEMS = [
  {
    id: 'e2ee-how',
    category: 'Encryption',
    question: 'How does End-to-End Encryption (E2EE) work in WaveChat?',
    answer:
      'Every WaveChat account generates a long-term X25519 identity keypair locally on your device. Your public key is shared on your profile, while your private key stays exclusively in your browser storage. Each 1-on-1 or group conversation gets a unique 256-bit symmetric key (XSalsa20-Poly1305 via TweetNaCl nacl.secretbox) wrapped individually for every member using nacl.box. All messages, replies, and media bytes are encrypted on your device before ever reaching Supabase servers.',
  },
  {
    id: 'unable-to-decrypt',
    category: 'Encryption',
    question: 'Why do I see "Unable to decrypt this message" in a chat?',
    answer:
      'This appears when the local encryption private key needed to unwrap that conversation’s symmetric key is missing or does not match the keypair used when the chat was created (for example, after clearing browser data, logging in on a new device, or resetting encryption keys). You can restore your original key via Settings → Account → 12-Word Recovery Passphrase, scan a QR code from an already-logged-in device, restore from Google Drive backup, or click "Re-sync Chat Key" to establish a fresh key for new messages.',
  },
  {
    id: 'security-code',
    category: 'Encryption',
    question: 'What is the Security Code in Account Settings and how do I verify it?',
    answer:
      'Your Security Code is a human-readable 128-bit hexadecimal fingerprint of your X25519 public key (visible in Settings → Account → Security code). You can compare this fingerprint out-of-band with your contacts to confirm their identity key has not changed.',
  },
  {
    id: 'reset-keys',
    category: 'Encryption',
    question: 'What happens if I reset my encryption keys?',
    answer:
      'Resetting encryption keys generates a brand-new X25519 identity keypair on your current device and publishes the new public key to your profile. Because older conversation keys were asymmetrically wrapped for your previous public key, past messages will remain unreadable unless you restore your previous private key from a 12-word passphrase backup or a linked device.',
  },
  {
    id: 'qr-link',
    category: 'Devices & Backup',
    question: 'How do I link another phone or computer using QR Code?',
    answer:
      'On your already signed-in primary device, open Settings → Linked Devices → Link a Device to display a temporary QR code (valid for 3 minutes). On your new device’s login screen, tap "Link Device via QR Code" (or scan the QR with your phone camera if using a network/HTTPS URL). Your primary device will ask you to explicitly Approve or Decline before transferring your encrypted private key and session.',
  },
  {
    id: 'qr-camera-fallback',
    category: 'Devices & Backup',
    question: 'What if the live camera does not open when scanning the QR code?',
    answer:
      'Mobile browsers block live camera access on non-HTTPS local URLs (such as plain http://192.168.x.x). In the scanner modal, use "Scan QR from Photo / Screenshot" to take a photo or pick a QR screenshot, or tap "Copy Pairing Code" on your primary device and paste it under "Paste Code" on the new device.',
  },
  {
    id: 'unlink-device',
    category: 'Devices & Backup',
    question: 'How do I view or unlink previously connected devices?',
    answer:
      'Go to Settings → Linked Devices to view all recorded devices along with their link date. Click "Unlink" next to any device to remove it from your linked devices list.',
  },
  {
    id: 'passphrase-backup',
    category: 'Devices & Backup',
    question: 'How does the 12-Word Recovery Passphrase protect my account?',
    answer:
      'In Settings → Account → 12-Word Recovery Passphrase, WaveChat generates 12 random words from a 2048-word dictionary using window.crypto.getRandomValues (132 bits of entropy). Your private key is encrypted locally using PBKDF2-HMAC-SHA256 (100,000 iterations with a random 16-byte salt) and AES-256-GCM before uploading the ciphertext to Supabase. Neither WaveChat nor the database can decrypt your key without your 12 words.',
  },
  {
    id: 'gdrive-backup',
    category: 'Devices & Backup',
    question: 'How does Google Drive Chat Backup & Restore work?',
    answer:
      'In Settings → Chats → Google Drive Chat Backup, connect your Google account using the restricted drive.appdata scope (WaveChat can only access its own hidden app folder, never your personal Drive files). Your conversations, decrypted message history, and local E2EE private key are bundled, encrypted with your 12-word passphrase via AES-256-GCM, and saved as wavechat_backup.enc. When you restore, your private key (if missing) and backed-up messages are recovered locally.',
  },
  {
    id: 'gdrive-privacy',
    category: 'Devices & Backup',
    question: 'Can Google or WaveChat read my Google Drive backup?',
    answer:
      'No. Because the backup archive is encrypted on your device using your recovery passphrase (PBKDF2 + AES-256-GCM) prior to upload, the file stored in Google Drive AppData is opaque ciphertext.',
  },
  {
    id: 'app-lock',
    category: 'Privacy',
    question: 'How does App Lock PIN protect my WaveChat session?',
    answer:
      'When App Lock is enabled, WaveChat requires your 4-digit PIN whenever you open a new browser tab or session. Your PIN is never stored in plaintext—it is salted with 16 random bytes and hashed using 100,000 iterations of PBKDF2-SHA256 in local storage.',
  },
  {
    id: 'read-receipts',
    category: 'Privacy',
    question: 'How do Read Receipts and custom tick colors work?',
    answer:
      'Single check means sent, grey double check means delivered to the server, and colored double check means the recipient has opened and read the conversation. You can toggle Read Receipts on or off and customize the read tick color in Settings → Chats.',
  },
  {
    id: 'block-report',
    category: 'Privacy',
    question: 'What happens when I block or report a contact?',
    answer:
      'Blocking a contact in Contact Info adds them to your blocked list. WaveChat prevents sending messages or media to blocked contacts, ignores incoming real-time message and typing updates from them, and displays a blocked indicator in the conversation.',
  },
  {
    id: 'privacy-visibility',
    category: 'Privacy',
    question: 'Who can see my Last Seen and Profile Photo?',
    answer:
      'Under Settings → Privacy, you can configure Last Seen and Profile Photo visibility between Everyone, Contacts, and Nobody, and manage whether others have permission to record voice or video calls with you.',
  },
  {
    id: 'media-limits',
    category: 'Messaging & Calls',
    question: 'What file types and sizes can I send in WaveChat?',
    answer:
      'You can send images (JPG, PNG, GIF, WEBP), videos (MP4, WEBM, MOV), voice notes (WEBM, OGG, MP3, WAV), and documents (PDF, DOC/DOCX, XLS/XLSX, PPT/PPTX, TXT, ZIP, CSV) up to 25 MB per file. Large images are automatically resized/compressed client-side before encryption and upload.',
  },
  {
    id: 'message-features',
    category: 'Messaging & Calls',
    question: 'What interactive features are supported on messages?',
    answer:
      'Hover over any message (or long-press on mobile) to react with quick emojis or the full emoji picker, reply/quote a specific message, star important messages to view later in Starred Messages, or delete your sent messages. You can also drag-and-drop files directly into the chat window.',
  },
  {
    id: 'calls-webrtc',
    category: 'Messaging & Calls',
    question: 'How do voice and video calls work, and are they peer-to-peer?',
    answer:
      'WaveChat calls use WebRTC for real-time audio and video streaming directly between peers (encrypted via DTLS/SRTP), while call setup signaling (ring, ready, offer, answer, ICE candidates, hangup/busy) runs over Supabase Realtime broadcast channels. Call duration and status metadata are saved to your Calls tab.',
  },
  {
    id: 'keyboard-shortcuts',
    category: 'Messaging & Calls',
    question: 'What keyboard shortcuts are available on desktop?',
    answer:
      'Press Ctrl + N for a new chat, Ctrl + G for a new group, Ctrl + , to open Settings, Ctrl + Shift + M to mark all chats read, Ctrl + / to search inside the current chat, Alt + ↑ / ↓ to switch conversations, Enter or Ctrl + Enter to send, Shift + Enter for a new line, and Esc to close panels or modals.',
  },
]

export const SECURITY_HIGHLIGHTS = [
  { label: 'Messaging Cipher', value: 'XSalsa20-Poly1305 (TweetNaCl)' },
  { label: 'Key Exchange', value: 'X25519 ECDH (nacl.box)' },
  { label: 'Backup Encryption', value: 'AES-256-GCM + PBKDF2 (100k)' },
  { label: 'Calls Transport', value: 'WebRTC DTLS-SRTP Peer-to-Peer' },
  { label: 'Drive Scope', value: 'Restricted appDataFolder Only' },
  { label: 'PIN Storage', value: 'Salted PBKDF2-SHA256 Hash' },
]

export const PRIVACY_POLICY_SECTIONS = [
  {
    id: 'intro',
    title: '1. Introduction, Scope & Acceptance',
    summary: 'Overview of WaveChat’s privacy-first mission and what this policy governs.',
    paragraphs: [
      'Welcome to WaveChat ("WaveChat", "we", "our", or "us"). This Privacy & Security Policy explains in full detail how information is collected, encrypted, processed, stored, transmitted, backed up, and deleted when you use the WaveChat web application, mobile browser experience, real-time messaging platform, media sharing tools, voice/video calling features, and cloud backup integrations.',
      'WaveChat is engineered around a strict data-minimization and client-side cryptography model. Unlike traditional messaging platforms where message bodies and attachments are stored in plaintext or encrypted only at rest with server-held keys, WaveChat performs end-to-end cryptographic operations directly inside your browser before data ever leaves your device.',
      'By creating an account, signing in via email/password or OTP, linking a device via QR code, or sending messages through WaveChat, you acknowledge the practices described in this policy. If you do not agree with any aspect of how WaveChat handles technical metadata or cryptographic keys, you may discontinue use and request deletion of your account data at any time.',
      'This document covers all core modules of the platform: Authentication & Profiles, End-to-End Encrypted Messaging, Encrypted Media Storage, Multi-Device QR Pairing, Passphrase Key Backups, Google Drive AppData Backups, WebRTC Voice/Video Calls, Local Browser Storage & App Lock, and Third-Party Subprocessors.',
    ],
  },
  {
    id: 'principles',
    title: '2. Core Privacy Principles & Zero-Knowledge Philosophy',
    summary: 'How we separate server-visible routing metadata from client-only secret content.',
    paragraphs: [
      'Zero-Knowledge Content Handling: WaveChat’s servers and database infrastructure act purely as a relay and encrypted blob store. Because conversation symmetric keys are wrapped exclusively for each participant’s X25519 public key and unwrapped only inside each participant’s browser memory, server operators cannot read your message text, inspect your thumbnails, or open your uploaded images, videos, voice notes, or documents.',
      'Private Keys Never Leave Your Device Unencrypted: Your identity secret key is generated locally in your browser using cryptographically secure randomness. It is never transmitted in plaintext to WaveChat servers. When backed up to Supabase or Google Drive, it is first encrypted client-side with a user-controlled 12-word recovery passphrase.',
      'Minimal Telemetry & Zero Ad Tracking: WaveChat does not embed third-party advertising SDKs, behavioral ad trackers, cross-site profiling pixels, or data-broker integrations. We do not sell, rent, or monetize your social graph, message timestamps, or profile details.',
      'User Agency & Transparency: We explicitly document both our cryptographic guarantees and honest architectural limitations—such as static conversation keys without Double Ratchet forward secrecy—so you can make informed security decisions.',
    ],
  },
  {
    id: 'data-collected',
    title: '3. Information We Collect & How Each Category Is Used',
    summary: 'Detailed breakdown of account, profile, social graph, and encrypted content data.',
    paragraphs: [
      'Account & Authentication Data: When you register or sign in, Supabase Auth processes your email address, salted password hash (if password sign-in is used), one-time verification codes (OTP), session JWTs, and refresh tokens. Your email address is used strictly for authentication, password recovery, account verification, and support inquiries you initiate.',
      'Profile Information: During profile setup and updates, you choose a display name, optional status/bio text, and optional profile avatar image. You also hold a public X25519 encryption key stored on your profile row so contacts can wrap conversation keys for you. Privacy preferences (such as Last Seen visibility, Profile Photo visibility, Notification toggle, and Call Recording permissions) are stored on your profile record.',
      'Conversation & Social Graph Metadata: To deliver messages to the right recipients, the database stores conversation IDs, group names, group avatar URLs, membership lists (user IDs and admin/member roles), pinned state, read timestamps (last_read_at), optional cleared_at markers, contact nicknames you assign privately, and your blocked users list.',
      'Encrypted Content & Reactions: Message rows store ciphertext (content), a 24-byte random nonce, message type (text, image, video, voice, document), reply references, soft-delete timestamps (deleted_at), starred user IDs, encrypted thumbnail blobs, and emoji reactions. Media files reside in a private storage bucket as opaque encrypted binary blobs (.enc) with random filenames.',
      'Device & Call Metadata: When you link a device via QR code, a record in linked_devices stores the device name, ephemeral device ID, temporary pairing public key, and link timestamp. When you place or receive calls, the calls table logs caller ID, receiver ID, conversation ID, call type (audio/video), call outcome (completed, missed, declined, failed), and call duration in seconds.',
    ],
  },
  {
    id: 'e2ee-architecture',
    title: '4. End-to-End Encryption (E2EE) Cryptographic Architecture',
    summary: 'Deep dive into X25519 identity keys, nacl.secretbox conversation keys, and limitations.',
    paragraphs: [
      'Identity Keypair Generation: On first profile initialization, your browser calls nacl.box.keyPair() (Curve25519 / X25519) to create a 32-byte public key and a 32-byte private key. The public key is Base64-encoded and uploaded to your profile; the private key is stored locally in browser storage under a user-scoped key.',
      'Conversation Symmetric Key Distribution: When a 1-on-1 chat or group chat is created, the creator generates a fresh 32-byte random symmetric key via nacl.randomBytes(32). For every participant in the conversation, that symmetric key is asymmetrically encrypted ("wrapped") using nacl.box(key, nonce, memberPublicKey, creatorPrivateKey) and stored in conversation_keys. Only a participant holding the matching private key can unwrap the symmetric key with nacl.box.open.',
      'Message Encryption & Authentication: Every outgoing text message, filename, and media thumbnail is UTF-8 encoded and encrypted with nacl.secretbox (XSalsa20 stream cipher + Poly1305 MAC authentication) using the conversation key and a fresh 24-byte cryptographic nonce per item. Poly1305 ensures both confidentiality and tamper-detection: any modification to ciphertext or nonce causes decryption to fail cleanly rather than producing corrupted output.',
      'Identity Verification: Users can view a 128-bit hexadecimal Security Code derived from their public key inside Settings → Account. Comparing this fingerprint directly with a contact lets you verify that no third party substituted a different public key.',
      'Honest Security Limitations: WaveChat prioritizes auditability and simplicity over full Signal Double Ratchet complexity. Currently, each conversation uses one persistent symmetric key rather than per-message ephemeral ratcheting, meaning WaveChat does not automatically provide forward secrecy or automatic key rotation when a group member is removed. If a user’s device is compromised via malicious browser extensions or XSS, keys present in browser memory or localStorage could be accessed.',
    ],
  },
  {
    id: 'media-security',
    title: '5. Encrypted Media, Thumbnails & File Storage',
    summary: 'How photos, videos, voice notes, and documents are compressed and encrypted before upload.',
    paragraphs: [
      'Client-Side Pre-Processing: Before encryption, images larger than 1600px or 600 KB (excluding animated GIFs) are resized and compressed in-browser using HTML5 Canvas to reduce bandwidth while preserving visual clarity. Small 240px preview thumbnails for images and videos are generated locally on your device.',
      'Byte-Level File Encryption: WaveChat validates allowed file extensions and enforces a 25 MB maximum upload limit. Raw file bytes are read into an ArrayBuffer and encrypted with nacl.secretbox using the conversation’s symmetric key and a unique 24-byte file_nonce. Even the original filename and preview thumbnail are encrypted separately using encryptText before being written to the database.',
      'Opaque Cloud Storage: Encrypted binary blobs are uploaded to Supabase Storage’s private chat-media bucket under randomized .enc paths with generic application/octet-stream headers. Neither storage logs nor bucket administrators can infer file names, image contents, or audio recordings from the stored objects.',
      'On-Device Decryption & Memory Cleanup: When viewing media, the encrypted blob is downloaded, authenticated, and decrypted inside your browser into a temporary Blob URL. MediaBubble components revoke these temporary object URLs on unmount to avoid lingering unencrypted files in browser memory.',
    ],
  },
  {
    id: 'recovery-backup',
    title: '6. 12-Word Recovery Passphrase & Encrypted Cloud Key Backup',
    summary: 'Zero-knowledge key recovery using PBKDF2-SHA256 and AES-256-GCM.',
    paragraphs: [
      'Passphrase Generation: Because identity private keys are never stored in plaintext on our servers, clearing browser storage or switching devices would normally lock you out of past encrypted chats. To solve this without sacrificing zero-knowledge security, WaveChat offers an optional 12-word recovery passphrase generated locally from a 2048-word dictionary using Uint16Array values from window.crypto.getRandomValues and power-of-two bitmasking (132 bits of entropy, zero modulo bias).',
      'Client-Side Key Derivation: When you save a key backup, your browser normalizes the passphrase and derives a 256-bit AES-GCM wrapping key via Web Crypto API PBKDF2-HMAC-SHA256 using 100,000 iterations and a fresh 16-byte random salt.',
      'Encrypted Cloud Storage: Your X25519 private key is encrypted with AES-256-GCM using a random 12-byte IV, and only the resulting ciphertext, salt, and IV are uploaded to the encrypted_key_backups table. WaveChat never sees your passphrase.',
      'Passphrase Responsibility: Because we cannot reset or recover your 12-word passphrase, losing both all active devices and your written passphrase means old encrypted conversations cannot be decrypted—only a deliberate key reset for future messages remains possible.',
    ],
  },
  {
    id: 'google-drive',
    title: '7. Google Drive AppData Backup & Restore',
    summary: 'Least-privilege OAuth access, encrypted archive format, and local restoration.',
    paragraphs: [
      'Least-Privilege OAuth Scope: WaveChat integrates with Google Drive exclusively via the https://www.googleapis.com/auth/drive.appdata scope. This permission restricts WaveChat to a hidden, application-specific folder in your personal Google Drive and grants zero ability to read, list, modify, or delete your personal Drive documents, photos, or folders.',
      'Encrypted Backup Archive: When you trigger "Back Up Now", WaveChat fetches your conversations and decrypts accessible message history locally using your conversation keys, bundles them alongside your local private key (for cross-device recovery), and encrypts the entire JSON archive using your 12-word passphrase (PBKDF2 100,000 iterations + AES-256-GCM) before uploading wavechat_backup.enc directly from your browser to Google’s APIs.',
      'Local Restoration & Caching: When restoring from Google Drive, WaveChat downloads wavechat_backup.enc, verifies the account ID, decrypts the archive locally with your passphrase, restores your missing E2EE private key to local storage if needed, and persists recovered messages into an on-device IndexedDB store (wavechat_backup_db) used as a seamless fallback for any messages that cannot otherwise be decrypted.',
      'Token Handling: Your Google OAuth access token is cached temporarily in browser localStorage solely until its natural expiration window (typically 1 hour) and is transmitted only to Google Drive REST endpoints.',
    ],
  },
  {
    id: 'device-linking',
    title: '8. Multi-Device QR Linking & Pairing Security',
    summary: 'Ephemeral X25519 key exchange, explicit approval prompts, and session safety.',
    paragraphs: [
      'Cryptographic Session Isolation: When you click "Link a Device", the primary device generates a 128-bit crypto-random session ID and subscribes to an isolated ephemeral Supabase Realtime broadcast channel valid for 180 seconds.',
      'Ephemeral Transport Keypair: The secondary device generates a brand-new temporary X25519 keypair solely for the pairing handshake and transmits only its temporary public key and browser device label.',
      'Explicit Primary Device Approval: WaveChat never auto-approves incoming pairing requests. Your primary device displays an interactive "Approve Device Link?" prompt showing the requesting device’s label so you can explicitly Approve or Decline before any credentials leave your primary device.',
      'End-to-End Encrypted Transfer & Revocation: Upon approval, your primary device wraps your identity private key (and, when pairing from the login screen, an active auth session token pair) inside nacl.box addressed to the secondary device’s ephemeral public key. You can review and unlink devices anytime under Settings → Linked Devices.',
    ],
  },
  {
    id: 'calls-webrtc',
    title: '9. WebRTC Voice & Video Calls Privacy',
    summary: 'Peer-to-peer media encryption, signaling channels, and NAT traversal considerations.',
    paragraphs: [
      'Encrypted Peer-to-Peer Streams: Voice and video calls are negotiated over WebRTC, which mandates DTLS key exchange and SRTP media encryption between callers. Audio and video frames travel directly between devices whenever peer-to-peer connectivity succeeds, rather than being recorded or stored on WaveChat servers.',
      'Ephemeral Signaling: Call ring alerts, readiness acknowledgments, SDP offers/answers, ICE candidates, busy signals, and hangup events are exchanged transiently via Supabase Realtime broadcast channels and are not persisted as chat messages.',
      'IP Address & STUN/TURN Disclosure: As inherent to standard WebRTC peer-to-peer networking, establishing a direct connection exchanges network ICE candidates (which may reveal your public IP address) with the remote peer and configured STUN servers (Google and Mozilla public STUN servers, or an operator-configured TURN relay).',
      'Call History & Recording Permissions: WaveChat records basic call log metadata (caller, receiver, audio/video type, status, and duration) for display in your Calls tab, which you can delete individually or clear completely. Privacy settings also allow you to express call recording consent preferences.',
    ],
  },
  {
    id: 'local-storage',
    title: '10. Local Device Storage, App Lock & Browser Security',
    summary: 'How browser storage, salted PIN hashing, and session caches operate.',
    paragraphs: [
      'Browser Persistence: WaveChat uses localStorage, sessionStorage, and IndexedDB to provide fast startup and offline-resilient key access. Stored items include your X25519 secret key (wavechat_sk_<userId>), theme/wallpaper preferences, read receipt settings, temporary Google Drive OAuth token, and restored Drive message cache.',
      'Salted PIN Hashing for App Lock: If you enable App Lock, your 4-digit PIN is never written in plaintext. WaveChat generates a 16-byte random salt and derives a 256-bit digest using PBKDF2-SHA256 (100,000 iterations), storing only the salted hash and checking unlock state per browser tab via sessionStorage.',
      'Sign-Out & Shared Computer Guidance: Signing out clears active Supabase auth tokens and wipes all unwrapped conversation symmetric keys from in-memory cache (clearKeyCache). On shared or public computers, always sign out, clear browser storage if you do not want your local identity key retained on that machine, and keep a 12-word recovery backup safely stored offline.',
    ],
  },
  {
    id: 'privacy-controls',
    title: '11. User Privacy Controls, Blocking & Reporting',
    summary: 'Granular controls over visibility, read receipts, blocking, and chat clearing.',
    paragraphs: [
      'Visibility Preferences: You control who can view your Last Seen timestamp and Profile Photo (Everyone, Contacts, or Nobody) in Settings → Privacy.',
      'Read Receipts & Customization: You can disable Read Receipts in Settings → Chats so messages display neutral grey checkmarks rather than colored read indicators, or customize the read tick accent color.',
      'Blocking & Reporting Enforcement: Blocking a user in Contact Info writes a record to blocked_users and enforces client-side protections in ChatContext and ChatWindow: outgoing text/media messages to blocked contacts are prevented, incoming real-time message notifications and typing indicators from blocked contacts are suppressed, and a clear blocked status notice appears.',
      'Local Chat Clearing & Deletion: Selecting "Clear chat" records a per-user cleared_at cutoff timestamp so past messages are hidden from your view and sidebar preview without destroying the other participant’s encrypted copy. Deleting your own sent message sets a deleted_at tombstone across the conversation.',
    ],
  },
  {
    id: 'retention-rights',
    title: '12. Data Retention, Deletion & Your Privacy Rights',
    summary: 'How long data is retained and how you can export or erase it.',
    paragraphs: [
      'Active Account Retention: Profile records, conversation memberships, encrypted message blobs, and encrypted media remain stored while your account is active so you can access your chat history across sessions.',
      'User-Initiated Erasure: You can delete individual sent messages, delete call history records, remove conversation memberships ("Delete chat"), unlink devices, and delete your wavechat_backup.enc file directly inside your Google Drive AppData settings.',
      'Account Deletion & Data Export Requests: You may export your decrypted chat archive at any time via Google Drive Backup. To request permanent erasure of your Supabase authentication record, profile row, and associated server-side metadata, contact our support email listed in Section 14 from your registered email address.',
      'Right to Access, Rectification & Portability: You can inspect and edit your display name, bio, avatar, contact nicknames, and privacy preferences directly inside WaveChat Settings and Edit Contact panels.',
    ],
  },
  {
    id: 'subprocessors',
    title: '13. Infrastructure Providers & Third-Party Services',
    summary: 'Services that power WaveChat and the strict boundaries of data shared with them.',
    paragraphs: [
      'Supabase (Database, Auth, Realtime & Storage): WaveChat relies on Supabase PostgreSQL (protected by Row-Level Security policies), Supabase Auth for email/OTP verification, Supabase Realtime for WebSocket message delivery, presence, typing indicators, and WebRTC/QR broadcast signaling, and Supabase Storage for encrypted media blobs and public avatars.',
      'Google OAuth & Drive API (Optional): Used solely when you explicitly choose to connect Google Drive for encrypted chat backup and restore under the drive.appdata scope.',
      'WebRTC STUN / TURN Servers: Public STUN servers (stun.l.google.com and stun.services.mozilla.com) or an optional configured TURN relay assist with NAT traversal during peer-to-peer calls.',
      'Hosting & Static Assets: Application assets and fonts (Inter and Space Grotesk via Google Fonts) are served over HTTPS when deployed to production hosting (such as Vercel).',
    ],
  },
  {
    id: 'contact-updates',
    title: '14. Children’s Privacy, Policy Updates & Contacting Us',
    summary: 'Age requirements, how policy changes are communicated, and direct support contact.',
    paragraphs: [
      'Children’s Privacy: WaveChat is not directed toward children under the age of 13 (or the minimum digital consent age required in your jurisdiction). We do not knowingly collect personal information from children without verified parental consent.',
      'Policy Updates: As WaveChat evolves—for example, when adding new Status features, Forward Secrecy key rotation, or server-side account deletion workflows—we will update this Privacy & Security Policy and revise the effective version displayed in Help & Support.',
      'Questions, Security Disclosures & Support: If you have privacy questions, security vulnerability reports, data deletion requests, or feedback, please reach out directly via the Contact Us section in Settings → Help and feedback or email mukundkumar2153@gmail.com.',
    ],
  },
]
