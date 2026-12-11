# DRAINCAST AI — System Architecture

**Project:** DRAINCAST AI — Predictive Urban Drainage Intelligence & Waterlogging Decision Support Platform  
**Team:** AQUA KAVACHA AI  
**Core Operational Workflow:** `SENSE → ANALYSE → ASSESS RISK → VERIFY → PRIORITISE → ACT`

## 1. High-Level Architecture

```mermaid
flowchart LR
  ESP32["ESP32 / ESP32-S3 Nodes\n(JSN-SR04T + Rain ADC)"] -->|HTTPS + x-device-api-key| API["Node.js / Express API\n+ Socket.IO"]
  Citizens["Citizens & Field Officers\n(Responsive Web App)"] -->|HTTPS + JWT| FE["React + TypeScript + Tailwind\n(Leaflet GIS + Recharts)"]
  FE <-->|REST + Socket.IO| API
  API <-->|Mongoose ODM + 2dsphere| DB[("MongoDB Atlas\n(12 Collections)")]
  API <-->|REST JSON| AI["Python FastAPI AI Service\n(OpenCV + Scikit-learn + Adapter)"]
```

## 2. Subsystem Responsibilities
1. **Frontend (`frontend/`)**: Enterprise smart-city SaaS command platform built with React 18, TypeScript, Vite, Tailwind CSS, React Router, Recharts, and React Leaflet. Enforces role-aware navigation, provenance labeling (`DEMO_SIMULATED`, `IOT_DEVICE`, `USER_SUBMITTED`, `AI_ANALYSIS`, `EXTERNAL_SOURCE`), and responsive mobile/desktop layouts.
2. **Backend API (`backend/`)**: Express + TypeScript modular backend hosting 14 REST route namespaces, JWT + RBAC authentication, SHA-256 timing-safe ESP32 device authentication, explainable risk computation, `conditionKey` alert deduplication, Multer image upload validation, Helmet/CORS/rate limiting, Socket.IO realtime pub/sub, and immutable audit logging.
3. **AI/ML Intelligence Service (`ai-service/`)**: FastAPI microservice providing OpenCV image preprocessing, modular vision inference (explicitly tagged `SIMULATED CLASSIFICATION` unless a real Keras model is mounted via `VISION_MODEL_PATH`), explainable risk scoring, Scikit-learn IsolationForest + rule-based anomaly detection, and a read-only contextual assistant adapter.
4. **ESP32 Edge Firmware (`esp32/`)**: Arduino C++ firmware for ESP32 DevKit V1 and ESP32-S3 with median-of-5 JSN-SR04T filtering, uncalibrated rain ADC sampling, local buzzer/LED warning, NTP timestamp sync, and authenticated HTTPS telemetry + heartbeat transmission.

## 3. Data Provenance & Separation of Demo vs. Production
- Every domain record carries a `provenance` enum and an `isDemo` boolean flag.
- Demo records use clearly marked `DEMO_COORDINATES` and `DEMO_SIMULATED` labels and can be isolated or hidden via the top-bar provenance switcher (`All Sources`, `Demo Mode Only`, `Production Only`).
- Authorised administrators can trigger `POST /api/settings/reset-demo`, which refreshes strictly `isDemo: true` records while preserving all production data untouched.
