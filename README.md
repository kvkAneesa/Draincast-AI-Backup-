# DRAINCAST AI — Predictive Urban Drainage Intelligence Platform

**Team:** AQUA KAVACHA AI  
**Tagline:** *"Detect Abnormal Drain Behaviour. Predict Local Risk. Prioritise Action."*  
**Workflow:** `SENSE → ANALYSE → ASSESS RISK → VERIFY → PRIORITISE → ACT`

DRAINCAST AI is a full-stack AIoT urban drainage monitoring and waterlogging decision-support platform combining ESP32 sensor ingestion, explainable multi-factor risk scoring, geospatial Digital Twin mapping, OpenCV-assisted image inspection, privacy-preserving citizen reporting, and municipal field officer task management.

---

## 1. Technology Stack & Architecture

| Layer | Directory | Tech Stack |
|---|---|---|
| Frontend Web App | `frontend/` | React 18, TypeScript, Vite (lazy-loaded code-split bundles), Tailwind CSS, React Router, Recharts, React Leaflet, Axios, Socket.IO Client, React Hook Form + Zod |
| Backend API | `backend/` | Node.js 22+, Express, TypeScript, MongoDB / Mongoose (12 models + atomic ID `Counter`), JWT (with `tokenVersion` revocation), bcrypt, Socket.IO (JWT + role-scoped rooms), Multer (MIME + magic-byte verification), Zod, Helmet, Rate Limit, WeatherAPI.com TTL-cached adapter |
| AI / CV Microservice | `ai-service/` | Python 3.12, FastAPI, Pydantic, NumPy, Pandas, Scikit-learn (`IsolationForest`), OpenCV, optional TensorFlow/Keras adapter |
| Edge IoT Firmware | `esp32/` | ESP32 DevKit V1 / ESP32-S3, JSN-SR04T ultrasonic sensor (with 5V→3.3V Echo protection), Rain ADC sensor, HTTPS ingestion + heartbeat |
| Documentation | `docs/` | Architecture, API, Database Schema, Hardware Integration, AI Model Transparency, Deployment, Testing Report |

### Repository Structure
- `frontend/` — React 18 SPA, Vite config (`vite.config.ts`), Vitest UI suite (`src/tests/`)
- `backend/` — Express API, Mongoose schemas (`src/models/`), Socket.IO (`src/sockets/`), Weather & AI clients (`src/services/`), Vitest/Supertest suite (`src/tests/`)
- `ai-service/` — FastAPI app (`main.py`), OpenCV/Risk/Assistant engines (`app/`), Pytest suite (`tests/`)
- `esp32/` — Arduino C++ sketch (`esp32/firmware/draincast_node.ino`) — flashed with Arduino IDE/PlatformIO (no `package.json`)
- `scripts/` — Local stack helper (`scripts/dev-stack.sh`) used by root `npm run dev`
- `docs/` — Technical architecture, schema, API, deployment, hardware, and QA docs

### Request & Data Flow
1. **Frontend → Backend:** React SPA calls `/api/*`, `/uploads/*`, and `/socket.io/*` (via Vite proxy in local dev or `VITE_API_BASE_URL` / `VITE_SOCKET_URL` in production) with `Bearer <JWT>` headers and Socket.IO handshake auth.
2. **Backend → MongoDB Atlas:** Express routes validate payloads with Zod, enforce RBAC server-side, sanitize queries (`query parser = simple`), and persist across 12 Mongoose collections in `draincast_ai` (with `2dsphere`, time-series, and partial unique alert deduplication indexes).
3. **Backend → AI Service:** `/api/ai/*` forwards validated uploads and read-only operational context summaries to FastAPI (`AI_SERVICE_URL`), falling back transparently when offline.
4. **ESP32 → Backend:** Edge nodes authenticate with `x-device-api-key` (SHA-256 timing-safe comparison) against `/api/iot/readings` and `/api/iot/heartbeat`.

---

## 2. Implemented Modules (All 12 Routes)
1. `/login` — JWT Login & Citizen Registration with role-based access control (5 roles).
2. `/dashboard` — Operational Command Centre with 6 Recharts visualisations, time/zone/risk filters, and drill-down links.
3. `/digital-twin` — Interactive React Leaflet GIS map with risk-coded markers, debounced filters, and full asset evidence side panel.
4. `/drain-intelligence` — Live JWT-authenticated Socket.IO telemetry, calibrated ultrasonic depth & moisture graphs, offline banners, and validated calibration controls.
5. `/image-inspection` — Drainage photograph upload with MIME + magic-byte validation, OpenCV preprocessing, explicit `SIMULATED CLASSIFICATION` labelling, and manual verification.
6. `/analytics` — Explainable risk model (`R = 0.30W + 0.25D + 0.20Rf + 0.15H + 0.10C`), interactive evaluator, missing-data `INSUFFICIENT_DATA` safeguard, and formula-safe CSV/JSON export.
7. `/citizen-reporting` — Privacy-preserving public reporting with explicit GPS consent, photo upload, and report ID tracking.
8. `/officer-workspace` — Municipal inspection task queue with 6-stage validated workflow transitions, field notes, verification photos, and audit trail.
9. `/ai-assistant` — Contextual read-only AI operational assistant grounded in live database state.
10. `/alerts` — Unified deduplicated alert centre (`conditionKey` deduplication), acknowledgement, resolution, and task escalation.
11. `/security` — Security posture overview and filterable audit log explorer.
12. `/settings` — Profile settings, ESP32 provisioning (one-time API key), drain registration, configurable risk weights, and modal-confirmed admin demo reset.

