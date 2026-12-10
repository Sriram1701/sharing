# TeamVault

**Scalable Multi-User Private Cloud Storage & File Sharing PWA**

## Workspace Structure
- [`apps/web`](apps/web) — React + Vite + TypeScript + Tailwind CSS + `vite-plugin-pwa` frontend
- [`apps/api`](apps/api) — Node.js + TypeScript + Fastify backend (Supabase JWT verification + Google Cloud Storage signed URLs)
- [`packages/shared`](packages/shared) — Shared domain types, file format allowlists, quota constants, and helper functions
- [`supabase`](supabase) — PostgreSQL migrations, RLS policies, and local config
- [`docs`](docs) — Architecture, Database Schema, and API Contract documentation

## Documentation
- [System Architecture](docs/ARCHITECTURE.md)
- [Database & RLS Design](docs/DATABASE.md)
- [Backend API Contract](docs/API.md)
