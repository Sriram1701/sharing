# TeamVault System Architecture

## 1. Overview

**TeamVault** is a multi-user private cloud storage and file-sharing Progressive Web Application (PWA) built for an initial cohort of **100 authorized members** and designed to scale horizontally without architectural rewrites.

### Core Principles
1. **Admin-Controlled Access Only**: Public sign-up is disabled. Only an Admin can invite, create, activate, deactivate, or reset members.
2. **Single Shared Library (Zero File Duplication)**: Every uploaded file is stored **once** in a private Google Cloud Storage (GCS) bucket (`teamvault/shared/YYYY/MM/<file-uuid>`). All active members share read/download access, while deletion is restricted to the original uploader or Admin.
3. **Direct-to-Cloud Data Plane**: Large file uploads and video/file downloads flow directly between the user's browser and Google Cloud Storage via short-lived signed URLs and GCS Resumable Upload session URIs—never proxied through Cloud Run memory or PostgreSQL.
4. **Defense in Depth**: Permissions and account status (`ACTIVE` vs `INACTIVE`) are enforced in **both** the Fastify API (verified Supabase JWT + DB profile check) and Supabase PostgreSQL **Row Level Security (RLS)**.

---

## 2. High-Level Topology

```mermaid
flowchart LR
    User["PWA Client (React + Vite + Tailwind)<br/>Android / iOS / Windows / macOS"]
    Vercel["Vercel Edge / Static Hosting<br/>(App Shell + Service Worker)"]
    API["Backend API (Fastify on Cloud Run)<br/>JWT Auth, Quotas, Signed URLs"]
    SupaAuth["Supabase Auth<br/>(Identity & Sessions)"]
    SupaDB["Supabase PostgreSQL + RLS<br/>(Profiles, Metadata, Audit Logs)"]
    GCS["Google Cloud Storage<br/>(Private Bucket: teamvault/shared/...)"]

    User -- "Loads PWA Shell" --> Vercel
    User -- "Login / Refresh Session" --> SupaAuth
    User -- "HTTPS + Bearer JWT" --> API
    API -- "Verify JWT & Manage Users" --> SupaAuth
    API -- "Service Role / Transactions" --> SupaDB
    User -- "Direct Resumable Upload (Signed Session URI)" --> GCS
    User -- "Direct Download / Video Stream (Signed GET URL)" --> GCS
    API -- "IAM SignBlob / Signed URLs / Delete Object" --> GCS
```

---

## 3. Technology Stack

| Layer | Technology | Purpose |
| :--- | :--- | :--- |
| **Frontend** | React 19, Vite 6, TypeScript, Tailwind CSS v4, React Router v7, TanStack Query v5, Lucide React | Responsive multi-platform UI & server-state caching |
| **PWA** | `vite-plugin-pwa`, Web App Manifest, Workbox Service Worker | Installability (Android, Desktop, iOS Add to Home Screen), offline shell, online/offline indicator |
| **Auth** | Supabase Auth | Email/password sign-in, password recovery, JWT session lifecycle (public signup disabled) |
| **Database** | Supabase PostgreSQL + RLS | Member profiles, file metadata, upload sessions, invitations, activity logs, storage settings |
| **Backend** | Node.js 22, TypeScript, Fastify 5, Zod, `@google-cloud/storage` | Authorization, quota enforcement, signed URL issuance, upload reconciliation, admin APIs |
| **Object Storage** | Google Cloud Storage (Private Bucket) | Single-copy encrypted object storage with resumable upload protocol & temporary signed URLs |
| **Hosting** | Vercel (Frontend), Google Cloud Run (Backend), GitHub (Source Control) | HTTPS edge delivery + auto-scaling stateless container API |

---

## 4. Google Cloud Storage Region, Pricing & Cost Controls

### Region Comparison (Do Not Assume US Free Tier Applies to India)
- **Important Truths**:
  1. **1 TB of Google Cloud Storage is NOT free.** Storing 1 TB in GCS Standard Storage incurs monthly storage and network egress fees once any promotional trial or free quota is exceeded.
  2. Google Cloud's **Always Free** GCS tier (5 GB-months of Regional Standard Storage, 5,000 Class A ops, 50,000 Class B ops, and 100 GB/month North America network egress) applies **ONLY** to US regions (`us-east1`, `us-west1`, `us-central1`) and **does NOT apply** to Indian regions (`asia-south1` Mumbai or `asia-south2` Delhi).

| Factor | `asia-south1` (Mumbai) / `asia-south2` (Delhi) | `us-central1` / `us-east1` (US Always Free Regions) |
| :--- | :--- | :--- |
| **Latency for India-based teams** | Lowest (~15–45 ms RTT) | Higher (~180–260 ms RTT) |
| **Always Free 5 GB Storage** | **No** (billed from byte 1 unless free trial credits apply) | **Yes** (5 GB-months Standard only) |
| **1 TB Monthly Cost** | Paid tier (storage + Class A/B ops + internet egress) | Paid tier (far exceeds 5 GB Always Free) |
| **Recommendation** | Best production latency for India teams (requires billing approval); use `asia-south1` when ready for production | Useful only for initial ₹0 micro-testing under 5 GB before enabling paid capacity |