---

## 3. Installation & Setup

### Prerequisites
- Node.js 22+ and npm 10+
- Python 3.12 (recommended for pinned scientific wheels)
- MongoDB Atlas cluster URI (or set `USE_IN_MEMORY_DB=true` for zero-setup local dev)

### Install Dependencies
```bash
# 1. Backend
cd backend && npm install

# 2. Frontend
cd ../frontend && npm install

# 3. Python AI Service (using Python 3.12)
cd ../ai-service
python3.12 -m venv .venv  # or: uv venv --python 3.12 .venv
source .venv/bin/activate
pip install -r requirements.txt
```

---

## 4. Environment Variables

Copy relevant keys from [.env.example](.env.example) into `backend/.env`, `frontend/.env`, and `ai-service/.env` (all `.env` files are gitignored; never commit real secrets).

| File | Key Variables | Notes |
|---|---|---|
| `backend/.env` | `NODE_ENV`, `PORT`, `CORS_ORIGIN`, `MONGODB_URI`, `USE_IN_MEMORY_DB`, `JWT_SECRET`, `AI_SERVICE_URL`, `WEATHER_API_KEY`, `WEATHER_API_BASE_URL`, `WEATHER_DEFAULT_QUERY`, `WEATHER_CACHE_TTL_MS`, `ENABLE_DEMO_MODE`, `DEMO_ADMIN_PASSWORD` | In production (`NODE_ENV=production`), `JWT_SECRET` (>= 32 chars, non-placeholder) and `MONGODB_URI` (when `USE_IN_MEMORY_DB=false`) are required at startup. `AI_SERVICE_URL` automatically normalizes `host:port` values from Render Blueprints to `http://host:port`. Keep `WEATHER_API_KEY` server-side only (never in `VITE_*` variables). |
| `frontend/.env` | `VITE_API_BASE_URL`, `VITE_SOCKET_URL`, `VITE_BACKEND_ORIGIN`, `VITE_APP_NAME`, `VITE_ENABLE_DEMO_BANNER` | In local dev, `VITE_API_BASE_URL=/api` and `VITE_BACKEND_ORIGIN=http://127.0.0.1:5001` avoid macOS AirPlay Receiver conflicts on port `5000`. For separate-origin production hosting (Netlify), set `VITE_API_BASE_URL=https://<backend>/api` and `VITE_SOCKET_URL=https://<backend>`. |
| `ai-service/.env` | `AI_PORT`, `AI_ENV`, `AI_CORS_ORIGINS`, `EXTERNAL_AI_API_KEY`, `EXTERNAL_AI_PROVIDER`, `EXTERNAL_AI_BASE_URL`, `EXTERNAL_AI_MODEL`, `GEMINI_MODEL`, `VISION_MODEL_PATH` | Loaded automatically via `python-dotenv` or `uvicorn --env-file .env`. Supports Google Gemini (`EXTERNAL_AI_PROVIDER=gemini`) or OpenAI-compatible endpoints (`EXTERNAL_AI_BASE_URL` + `EXTERNAL_AI_MODEL`), grounded in curated BM25 RAG docs (`ai-service/knowledge_base/`) and falling back to local extractive RAG (`LOCAL_RAG_EXTRACTION`) when unset or offline. |

---

## 5. Database Setup (MongoDB Atlas)
1. Create a MongoDB Atlas cluster and database user with `readWrite` privileges on `draincast_ai`.
2. Allowlist your backend outbound IP(s) in Atlas **Network Access**.
3. Set `USE_IN_MEMORY_DB=false` and `MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>.mongodb.net/draincast_ai?retryWrites=true&w=majority` in `backend/.env`.
4. Mongoose automatically creates all required indexes (`2dsphere`, compound time-series, and partial unique unresolved alert deduplication indexes) on startup.
5. **Backups & Recovery:** Enable MongoDB Atlas automated continuous backups or scheduled snapshots on production clusters before disabling `ENABLE_DEMO_MODE`. To re-seed demo records manually in dev: `cd backend && npm run seed:demo`.

---

## 6. Running Locally

### Option A — Unified Root Dev Runner (checks ports safely first)
```bash
npm run dev
```
This checks whether `:8000` (AI Service), configured backend port (`PORT`, e.g. `5001`), and `:5173` (Vite Frontend) are already serving DRAINCAST AI, starts any missing services cleanly, and exits with a clear error if an unrelated process (such as macOS AirPlay Receiver on `:5000`) holds a port.

