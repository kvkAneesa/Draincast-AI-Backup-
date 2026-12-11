# DRAINCAST AI — REST & WebSocket API Documentation

Base URL (Local Dev): `http://localhost:5000/api`  
Response envelope:
```json
{
  "success": true,
  "message": "OK",
  "data": {},
  "timestamp": "2026-12-11T12:00:00.000Z"
}
```

## 1. Authentication (`/api/auth`)
- `POST /api/auth/login` — Authenticate with email/password; returns JWT token & profile.
- `POST /api/auth/register` — Public citizen registration (strictly enforces `CITIZEN` role).
- `GET /api/auth/me` — Authenticated user profile (`Bearer <token>`).
- `POST /api/auth/logout` — Audit-logged sign-out.
- `GET /api/auth/demo-info` — Non-secret demo role directory (when `ENABLE_DEMO_MODE=true`).

## 2. Users (`/api/users`)
- `GET /api/users` — List users (Super Admin, Municipal Admin, Officer, Tech Operator).
- `PATCH /api/users/me` — Update own profile name, department, phone.
- `PATCH /api/users/:id` — Update role or active status (Admin only; `SUPER_ADMIN` assignment restricted to Super Admin).

## 3. Command Centre Dashboard (`/api/dashboard`)
- `GET /api/dashboard/summary?dataMode=all|demo|production&hours=24&zone=ALL&riskCategory=ALL` — Aggregated KPIs, 6 chart datasets, recent alerts, and location event summary.

## 4. Drainage Assets (`/api/drains`)
- `GET /api/drains` — Filterable list of drainage assets with device connectivity & risk status.
- `GET /api/drains/:drainId` — Full GIS Digital Twin side-panel bundle (readings, risk explanation, tasks, citizen reports, alerts, offline banner).
- `POST /api/drains` — Register drainage asset (Admin / Technical Operator).
- `PATCH /api/drains/:drainId` — Update coordinates, thresholds, or metadata.

## 5. ESP32 IoT Ingestion (`/api/iot`)
- `POST /api/iot/readings` — **Device-authenticated** (`x-device-api-key` header + `deviceId`). Ingests `waterLevelDistanceCm` and `rainSensorRaw`, derives calibrated depth, runs anomaly baseline, computes explainable risk, deduplicates alerts, and emits Socket.IO `sensor:reading`.
- `POST /api/iot/heartbeat` — **Device-authenticated** heartbeat updating `lastSeenAt` and `ONLINE` status.
- `GET /api/iot/latest/:deviceId` — Latest reading + offline banner if stale.
- `GET /api/iot/history/:deviceId?hours=48&limit=50` — Time-series sensor readings.

## 6. Device Registry (`/api/devices`)
- `GET /api/devices` — List registered ESP32/ESP32-S3 devices with computed connectivity.
- `POST /api/devices` — Provision device and return `oneTimeApiKey` once (stores SHA-256 hash).
- `PATCH /api/devices/:id` — Update ultrasonic mount height, rain dry/wet ADC baselines, drain link, or status.

## 7. Predictive Analytics (`/api/analytics`)
- `POST /api/analytics/calculate-risk` — Live explainable risk evaluation returning contributions and `INSUFFICIENT_DATA` when essential inputs are absent.
- `GET /api/analytics/overview` — Location comparison, rainfall vs water-level scatter points, anomaly log, and risk history.
- `GET /api/analytics/export?format=csv|json` — Downloadable risk assessment report.

## 8. AI Vision & Assistant (`/api/ai`)
- `POST /api/ai/image-inspection` — Multipart image upload (`image` field, JPEG/PNG/WEBP ≤ 5 MB). Proxies to FastAPI OpenCV/vision service and persists record.
- `GET /api/ai/image-inspection` — List inspection history.
- `PATCH /api/ai/image-inspection/:id/verify` — Manual officer verification (`CONFIRMED | OVERRIDDEN | REJECTED`).
- `POST /api/ai/assistant` — Rate-limited, JWT-authenticated read-only project-aware RAG assistant (`{ question, drainCode?, dataMode?, history? }` → returns `{ answer, provider, mode, answerMode, retrievalPerformed, knowledgeScope, sources[], referencedMetrics[], disclaimer }`). See [docs/rag-assistant.md](rag-assistant.md).

## 9. Citizen Reporting (`/api/reports`)
- `POST /api/reports` — Public or authenticated submission with optional photo & explicit GPS consent.
- `GET /api/reports` — Privacy-safe list (strips `reporterRef` and `reporterContactPrivate`).
- `GET /api/reports/track/:reportId` — Public status tracker.
- `PATCH /api/reports/:id/status` — Update status (Officer/Admin).

## 10. Alerts (`/api/alerts`), Tasks (`/api/tasks`), Notifications (`/api/notifications`), Audit (`/api/audit`), Settings (`/api/settings`), Weather (`/api/weather`)
- `GET /api/alerts`, `PATCH /api/alerts/:id/acknowledge`, `PATCH /api/alerts/:id/assign`, `PATCH /api/alerts/:id/resolve`
- `GET /api/tasks`, `POST /api/tasks`, `PATCH /api/tasks/:id/status`, `POST /api/tasks/:id/notes`, `POST /api/tasks/:id/evidence`
- `GET /api/notifications`, `PATCH /api/notifications/:id/read`
- `GET /api/audit` — Security posture & paginated audit log explorer (Admin / Tech Operator).
- `GET /api/settings`, `PATCH /api/settings/:key`, `POST /api/settings/reset-demo`
- `GET /api/weather/current?drainId=...&q=...&refresh=true` — Authenticated WeatherAPI.com proxy with 5-minute TTL cache, drain GPS coordinate lookup, and `derivedRainfallRiskRf` guidance score.

## 11. Socket.IO Real-Time Events
- Authentication: Requires valid JWT (`socket.handshake.auth.token` or `Authorization: Bearer`) checked against active user + `tokenVersion`.
- Client emits: `subscribe:drain` (`drainCode`), `unsubscribe:drain` (`drainCode`).
- Server broadcasts (role-scoped to prevent duplicate emission and shield internal operational payloads from non-staff accounts): `sensor:reading`, `device:heartbeat` (`role:staff` only), `alert:created`, `alert:updated`.
