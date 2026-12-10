# TeamVault Database Design (Supabase PostgreSQL)

## 1. Entity-Relationship Overview

```mermaid
erDiagram
    profiles ||--o{ files : "uploads"
    profiles ||--o{ upload_sessions : "initiates"
    profiles ||--o{ activity_logs : "performs"
    profiles ||--o{ invitations : "invites"
    files ||--o{ activity_logs : "referenced_in"

    profiles {
        uuid id PK
        uuid auth_user_id UK
        text full_name
        text email UK
        text role
        text status
        timestamptz created_at
        timestamptz updated_at
    }

    files {
        uuid id PK
        text original_file_name
        text object_key UK
        text mime_type
        text file_extension
        bigint file_size_bytes
        uuid uploaded_by FK
        text upload_status
        text checksum
        text description
        timestamptz created_at
        timestamptz updated_at
        timestamptz deleted_at
    }

    upload_sessions {
        uuid id PK
        uuid member_id FK
        text file_name
        text object_key UK
        text upload_status
        bigint file_size_bytes
        timestamptz expires_at
        timestamptz created_at
        timestamptz updated_at
    }

    activity_logs {
        uuid id PK
        uuid member_id FK
        uuid file_id FK
        text action_type
        jsonb metadata
        timestamptz created_at
    }

    storage_settings {
        uuid id PK
        bigint max_storage_bytes
        integer warning_threshold
        bigint max_file_size_bytes
        bigint max_daily_upload_bytes
        integer max_concurrent_uploads
        text[] allowed_extensions
        timestamptz updated_at
    }

    invitations {
        uuid id PK
        text email
        text full_name
        text role
        text invitation_status
        uuid invited_by FK
        timestamptz expires_at
        timestamptz created_at
    }
```

---

## 2. Table Specifications & Constraints

### `profiles`
- `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- `auth_user_id UUID UNIQUE NOT NULL` (links to `auth.users(id) ON DELETE CASCADE`)
- `full_name TEXT NOT NULL`
- `email TEXT UNIQUE NOT NULL`
- `role TEXT NOT NULL CHECK (role IN ('ADMIN', 'MEMBER')) DEFAULT 'MEMBER'`
- `status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'INACTIVE', 'INVITED')) DEFAULT 'ACTIVE'`
- `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`
- `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`
- **Indexes**: `idx_profiles_auth_user_id`, `idx_profiles_status`, `idx_profiles_role`.

### `files`
- `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- `original_file_name TEXT NOT NULL`
- `object_key TEXT UNIQUE NOT NULL` (`teamvault/shared/YYYY/MM/<uuid>`)
- `mime_type TEXT NOT NULL`
- `file_extension TEXT NOT NULL`
- `file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes > 0)`
- `uploaded_by UUID NOT NULL REFERENCES profiles(id)`
- `upload_status TEXT NOT NULL CHECK (upload_status IN ('COMPLETED', 'FAILED', 'DELETED')) DEFAULT 'COMPLETED'`
- `checksum TEXT`
- `description TEXT`
- `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`
- `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`
- `deleted_at TIMESTAMPTZ`
- **Indexes**:
  - `idx_files_active_created_at (created_at DESC) WHERE deleted_at IS NULL`
  - `idx_files_uploaded_by (uploaded_by, created_at DESC) WHERE deleted_at IS NULL`
  - `idx_files_extension (file_extension) WHERE deleted_at IS NULL`
  - `idx_files_size (file_size_bytes) WHERE deleted_at IS NULL`
  - Trigram / GIN index on `original_file_name` for fast paginated search.

