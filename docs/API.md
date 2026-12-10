# TeamVault Backend API Contract

Base URL: `/api` (Fastify on Google Cloud Run)  
Authentication: `Authorization: Bearer <supabase-access-token>` (required on all endpoints except `/health` and one-time `/api/bootstrap/admin`).

---

## 1. Middleware & Security Controls

1. **JWT Verification**: Every authenticated request verifies the Supabase JWT and resolves the caller's row in `profiles` via `auth_user_id`.
2. **Account Status Enforcement**: If `profile.status !== 'ACTIVE'`, the API returns `403 ACCOUNT_INACTIVE` immediately.
3. **Never Trust Client Identity**: `member_id` and `uploaded_by` are always derived from the verified session profile—never from request bodies or query strings.
4. **Role Guard (`requireAdmin`)**: Admin endpoints require `profile.role === 'ADMIN'`, returning `403 FORBIDDEN` otherwise.
5. **Validation & Rate Limiting**: All payloads are validated with Zod schemas; global and upload-specific rate limits protect against abuse and cost spikes.
6. **Sanitized Errors**: Stack traces and internal keys are never sent to clients; structured error logs are stored server-side for Admin diagnostics.

---

## 2. Endpoint Inventory

### Health & Bootstrap
- `GET /health` — Service liveness + Supabase/GCS dependency status.
- `POST /api/bootstrap/admin` — One-time initial Admin setup (disabled permanently once an Admin exists).

### Current Member Session & Dashboard
- `GET /api/me` — Returns current authenticated profile + active storage quota summary.
- `GET /api/dashboard` — Aggregated dashboard metrics (members count, file count, storage used/remaining, download volume, recent files, recent activity).
- `GET /api/storage/usage` — Live storage usage, warning level (`70`/`85`/`95`/`100`), and quota settings.
- `GET /api/activity` — Paginated activity logs (Member sees own activity; Admin can filter across all members).

### Uploads (Direct GCS Resumable Protocol)
- `POST /api/uploads/initiate` — Validates format/size/quotas/concurrency, creates `upload_sessions` row, returns GCS signed resumable session URI + `uploadSessionId` + `fileId`.
- `POST /api/uploads/:id/complete` — Verifies object exists in GCS and size matches policy, inserts `files` row, marks session `COMPLETED`, records `UPLOAD_COMPLETED` log.
- `POST /api/uploads/:id/cancel` — Cancels session, cleans up partial GCS object if present, records `UPLOAD_CANCELLED`.

### Shared File Library & Downloads
- `GET /api/files` — Paginated shared files with filters (`category`, `uploadedBy`, `mine`, `dateFrom`, `dateTo`, `search`) and sorting (`newest`, `oldest`, `name`, `size`).
- `GET /api/files/:id` — Detailed file metadata + uploader name.
- `POST /api/files/:id/download-url` — Issues short-lived GCS V4 signed URL (`attachment` for download or `inline` for preview/streaming) and logs activity.
- `DELETE /api/files/:id` — Soft-deletes metadata & deletes physical GCS object (allowed for file owner or Admin).

### Admin Management (`requireAdmin`)
- `GET /api/admin/overview` — Admin KPIs, member breakdown, usage warnings, cloud service health.
- `POST /api/admin/invitations` — Creates invitation & sends Supabase Auth invite email (or generates onboarding link).
- `GET /api/admin/invitations` — Lists invitations.
- `POST /api/admin/members` — Directly provisions an active member account in Supabase Auth + `profiles`.
- `GET /api/admin/members` — Paginated member list with upload/download stats.
- `PATCH /api/admin/members/:id` — Edit member name/role.
- `PATCH /api/admin/members/:id/status` — Activate or deactivate a member (`ACTIVE` / `INACTIVE`).
- `POST /api/admin/members/:id/reset-access` — Triggers password reset / revokes active sessions.
- `PATCH /api/admin/storage-settings` — Updates storage quota, file size limit, daily upload limit, concurrent upload limit, or allowed extensions.
