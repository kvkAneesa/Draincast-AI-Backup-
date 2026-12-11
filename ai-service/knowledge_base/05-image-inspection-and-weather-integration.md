# Computer Vision Inspection & WeatherAPI.com Integration

## Drainage Image Inspection Pipeline (`/image-inspection`)
- Endpoint: `POST /api/ai/image-inspection` (authenticated multipart field `image`, max `5 MB`, allowed `JPEG`, `PNG`, `WEBP`).
- **Upload Security:** `multer` checks declared MIME type and file size; `validateImageMagicBytes` verifies actual binary magic headers and deletes invalid/spoofed files before persistence.
- **OpenCV Preprocessing (`vision_adapter.py`):** Decodes valid images (`<= 6 MB` decoded) and resizes to `224x224` to compute exact metrics: `width`, `height`, `mean_brightness`, Canny `edge_density`, HSV `water_surface_index`, and Laplacian `debris_texture_index`.
- **Classification Labels:**
  `Normal Drain Appearance`, `Visible Garbage or Debris`, `Visible Standing Water`, `Visible Overflow Indicator`, `Other`, `Uncertain / Insufficient Evidence`.
- **Simulation vs Configured Model Transparency:**
  - Unless `VISION_MODEL_PATH` points to an evaluated TensorFlow/Keras model (`.keras`/`.h5`), inference runs a transparent OpenCV heuristic demo adapter explicitly tagged `isSimulatedInference: true` and `inferenceModeLabel: "SIMULATED CLASSIFICATION"`.
  - When Python FastAPI is unreachable, Express applies a filename metadata fallback labelled `"SIMULATED CLASSIFICATION (AI SERVICE FALLBACK)"`.
  - All classifications default to `manualVerificationStatus: "PENDING"` until a staff officer records `CONFIRMED`, `OVERRIDDEN` (with required `manualVerificationLabel`), or `REJECTED`.
  - **Domain Caveat:** Visible debris or standing water in a surface photo never proves underground blockage; physical inspection is mandatory.

## WeatherAPI.com Live Precipitation Integration
- Endpoint: `GET /api/weather/current?drainId=...&q=...&refresh=true` (JWT-authenticated).
- **Secret Isolation:** `WEATHER_API_KEY` stays strictly on the Node.js backend (`env.weatherApiKey`) — it is never shipped in frontend `VITE_*` variables or API responses.
- **Location Resolution & Validation:** When `drainId` is specified, the backend looks up the drain's GeoJSON coordinates `[lng, lat]` from MongoDB. Custom queries (`q`) are validated strictly against safe regex patterns to prevent query injection. Unknown `drainId` values return `404`.
- **Caching & Concurrency:** Upstream WeatherAPI calls use request deduplication and a configurable TTL cache (`WEATHER_CACHE_TTL_MS`, default `300000` ms = 5 minutes).
- **Rainfall Risk Guidance (`derivedRainfallRiskRf`):** Combines current precipitation (`mm`), forecasted rain probability (`%`), and forecast accumulation (`0-100` scale) to guide parameter `Rf` in the Analytics Risk Evaluator. When `WEATHER_API_KEY` is unconfigured or upstream fails, status reports unavailable/error transparently rather than fabricating weather.