### `upload_sessions`
- `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- `member_id UUID NOT NULL REFERENCES profiles(id)`
- `file_name TEXT NOT NULL`
- `object_key TEXT UNIQUE NOT NULL`
- `upload_status TEXT NOT NULL CHECK (upload_status IN ('INITIATED', 'UPLOADING', 'COMPLETED', 'FAILED', 'CANCELLED'))`
- `file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes > 0)`
- `expires_at TIMESTAMPTZ NOT NULL`
- `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`
- `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`
- **Indexes**: `idx_upload_sessions_member_status`, `idx_upload_sessions_expires_at`.

### `activity_logs`
- `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- `member_id UUID NOT NULL REFERENCES profiles(id)`
- `file_id UUID REFERENCES files(id) ON DELETE SET NULL`
- `action_type TEXT NOT NULL`
- `metadata JSONB NOT NULL DEFAULT '{}'::jsonb`
- `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`
- **Indexes**: `idx_activity_logs_created_at (created_at DESC)`, `idx_activity_logs_member (member_id, created_at DESC)`, `idx_activity_logs_action (action_type, created_at DESC)`.

### `storage_settings`
- Singleton configuration row enforced with a constant check/index.
- `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- `max_storage_bytes BIGINT NOT NULL CHECK (max_storage_bytes > 0)`
- `warning_threshold INTEGER NOT NULL CHECK (warning_threshold BETWEEN 1 AND 100) DEFAULT 70`
- `max_file_size_bytes BIGINT NOT NULL CHECK (max_file_size_bytes > 0)`
- `max_daily_upload_bytes BIGINT NOT NULL CHECK (max_daily_upload_bytes > 0)`
- `max_concurrent_uploads INTEGER NOT NULL CHECK (max_concurrent_uploads BETWEEN 1 AND 20) DEFAULT 3`
- `allowed_extensions TEXT[] NOT NULL`
- `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`

### `invitations`
- `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- `email TEXT NOT NULL`
- `full_name TEXT`
- `role TEXT NOT NULL CHECK (role IN ('ADMIN', 'MEMBER')) DEFAULT 'MEMBER'`
- `invitation_status TEXT NOT NULL CHECK (invitation_status IN ('PENDING', 'ACCEPTED', 'REVOKED', 'EXPIRED')) DEFAULT 'PENDING'`
- `invited_by UUID NOT NULL REFERENCES profiles(id)`
- `expires_at TIMESTAMPTZ NOT NULL`
- `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`
- **Indexes**: `idx_invitations_email_status`.

---

## 3. Row Level Security (RLS) Policy Matrix

RLS is enabled on **all 6 tables**. Helper SQL functions `current_profile_id()`, `is_active_member()`, and `is_admin()` use `SECURITY DEFINER` with `SET search_path = public`.

| Table | `SELECT` | `INSERT` | `UPDATE` | `DELETE` |
| :--- | :--- | :--- | :--- | :--- |
| `profiles` | Active user sees own profile + active members list (non-sensitive fields); Admin sees all | Admin / Service Role only | Admin only (members cannot self-promote `role` or change `status`) | Admin / Service Role only |
| `files` | Active members & Admin (`deleted_at IS NULL`) | Active members & Admin (`uploaded_by = current_profile_id()`) | Admin, or uploader only for non-ownership metadata (`description`) | Admin any file; Member own files (`uploaded_by = current_profile_id()`) |
| `upload_sessions` | Member sees own; Admin sees all | Active members (`member_id = current_profile_id()`) | Member own session; Admin all | Admin / Service Role |
| `activity_logs` | Member sees own logs; Admin sees all | Service Role / backend only (immutable to members) | Denied for all non-service users | Denied |
| `storage_settings` | Active members (read quotas) & Admin | Admin / Service Role only | Admin only | Denied |
| `invitations` | Admin only | Admin only | Admin only | Admin only |

---

## 4. Initial Admin Bootstrap Procedure

- **No hardcoded credentials.**
- Public sign-up is disabled in Supabase Auth (`enable_signup = false`).
- Initial Admin is provisioned once via a protected server-side CLI/endpoint (`POST /api/bootstrap/admin` or `npm run bootstrap:admin` in `apps/api`):
  1. Checks that **zero** `ADMIN` profiles exist in `profiles`.
  2. Requires `BOOTSTRAP_ADMIN_SECRET` (validated with timing-safe comparison).
  3. Creates the Supabase Auth user via `supabase.auth.admin.createUser` and inserts the corresponding `profiles` row with `role = 'ADMIN'`, `status = 'ACTIVE'` inside an atomic workflow.
  4. Immediately locks itself out once at least one `ADMIN` exists.
