# DRAINCAST AI — Automated & Live Verification Testing Report

**Date:** 2026-12-11  
**Platform:** DRAINCAST AI (Team AQUA KAVACHA AI)

---

## 1. Summary of Executed Test Suites

| Subsystem | Test Runner / Command | Result | Coverage Highlights |
|---|---|---|---|
| Backend Risk Engine & Calibration | `cd backend && npm test` (`src/tests/riskService.test.ts`) | **7 / 7 PASSED** | Weighted formula `R = 0.30W + 0.25D + 0.20Rf + 0.15H + 0.10C`, LOW/MEDIUM/HIGH/CRITICAL bands, `INSUFFICIENT_DATA` on missing essential inputs, proportional normalisation for optional missing inputs, weight validation, ultrasonic depth derivation, rain ADC indicator, slow-recession anomaly detection |
| Backend REST API, Weather, Upload & Socket.IO Integration | `cd backend && npm test` (`src/tests/api.test.ts`) | **13 / 13 PASSED** | Health check, JWT login/logout `tokenVersion` revocation, 5-role RBAC + privilege-escalation block, ESP32 device key hashing & ingestion, deduplicated alerts, WeatherAPI parsing/caching/`derivedRainfallRiskRf` (stubbed `axios.get`), evidence upload orphan cleanup, assignee notifications, per-key settings validation, `MAINTENANCE` `/iot/latest` preservation, authenticated & role-scoped Socket.IO polling handshake, and project-aware AI Assistant JWT/dataMode/RBAC/source propagation/`SERVICE_FALLBACK`/rate-limiter verification |
| Frontend Component, Auth, Routing & Weather UI | `cd frontend && npm test` (`src/tests/app.test.tsx`) | **9 / 9 PASSED** | Login/registration validation, public Citizen Reporting header nav, CITIZEN RBAC redirect from `/officer-workspace`, Analytics `INSUFFICIENT_DATA` + `Use Live Weather Rf`, Settings modal confirmation, `LiveWeatherWidget`, `DrainIntelligencePage` empty state, `AIAssistantPage` conversational badges (`Greeting`/`Project Knowledge`/`Documentation + Live Data`), sources, empty-input validation, follow-up filtering, retry & clear chat, and `DataMode` isolation (mocked `api`/`socket`) |
| Python FastAPI AI & Vision Service | `cd ai-service && PYTHONPATH=. .venv/bin/pytest -v` | **16 / 16 PASSED** | `/health`, risk engine + `INSUFFICIENT_DATA` guard + invalid-weight rejection, OpenCV decoding & `SIMULATED CLASSIFICATION` labeling, IsolationForest + mixed-timezone chronological anomaly sorting, malformed/non-image base64 rejection, conversational intent routing (`GREETING`/`CONVERSATIONAL`/`OUT_OF_SCOPE` bypassing RAG cleanly), curated BM25 RAG chunking/deduplication/empty-index resilience, follow-up coreference resolution (`What does D represent?`, `Tell me more`), live DB + missing drain honesty, Gemini + OpenAI-compatible RAG synthesis & timeout/malformed fallbacks, history length validation, and deterministic RBAC/prompt-injection guardrails |
| Backend TypeScript Production Build | `cd backend && npm run typecheck && npm run build` | **PASSED (0 errors)** | Clean `tsc --noEmit` and CommonJS compilation to `backend/dist/` |
| Frontend TypeScript & Vite Production Build | `cd frontend && npm run typecheck && npm run build` | **PASSED (0 errors)** | Full strict TypeScript check + lazy-split production Vite bundle (`frontend/dist/`) |
| Live Full-Stack HTTP & Socket.IO E2E Verification | Built Express (`dist/app.js`) → MongoDB Atlas (`draincast_ai`) + FastAPI RAG (`:8000`) + Google Gemini (`gemini-3.5-flash-lite`) | **PASSED** | Verified live `/api/ai/assistant` authentication, RAG retrieval over `ai-service/knowledge_base/`, accurate `D`/`C` risk definitions, `RAG_LLM_SYNTHESIS` source citations, unknown-question `INSUFFICIENT_EVIDENCE` refusal, deterministic `SECURITY_GUARDRAIL` block, and clean logout revocation |
| Interactive Chrome DevTools UI Walkthrough | `chrome_devtools` browser subagent on `http://localhost:5173` | **BLOCKED** | Chrome remote debugging (`DevToolsActivePort`) unavailable on host Chrome profile; visual inspection deferred until user enables `chrome://inspect/#remote-debugging` |

---

## 2. Acceptance Criteria Verification Checklist
- [x] Login and 5-role RBAC navigation implemented & tested.
- [x] Command Centre Dashboard loads real API data with 6 Recharts visualisations & filters.
- [x] Interactive GIS Digital Twin map (React Leaflet) with risk-coded markers and asset detail panel.
- [x] Drain Intelligence with Socket.IO live telemetry, calibration settings, and explicit `DEVICE OFFLINE – LAST DATA RECEIVED AT [TIMESTAMP]` banners.
- [x] Explainable risk assessment (`R = 0.30W + 0.25D + 0.20Rf + 0.15H + 0.10C`) with safe `INSUFFICIENT_DATA` handling.
- [x] AI Image Inspection upload workflow with file validation, OpenCV preprocessing, explicit `SIMULATED CLASSIFICATION` labeling, and manual verification.
- [x] Citizen Reporting with explicit GPS consent, photo upload, status tracking, and privacy protection.
- [x] Municipal Officer Workspace with validated 6-stage task workflow, notes, evidence upload, and status audit trail.
- [x] Unified Alert Centre with `conditionKey` deduplication, acknowledgement, resolution, and task escalation.
- [x] ESP32 / ESP32-S3 ingestion API (`POST /api/iot/readings`, `POST /api/iot/heartbeat`) + Arduino firmware + 3.3V Echo divider documentation.
- [x] Separated Demo Mode (`DEMO_SIMULATED`, `DEMO_COORDINATES`) with permanent `DEMO DATA` banner and admin-only reset.
- [x] Deployment configs (`frontend/netlify.toml`, `render.yaml`, `.env.example`) and complete documentation suite in `docs/`.
