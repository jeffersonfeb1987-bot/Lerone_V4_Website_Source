# Lerone V4 CMS — Security Specification

## 1. Data Invariants
- Only verified admins (`request.auth.token.email_verified == true` AND either the bootstrapped owner email `jefferson.feb1987@gmail.com` or an existing `/admins/{uid}` record) may create, update, or delete any CMS content, property listing, lot, case study, transformation stage, team role, or admin record.
- Public visitors may read published site content (`siteContent/{contact,hero,services,sections,team}`, `masterplanLots`, `caseStudies`, `transformationStages`, `teamRoles`) and only `listings` where `visibility == 'shown'`. Draft/hidden listings (`visibility == 'hidden'`) are readable only by admins.
- Private admin registry (`/admins/{uid}`) is readable and writable exclusively by admins.
- Every mutable document enforces `updatedBy == request.auth.uid` and `updatedAt == request.time`. Listings enforce immutable `createdAt` equal to `request.time` on creation.
- Every single-document operation (`get`, `create`, `update`, `delete`) validates document IDs via `isValidId()` (`^[a-zA-Z0-9_\\-]+$`, max 128 chars).
- Every string field enforces a maximum `.size()`, arrays enforce `size() <= MAX` plus first-element type validation, and URLs block `javascript:` and `data:` schemes.
- Unknown shadow fields are rejected via `hasAll` + `hasOnly` on create and `affectedKeys().hasOnly(...)` on update.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Write**: `setDoc(doc(db, 'siteContent/hero'), validHero)` with `auth == null` -> `PERMISSION_DENIED`.
2. **Unverified Admin Email Spoof**: Signed in with `email == 'jefferson.feb1987@gmail.com'` and `email_verified == false` writing `siteContent/contact` -> `PERMISSION_DENIED`.
3. **Non-Admin Authenticated Write**: Signed in as `other@example.com` (`email_verified == true`) updating `listings/demo-hillside` -> `PERMISSION_DENIED`.
4. **Hidden Draft Listing Leak (get)**: Unauthenticated `getDoc(doc(db, 'listings/secret-draft'))` where `visibility == 'hidden'` -> `PERMISSION_DENIED`.
5. **Hidden Draft Listing Leak (list)**: Unauthenticated `getDocs(collection(db, 'listings'))` without `where('visibility', '==', 'shown')` -> `PERMISSION_DENIED`.
6. **Admin Registry Read by Non-Admin**: Signed-in non-admin reading `/admins` -> `PERMISSION_DENIED`.
7. **Self-Assigned Admin Escalation**: Non-admin creating `/admins/{ownUid}` -> `PERMISSION_DENIED`.
8. **Shadow Ghost Field Injection**: Admin writing `siteContent/hero` with extra field `isSuperAdmin: true` -> `PERMISSION_DENIED`.
9. **Identity Spoofing on `updatedBy`**: Admin creating `listings/x` with `updatedBy: 'someone-else'` -> `PERMISSION_DENIED`.
10. **Client-Forged Timestamp**: Admin updating `siteContent/contact` with `updatedAt: Timestamp.fromDate(new Date('2020-01-01'))` -> `PERMISSION_DENIED`.
11. **XSS URL Injection in `photoUrl`**: Admin saving a listing with `photoUrl: 'javascript:alert(1)'` -> `PERMISSION_DENIED`.
12. **Resource Poisoning / Oversized ID or String**: Admin creating `listings/<200-char-id>` or `title` with 500 characters -> `PERMISSION_DENIED`.
