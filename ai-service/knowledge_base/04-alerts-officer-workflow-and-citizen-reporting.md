# Alerts, Municipal Officer Workspace & Citizen Reporting Workflows

## Unified Alert Centre & Deduplication
- Alerts are triggered automatically from IoT critical/warning levels, abnormality detection, image inspection flags (`Visible Overflow Indicator`, `Visible Garbage or Debris`, `Visible Standing Water`), or manual staff escalation (`POST /api/alerts`).
- **Deduplication (`conditionKey`):** Unresolved alerts (`OPEN`, `ACKNOWLEDGED`, `ASSIGNED`) share a MongoDB partial unique index on `conditionKey` (e.g., `WATER_CRITICAL:DRN-DEMO-001`). Repeated triggers increment `occurrenceCount` and refresh `lastTriggeredAt` rather than flooding operators with duplicate alerts.
- **Lifecycle Actions (Staff Roles Only):** Authorised staff (`SUPER_ADMIN`, `MUNICIPAL_ADMIN`, `FIELD_OFFICER`, `TECHNICAL_OPERATOR`) can `acknowledge`, `assign` (creates a targeted in-app `Notification`), `escalate` to an Inspection Task, and `resolve` with `resolutionNote`.

## Officer Workspace & 6-Stage Inspection Task Workflow
- Only operational staff (`SUPER_ADMIN`, `MUNICIPAL_ADMIN`, `FIELD_OFFICER`, `TECHNICAL_OPERATOR`) can access `/officer-workspace` and `/api/tasks`. `CITIZEN` accounts are strictly blocked (`403 Forbidden`).
- Tasks progress through a validated 6-stage state machine recorded in `statusHistory`:
  `OPEN → ASSIGNED → IN_PROGRESS → FIELD_VERIFIED → RESOLVED → CLOSED`.
- Arbitrary invalid jumps (such as skipping directly from `OPEN` to `FIELD_VERIFIED`) are rejected with `400`.
- Officers can attach timestamped `inspectionNotes` and upload on-site verification photos (`POST /api/tasks/:id/evidence`, MIME + magic-byte validated JPEG/PNG/WEBP ≤ 5 MB) along with mandatory `resolutionRemarks`.

## Citizen Reporting & Privacy Protections
- Citizens can submit flood/waterlogging/drain-blockage reports at `/citizen-reporting` (authenticated or anonymous public submission, with strict rate limiting).
- **Explicit GPS Consent:** Coordinates (`latitude`, `longitude`) are stored only when `gpsConsentGranted` is explicitly `true`.
- **PII Stripping:** Private fields `reporterRef` and `reporterContactPrivate` are marked `select: false` in MongoDB and stripped from both `GET /api/reports` and public status tracking (`GET /api/reports/track/:reportId`). Citizens look up status publicly using their sequential `reportId` (e.g., `RPT-...`).
- Staff can triage citizen reports (`PATCH /api/reports/:id/status`) and link active citizen evidence into drainage risk factor `C`.

## Report a blockage or waterlogging
Open **Citizen Reporting**. Enter a title, choose a category and describe the blockage or waterlogging.
Add a landmark and the incident location. Enter coordinates manually or give consent to use GPS. Attach a photo if available.
Submit the report and save your **Report ID**. Enter that ID in the tracking form to check the status.
