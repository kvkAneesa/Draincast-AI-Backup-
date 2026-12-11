# DRAINCAST AI — Platform Overview & Core Modules

## Purpose & Operational Workflow
DRAINCAST AI (Team AQUA KAVACHA AI) is an AIoT urban drainage monitoring, flood-risk intelligence, and municipal field decision-support platform.
- Core tagline: "Detect Abnormal Drain Behaviour. Predict Local Risk. Prioritise Action."
- Core operational workflow: `SENSE → ANALYSE → ASSESS RISK → VERIFY → PRIORITISE → ACT`.
- The platform emphasizes explainable engineering risk scoring, explicit provenance labelling, honest reporting when sensor or model data is unavailable, and mandatory human field verification before civil remediation.

## Web Application Modules (12 Routes)
1. `/login` — JWT authentication and public Citizen Registration with 5-role RBAC enforcement.
2. `/dashboard` — Operational Command Centre displaying live drainage KPIs, 6 Recharts visualisations, time/zone/risk filters, weather risk context, and recent alerts.
3. `/digital-twin` — Interactive React Leaflet GIS map showing drains coded by risk category, debounced zone/search filters, and an asset evidence side panel.
4. `/drain-intelligence` — Real-time Socket.IO telemetry stream (`sensor:reading`), calibrated JSN-SR04T ultrasonic depth and analog moisture charts, calibration controls, and explicit offline banners when nodes go stale.
5. `/image-inspection` — Drainage image upload interface (`JPEG`, `PNG`, `WEBP` up to 5 MB) running OpenCV preprocessing and visual inspection with explicit `SIMULATED CLASSIFICATION` disclosure unless a trained Keras model is mounted.
6. `/analytics` — Explainable risk score calculator (`R = 0.30W + 0.25D + 0.20Rf + 0.15H + 0.10C`), drainage location comparisons, rainfall vs water-level scatter plots, anomaly event logs, and formula-safe CSV/JSON exports.
7. `/citizen-reporting` — Public or authenticated urban waterlogging/clogging reporting with explicit GPS consent, optional photo attachment, and public Report ID tracking (`/reports/track/:reportId`).
8. `/officer-workspace` — Municipal staff workspace managing the 6-stage inspection task lifecycle (`OPEN → ASSIGNED → IN_PROGRESS → FIELD_VERIFIED → RESOLVED → CLOSED`), field notes, and verification evidence uploads.
9. `/ai-assistant` — Read-only project-aware RAG operational assistant combining verified project documentation with authenticated scoped MongoDB database context.
10. `/alerts` — Unified Alert Centre displaying `conditionKey`-deduplicated alerts with occurrence counts, acknowledge/assign/resolve actions, and inspection task escalation.
11. `/security` — Admin/Operator security posture dashboard and filterable immutable `AuditLog` explorer.
12. `/settings` — User profile settings, ESP32 device registration (one-time API key generation), drain asset creation, configurable risk weights, and admin-only demo dataset reset (disabled in production).

## Digital Twin GIS & Telemetry Visualization
- The **Digital Twin** (`/digital-twin`) provides a geospatial digital representation of all monitored urban drains on an interactive **React Leaflet** map backed by MongoDB `2dsphere` GeoJSON coordinates.
- Drain markers are colour-coded by real-time computed risk category (`LOW`, `MEDIUM`, `HIGH`, `CRITICAL`, `INSUFFICIENT_DATA`) and filterable by zone, risk tier, `dataMode`, and debounced search.
- Selecting any drain opens an evidence side panel unifying calibrated ultrasonic depth trends, latest risk factor contributions (`W/D/Rf/H/C`), linked ESP32 connectivity (`ONLINE` / `OFFLINE` / `MAINTENANCE`), open alerts, inspection tasks, and citizen reports.
- Demo assets carry explicit `DEMO_COORDINATES` provenance labels so prototype demonstration locations are never confused with surveyed field coordinates.

## Data Provenance & Data Mode Isolation
Every operational record tags its `provenance` (`DEMO_SIMULATED`, `IOT_DEVICE`, `EXTERNAL_SOURCE`, `USER_SUBMITTED`, `AI_ANALYSIS`) and `isDemo` boolean.
- The global `dataMode` selector (`all`, `demo`, `production`) scopes API queries and assistant telemetry context so demonstration records never silently mix with live production field assets when `production` is chosen.
- Demo records use explicit `DEMO_COORDINATES` and `DEMO_SIMULATED` markings.

## Getting started with DrainCast
DrainCast AI is a drainage monitoring system built by Team AQUA KAVACHA AI. It helps municipal teams decide which drains need inspection first.
For example, rising water can increase a drain’s risk score. An officer can review the readings, inspect the location and record what happened.
Start in **Command Centre** for network totals. Open **GIS Digital Twin** to locate a drain or **Drain Intelligence** to check sensor readings. To flag a problem yourself, use **Citizen Reporting**.
Choose **Production Only** to exclude simulated records.

## Dashboard weather and city selection
In **Command Centre**, find **Live Weather & Precipitation Context**. Choose **My live location** and allow browser location access, or search for an Indian city and select it.
Press **Sync Weather** to refresh that location. The panel labels its fallback corridor if GPS is unavailable.

## Command Centre dashboard guide
Start with **Critical Risk** and **High Risk** to see which sites need attention. Use the zone and time filters to narrow the view.
Compare **Devices Online** with **Connected Sensors**. Registered devices may be offline. Check the last sensor reading in **Drain Intelligence** before interpreting a chart.
Use **GIS Digital Twin** to find the site, **Alerts & Rules** to review alerts and **Citizen Reporting** to submit evidence.

## Waterlogging and drainage
Waterlogging happens when water collects faster than it drains away. Heavy rain, a blockage or limited drain capacity can contribute.
DrainCast uses water level, wetness and changes over time to highlight possible problems. A high reading alone cannot confirm a blockage. Field verification is needed.

## Assistant capabilities
I’m the DrainCast assistant. I can explain how the system works, check recorded readings and alerts, or walk you through a task.
For example, select a drain and ask “What’s the latest water depth?” I can read the data available to your role, but I can’t change records or close alerts.

## DrainCast features
**Command Centre** and **GIS Digital Twin** show network conditions and locations. **Drain Intelligence** shows ESP32 telemetry.
**Predictive Analytics** explains risk scores. **AI Image Inspection** helps review photos, and **Citizen Reporting** lets people flag and track problems.
**Alerts & Rules** and **Officer Workspace** help municipal teams review incidents, assign inspections and record outcomes.