### Option B — Start Each Service Manually
```bash
# Terminal 1 — Python AI Service (Port 8000)
cd ai-service && PYTHONPATH=. .venv/bin/uvicorn main:app --host 0.0.0.0 --port 8000 --env-file .env

# Terminal 2 — Backend API & Socket.IO (Port 5000, or 5001 on macOS if AirPlay uses 5000)
cd backend && npm run dev

# Terminal 3 — Frontend Vite Dev Server (Port 5173)
cd frontend && npm run dev
```

> **Note:** Do not run `npm run dev` inside `esp32/firmware/` — it contains Arduino C++ firmware (`draincast_node.ino`), not a Node.js package. Flash it with Arduino IDE or PlatformIO after copying `esp32/firmware/secrets.example.h` to `esp32/firmware/secrets.h`.

### Troubleshooting Local Startup
- **`EADDRINUSE` on port `5001` (or `5000`):** Run `lsof -nP -iTCP:5001 -sTCP:LISTEN` to verify if another DRAINCAST backend instance is already running (only stop the matching Node/tsx PID; on macOS, port `5000` is commonly used by ControlCenter/AirPlay Receiver, so use `PORT=5001` in `backend/.env` and `VITE_BACKEND_ORIGIN=http://127.0.0.1:5001` in `frontend/.env`).
- **Missing Weather Data:** Ensure `WEATHER_API_KEY` is set in `backend/.env` and restart the backend if edited. Keep weather keys strictly server-side.
- **Key Rotation:** Rotate any database URIs, JWT secrets, or third-party API keys that may have been exposed during development before deploying to production.

### Development Demo Accounts (`ENABLE_DEMO_MODE=true` only)
Five role-based demonstration accounts are automatically seeded using `DEMO_ADMIN_PASSWORD` (set this in `backend/.env` before seeding to enable demo sign-in):
- `superadmin@draincast.demo` (`SUPER_ADMIN`)
- `admin@draincast.demo` (`MUNICIPAL_ADMIN`)
- `officer@draincast.demo` (`FIELD_OFFICER`)
- `operator@draincast.demo` (`TECHNICAL_OPERATOR`)
- `citizen@draincast.demo` (`CITIZEN`)

> **Production Warning:** Set `ENABLE_DEMO_MODE=false` in production. `/api/settings/reset-demo` is blocked (`403`) whenever `ENABLE_DEMO_MODE=false`.

---

## 7. Running Automated Tests & Production Builds

```bash
# Run all automated suites (Backend Vitest + Frontend Vitest + AI Pytest) from root:
npm test

# Run typechecks & production builds for backend + frontend from root:
npm run build

# Or run each subsystem individually:
cd backend && npm test && npm run typecheck && npm run build
cd ai-service && PYTHONPATH=. .venv/bin/pytest -v
cd frontend && npm test && npm run typecheck && npm run build
```

---

## 8. Deployment & Smoke-Test Procedure

See [docs/deployment-guide.md](docs/deployment-guide.md) and [render.yaml](render.yaml) / [frontend/netlify.toml](frontend/netlify.toml):
1. Deploy **Backend** & **AI Service** via Render Blueprint (`render.yaml`) with `MONGODB_URI`, `CORS_ORIGIN`, `AI_CORS_ORIGINS`, `ENABLE_DEMO_MODE=false`, and generated `JWT_SECRET`.
2. Deploy **Frontend** via Netlify (`frontend/netlify.toml`) with `VITE_API_BASE_URL` and `VITE_SOCKET_URL` pointing to the Render backend URL.
3. **Post-Deployment Smoke Test:**
   - `GET https://<ai-service>/health` → returns `{"status":"HEALTHY"}`.
   - `GET https://<backend>/api/health` → returns `"databaseMode":"ATLAS_OR_URI"` and `"status":"HEALTHY"`.
   - Open Netlify URL `/login` → register a citizen account, submit a test report on `/citizen-reporting`, and verify persistence via `/reports/track/:reportId` and MongoDB Atlas Data Explorer.

---

## 9. Known Limitations
- **Computer Vision Inference:** When `VISION_MODEL_PATH` is unset, image inspection runs OpenCV preprocessing paired with a transparent heuristic adapter explicitly tagged `SIMULATED CLASSIFICATION`.
- **AI Assistant (RAG):** Uses heading-aware lexical BM25 retrieval over curated markdown documentation (`ai-service/knowledge_base/`, documented in [docs/rag-assistant.md](docs/rag-assistant.md)) paired with optional Google Gemini or OpenAI-compatible synthesis (`EXTERNAL_AI_API_KEY`). Falls back transparently to local extractive RAG (`LOCAL_RAG_EXTRACTION`) without an API key (dense vector embeddings are not used or claimed).
- **File Upload Storage:** Uploaded inspection/report photos are stored locally in `backend/uploads/`. On ephemeral cloud hosts (such as Render Starter without an attached persistent disk), uploaded files do not persist across container restarts unless backed by a mounted persistent volume or object storage (e.g., S3/GCS).
- **External Notifications:** Alerts operate in-app and over authenticated Socket.IO; SMS, WhatsApp, Telegram, and email gateways are not wired.
