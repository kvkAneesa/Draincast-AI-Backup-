# System Architecture, Security Controls & Role-Based Access Control (RBAC)

## Five-Role RBAC Hierarchy
DRAINCAST AI enforces JWT authentication and role-based access control server-side via `requireAuth` and `requireRoles(...)` (`backend/src/middleware/auth.ts`):
1. `SUPER_ADMIN` — Full platform governance, user role updates (including `SUPER_ADMIN` assignment), audit logs, demo resets, operational management.
2. `MUNICIPAL_ADMIN` — Manage drains, devices, users (except modifying `SUPER_ADMIN`), settings, alerts, tasks, demo resets (`ENABLE_DEMO_MODE=true` only).
3. `FIELD_OFFICER` — Officer Workspace tasks, evidence uploads, verification labels on image inspections, alert handling, citizen report triage.
4. `TECHNICAL_OPERATOR` — Drain & ESP32 provisioning, ultrasonic/rain calibration updates, audit log viewing, alert/task workflows, telemetry diagnostics.
5. `CITIZEN` — View dashboard/digital-twin/analytics/weather/alerts, submit/track citizen reports, upload drainage inspection images, query read-only AI Assistant (`CITIZEN` accounts are strictly blocked `403` from `/api/tasks`, `/api/users`, `/api/audit`, `/api/settings` mutations).

## Application & Communication Security Hardening
- **JWT Revocation (`tokenVersion`):** Logging out (`POST /api/auth/logout`) or role/account deactivation increments `User.tokenVersion` in MongoDB, immediately invalidating active tokens upon `verifyJwtAndLoadUser`.
- **Password Hashing:** `bcryptjs` with configurable rounds (`BCRYPT_ROUNDS=10+`). Passwords are `select: false` and never returned or logged.
- **Socket.IO Authentication & Room Isolation:** WebSocket/polling handshakes verify JWT + active `tokenVersion`. Operational `device:heartbeat` events are broadcast only to `role:staff` rooms so private device metadata never reaches non-staff accounts, preventing duplicate emissions.
- **Injection & Header Protections:** Express enforces `app.set('query parser', 'simple')` (neutralizing MongoDB `$ne`/`$gt` operator injection in query params), strict CORS origin allowlists (`CORS_ORIGIN`), `helmet()` headers, request body limits (`2mb`), and tiered `express-rate-limit` limits (`generalLimiter`, `authLimiter`, `iotLimiter`, `assistantLimiter`).
- **CSV Formula Injection Protection:** `/api/analytics/export?format=csv` neutralizes cells beginning with `=`, `+`, `-`, or `@`.
- **Read-Only AI Assistant Security:** `POST /api/ai/assistant` requires valid JWT auth, derives `user_role` strictly from `req.user.role` (ignoring any client-supplied role), never forwards user/citizen PII or system secrets to LLMs, treats documentation and chat history as untrusted evidence, and blocks privileged/secret-exfiltration requests deterministically.
- **Audit Logging:** Security-critical actions (`LOGIN`, `ACCESS_DENIED`, `IOT_AUTH_FAILED`, `USER_UPDATED`, `DEMO_RESET`, image verification, alert actions) persist to the `AuditLog` collection.

## DrainCast system architecture
DrainCast connects ESP32 sensors, a Node.js backend, MongoDB, a Python AI service and a React dashboard.
1. The ESP32 measures distance to water and surface moisture. It sends readings directly over Wi-Fi or through the browser’s USB connection.
2. The Express backend checks the device credentials, calculates water depth and risk, and stores readings in MongoDB.
3. Socket.IO updates the dashboard. Officers can review alerts and assign inspections. FastAPI supports image inspection and the read-only assistant.
