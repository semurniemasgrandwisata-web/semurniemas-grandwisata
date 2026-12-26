# Security Specification — Semurni Grand Wisata Firestore Rules

## 1. Data Invariants
1. **Strict Tenant Isolation**: Every document lives under `/users/{userId}/...`, where `userId == request.auth.uid` and `resource.data.ownerId == request.auth.uid`.
2. **Verified Identity**: All reads and writes require `request.auth != null && request.auth.token.email_verified == true`.
3. **PII Isolation**: User email, displayName, and photoURL live strictly in `/users/{userId}/private/profile` with owner-only read/write.
4. **Immutable Ownership & Timestamps**: `ownerId` and `createdAt` cannot change after creation; `createdAt == request.time` on create and `updatedAt == request.time` on create and update.
5. **Strict Key Allowlists & Size Bounds**: Every create validates `hasAll` + `hasOnly`, every update validates `isValid[Entity]()` plus `affectedKeys().hasOnly(...)`, and every string enforces `.size()` limits.
6. **ID Poisoning Prevention**: Document IDs match `^[a-zA-Z0-9_\-]+$` and are at most 128 characters.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return `PERMISSION_DENIED`)
1. Unauthenticated read of `/users/u1/purchases/p1`.
2. Cross-user read: `u2` reading `/users/u1/purchases/p1`.
3. Cross-user write: `u2` creating `/users/u1/purchases/p2` with `ownerId: "u2"`.
4. Identity spoofing: `u1` creating `/users/u1/purchases/p3` with `ownerId: "u2"`.
5. Unverified email spoof: `email_verified: false` writing `/users/u1/meta/settings`.
6. Ghost / shadow field: `u1` adding `isAdmin: true` to `/users/u1/private/profile`.
7. Mutable `ownerId`: `u1` updating `ownerId` on `/users/u1/purchases/p1`.
8. Forged timestamp: `u1` sending a past client `createdAt` instead of `request.time`.
9. Oversized string poisoning: `u1` writing a 5000-character `keterangan` into `/users/u1/pengeluaranCash/e1`.
10. Invalid document ID: `u1` creating `/users/u1/purchases/bad id$with!chars`.
11. Invalid enum value: `u1` writing `status: "FREE"` into `/users/u1/stockLM/s1`.
12. Negative financial quantity: `u1` writing `beratGram: -5` into `/users/u1/stockLM/s1`.
