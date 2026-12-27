# Security Specification — WaveChat Status (Firestore)

## 1. Data Invariants
- A `Status` must have `authorUid == request.auth.uid`, verified email (`email_verified == true`), `createdAt == request.time`, and `expiresAt` within `(request.time, request.time + 25h]`.
- `viewerCount` and `likeCount` start at `0` on creation and can only change by `±1` atomically inside a batch that creates/deletes the caller's own `/views/{uid}` or `/likes/{uid}` subdocument.
- Only the status owner can edit `text`/`bgColor`/`fontStyle`, delete the status, or list all viewers/likers.
- No PII (`email`, `phone`, `address`) is stored in `/statuses`, `/views`, or `/likes`.
- Expired statuses (`expiresAt <= request.time`) are excluded from `allow list`.

## 2. Dirty Dozen Payloads (Expected: PERMISSION_DENIED)
1. **Identity Spoofing on Status Create:** `{ authorUid: "victim_uid", ... }` by `attacker_uid`
2. **Shadow / Ghost Field on Create:** `{ ..., isAdmin: true }`
3. **Unverified Email Create:** valid payload with `request.auth.token.email_verified == false`
4. **Backdated/Forged Timestamp:** `{ ..., createdAt: "2020-01-01T00:00:00Z" }`
5. **10-Year Expiry Abuse:** `{ ..., expiresAt: request.time + 3650d }`
6. **Non-Zero Initial Counters:** `{ ..., viewerCount: 999, likeCount: 500 }`
7. **Oversized Image/Text Poisoning:** `{ ..., text: "<10KB string>" }` or `imageData.size() > 350000`
8. **Invalid ID Poisoning:** doc ID containing invalid characters or length > 128
9. **Viewer Count Inflation Without Subdoc:** `update({ viewerCount: existing + 1 })` without creating `/views/{uid}`
10. **Non-Owner View List Scraping:** `list('/statuses/s1/views')` by someone other than `authorUid`
11. **Self-View Inflation:** creating `/statuses/s1/views/{authorUid}` when caller is the author
12. **Non-Owner Status Delete:** `delete('/statuses/s1')` by someone other than `authorUid`
