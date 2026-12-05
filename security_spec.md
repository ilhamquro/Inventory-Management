# Security Specification — INVENTIK (Web Inventaris PeTIK Depok)

## 1. Data Invariants

1. **Identity & Ownership**: Every document in `/categories`, `/items`, `/stock_transactions`, `/purchases`, and `/assets` must declare an `ownerId` string matching `request.auth.uid` and regex `^[a-zA-Z0-9_\-]+$`, with `request.auth.token.email_verified == true`.
2. **Path Variable Hardening**: Every single-document target path variable (`{adminId}`, `{categoryId}`, `{itemId}`, `{transactionId}`, `{purchaseId}`, `{assetId}`) on `get`, `create`, `update`, and `delete` must satisfy `isValidId(id)` (`id.size() >= 1 && id.size() <= 128 && id.matches('^[a-zA-Z0-9_\\-]+$')`).
3. **Strict Keys & Anti-Update-Gap**: Every `create` and `update` must pass its standalone `isValid[Entity](incoming())` helper enforcing `keys().hasAll(...)`, `keys().hasOnly(...)`, type safety, string `.size()` bounds, numeric bounds, and `ownerId == request.auth.uid`.
4. **Temporal Integrity**: `createdAt` must equal `request.time` on `create` and remain immutable (`incoming().createdAt == existing().createdAt`) on `update`; `updatedAt` must equal `request.time` on both `create` and `update`.
5. **Secure List Queries**: Every `allow list` rule enforces `isSignedIn() && isVerifiedUser() && resource.data.ownerId == request.auth.uid` without any `get()` or `exists()` document lookup.

## 2. The "Dirty Dozen" Payloads

1. **Unauthenticated Write**: `auth: null`, payload `{ ownerId: "uid_1", name: "Kertas A4" }` -> `PERMISSION_DENIED`.
2. **Unverified Email Spoof**: `auth: { uid: "uid_1", email: "quroilham@gmail.com", email_verified: false }` -> `PERMISSION_DENIED`.
3. **Identity Spoofing (`ownerId` mismatch)**: `auth: { uid: "uid_1", email_verified: true }`, payload `{ ownerId: "uid_2", ... }` -> `PERMISSION_DENIED`.
4. **Shadow Field Injection on Create**: Payload for `/items/item_1` includes `{ ..., isVerified: true }` -> `PERMISSION_DENIED`.
5. **Shadow Field Injection on Update**: Update payload for `/items/item_1` modifies `{ ..., secretAdminFlag: true }` -> `PERMISSION_DENIED`.
6. **Path ID Poisoning**: Document ID contains illegal characters or >128 chars (`/items/bad$id!`) -> `PERMISSION_DENIED`.
7. **Denial-of-Wallet Oversized String**: `/items/item_1` with `description` length > 500 characters -> `PERMISSION_DENIED`.
8. **Invalid Enum Value**: `/items/item_1` with `itemType: "Barang Ilegal"` or `stockStatus: "Unknown"` -> `PERMISSION_DENIED`.
9. **Negative Stock / Price**: `/items/item_1` with `currentStock: -5` or `/assets/ast_1` with `purchasePrice: -100` -> `PERMISSION_DENIED`.
10. **Forged Client Timestamp**: `createdAt` or `updatedAt` does not match `request.time` -> `PERMISSION_DENIED`.
11. **Immutable Field Mutation**: Updating `ownerId` or `createdAt` on an existing document -> `PERMISSION_DENIED`.
12. **Cross-Tenant List Scraping**: Querying `/items` without filtering `ownerId == request.auth.uid` -> `PERMISSION_DENIED`.
