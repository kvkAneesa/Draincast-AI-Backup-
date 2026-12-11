# API Endpoints & MongoDB Schema Reference

## REST API Namespaces (`backend/src/routes/`)
All API responses follow the unified envelope `{ success: boolean, message?: string, data?: ..., error?: { code, message }, timestamp: string }`:
1. `/api/health` — Public health check returning `status: "HEALTHY"`, `databaseMode`, `demoModeEnabled`, `weatherConfigured`.
2. `/api/auth` — `POST /login`, `POST /register` (strictly creates `CITIZEN`), `GET /me`, `POST /logout` (increments `tokenVersion`), `GET /demo-info`.
3. `/api/users` — `GET /` (staff list), `PATCH /me` (self profile), `PATCH /:id` (admin role/active updates; self-deactivation blocked).
4. `/api/dashboard` — `GET /summary?dataMode=all|demo|production&hours=24&zone=ALL&riskCategory=ALL`.
5. `/api/drains` — `GET /`, `GET /:drainId`, `POST /`, `PATCH /:drainId`.
6. `/api/iot` — `POST /readings`, `POST /heartbeat` (ESP32 `x-device-api-key` auth), `GET /latest/:deviceId`, `GET /history/:deviceId`.
7. `/api/devices` — `GET /`, `POST /` (returns one-time API key once), `PATCH /:id` (calibration & status).
8. `/api/analytics` — `POST /calculate-risk`, `GET /overview`, `GET /export?format=csv|json`.
9. `/api/ai` — `GET /image-inspection`, `POST /image-inspection`, `PATCH /image-inspection/:id/verify`, `POST /assistant` (read-only project-aware RAG assistant).
10. `/api/reports` — `POST /`, `GET /`, `GET /track/:reportId`, `PATCH /:id/status`.
11. `/api/alerts` — `GET /`, `PATCH /:id/acknowledge`, `PATCH /:id/assign`, `PATCH /:id/resolve`.
12. `/api/tasks` — `GET /`, `POST /`, `PATCH /:id/status`, `POST /:id/notes`, `POST /:id/evidence`.
13. `/api/notifications` — `GET /`, `PATCH /:id/read`.
14. `/api/audit` — `GET /` (security posture + paginated logs).
15. `/api/settings` & `/api/weather` — `GET /settings`, `PATCH /settings/:key`, `POST /settings/reset-demo`; `GET /weather/current`.

## Python AI Microservice Endpoints (`ai-service/`)
- `GET /health` — Reports `status: "HEALTHY"`, `vision_mode`, `assistant_mode` (`EXTERNAL_AI` | `RULE_BASED_DEMO_ADAPTER`), `assistant_provider`, and knowledge-base readiness.
- `POST /api/v1/vision/inspect` — Base64 drain image OpenCV metrics + model/simulated classification.
- `POST /api/v1/risk/calculate` — Prototype risk formula evaluation with `INSUFFICIENT_DATA` guard.
- `POST /api/v1/analytics/anomaly` — Chronological UTC sorting + rule-based + IsolationForest anomaly detection.
- `POST /api/v1/assistant/query` — Project-aware RAG retrieval (BM25 over curated markdown docs) + optional Gemini/OpenAI-compatible synthesis + grounded extractive fallback.

## MongoDB Collections (`draincast_ai` — 12 Domain Models + Counter)
The database uses 12 Mongoose collections in `backend/src/models/`:
1. `User`, 2. `Drain` (`2dsphere`), 3. `Device`, 4. `SensorReading` (time-series compound index `{ drainCode: 1, recordedAt: -1 }`), 5. `RiskAssessment`, 6. `Alert` (partial unique active `conditionKey` index), 7. `CitizenReport` (`2dsphere`, `reporterRef` private), 8. `InspectionTask`, 9. `ImageInspection`, 10. `AuditLog`, 11. `Notification`, 12. `SystemSetting` (plus `Counter` for collision-free sequential IDs).