### Budget ₹0 & Quota Safeguards
- **No paid cloud infrastructure is created without explicit user approval.**
- **Hard Application Quotas** (stored in `storage_settings` and enforced inside PostgreSQL transactions + backend upload initiation):
  - Configurable total storage limit (default target: 1 TB, adjustable down to e.g. 4.5 GB during free-tier testing).
  - Configurable max individual file size, max daily upload volume, and max concurrent uploads per member.
  - **Progressive Warnings**: 70%, 85%, 95%, and 100% usage thresholds.
  - **100% Hard Stop**: Backend rejects `POST /api/uploads/initiate` with HTTP `507 Insufficient Storage` / `403`, preserves all existing objects, notifies Admin, and **never** auto-purchases storage or switches providers.
- **Billing Alerts Disclaimer**: GCP Billing Budget Alerts are **notifications**, not guaranteed hard spending caps. TeamVault pairs GCP budget alerts with strict API rate limits, upload quotas, and daily transfer caps.

---

## 5. Direct Upload & Download Data Flow

### Resumable Upload Flow (Large Files)
1. Client selects files (multi-select or drag-and-drop) and validates extension, MIME type, and size locally.
2. Client calls `POST /api/uploads/initiate` with `{ fileName, mimeType, fileSizeBytes, checksum? }` and an idempotency key.
3. Backend verifies:
   - Valid Supabase JWT & `ACTIVE` member profile.
   - Allowed format & size (`<= max_file_size_bytes`).
   - Current storage used + active pending reservations + `fileSizeBytes <= max_storage_bytes` (and daily upload cap).
4. Backend creates a row in `upload_sessions` (`INITIATED`) with a unique UUID `file_id` and deterministic object key:
   `teamvault/shared/<YYYY>/<MM>/<file_id>`
5. Backend asks GCS for a **Resumable Upload Session URI** (restricted to the browser origin via bucket CORS) and returns `{ uploadSessionId, fileId, resumableUploadUrl, expiresAt }`.
6. Browser uploads chunks directly to `resumableUploadUrl` (`PUT` with `Content-Range`) with progress tracking, pause/retry on network interruption, and `AbortController` cancellation.
7. On completion, browser calls `POST /api/uploads/:id/complete`. Backend queries GCS object metadata (`storage.bucket().file(key).getMetadata()`) to verify actual stored size & existence before committing the `files` record and logging `UPLOAD_COMPLETED`.
8. On cancellation or expiration, `POST /api/uploads/:id/cancel` (or cleanup sweep) marks the session `CANCELLED`/`FAILED` and deletes any partial GCS object.

### Secure Download & Video Streaming Flow
1. Browser requests `POST /api/files/:id/download-url` (or preview URL with `disposition=inline`).
2. Backend verifies active membership, fetches the `files` record (`deleted_at IS NULL`), logs `FILE_DOWNLOADED` or `FILE_PREVIEWED`, and generates a **V4 Signed URL** (e.g., 5–15 minute TTL) with `responseDisposition` preserving `original_file_name`.
3. Browser streams video (`<video>` supports HTTP Range requests natively against GCS signed URLs) or downloads directly from GCS without buffering whole files in memory.

---

## 6. PWA & Client Security Architecture

- **Cached Assets**: Static JS/CSS/icons/offline fallback page only.
- **Never Cached in Service Worker**: Private file contents, GCS signed URLs, and `/api/*` responses are explicitly excluded (`NetworkOnly`) in Workbox routing.
- **Logout Hygiene**: Clears Supabase session, TanStack Query cache, in-memory state, and any ephemeral upload session metadata.
- **Background Upload Honesty**: Browsers/iOS/Android may suspend background tabs/PWAs; TeamVault runs reliable **foreground** chunked resumable uploads with automatic retry and resume-from-byte-offset recovery when the app returns to the foreground.

---

## 7. UI/UX Architecture

Aligned with the TeamVault visual design:
- **Theme**: Clean blue (`#0F3D8E` → `#1D4ED8`) and white surface system with full **Light Mode** and **Dark Mode** toggle.
- **Navigation (14 Items)**:
  1. Dashboard
  2. All Files
  3. Photos
  4. Videos
  5. Documents
  6. Archives
  7. My Uploads
  8. Recent Uploads
  9. Downloads
  10. Members
  11. Activity History
  12. Settings
  13. Admin Panel (Admin role gated)
  14. Logout
- **Responsive Layout**: Persistent left sidebar on desktop/tablet, collapsible drawer + bottom mobile navigation bar on Android/iOS phones, touch-friendly controls, and grid/list file views with lazy-loaded thumbnails.
