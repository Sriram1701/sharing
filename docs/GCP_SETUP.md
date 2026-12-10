# Google Cloud Storage & Cloud Run Setup Guide

> **Cost & Free-Tier Notice**
> - **1 TB of Google Cloud Storage is NOT free.**
> - Google Cloud's Always Free 5 GB Standard Storage applies **only** to `us-east1`, `us-west1`, and `us-central1` — **not** to `asia-south1` (Mumbai) or `asia-south2` (Delhi).
> - Do **not** provision paid infrastructure without explicit approval. Use GCP Billing Budget alerts alongside TeamVault's built-in 70% / 85% / 95% / 100% hard storage quota controls.

## 1. Private Bucket Configuration
- Enable **Uniform bucket-level access** (`--uniform-bucket-level-access`).
- Enforce **Public Access Prevention** (`--public-access-prevention`).
- Never grant `allUsers` or `allAuthenticatedUsers`.
- Apply CORS from `infra/gcs-cors.json` after replacing `YOUR_VERCEL_DOMAIN.vercel.app` with your production Vercel URL.

## 2. Dedicated Cloud Run Service Account (Least Privilege)
Create a dedicated service account (e.g., `teamvault-api-sa@YOUR_GCP_PROJECT_ID.iam.gserviceaccount.com`) with:
- `roles/storage.objectAdmin` scoped **only** to the private TeamVault bucket.
- `roles/iam.serviceAccountTokenCreator` on itself (required for V4 Signed URLs via IAM `signBlob` on Cloud Run without downloading JSON key files).

## 3. Commands (Run Only After Project & Billing Approval)
```bash
# Example using gcloud CLI once approved:
gcloud storage buckets create gs://YOUR_PRIVATE_TEAMVAULT_BUCKET \
  --project=YOUR_GCP_PROJECT_ID \
  --location=asia-south1 \
  --uniform-bucket-level-access \
  --public-access-prevention

gcloud storage buckets update gs://YOUR_PRIVATE_TEAMVAULT_BUCKET \
  --cors-file=infra/gcs-cors.json
```
