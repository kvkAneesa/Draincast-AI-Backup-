# DRAINCAST AI — AI/ML & Explainable Risk Model Documentation

## 1. Prototype Explainable Risk Model
DRAINCAST AI implements a transparent, configurable weighted decision-support score:

$$R = 0.30W + 0.25D + 0.20R_f + 0.15H + 0.10C$$

Where each input is normalised to `[0, 100]`:
- **W**: Normalised water-level risk (derived from calibrated ultrasonic water depth vs. drain capacity).
- **D**: Drainage abnormality score (surge rate, statistical Z-score / IsolationForest outlier, and slow-recession persistence during low-moisture conditions).
- **Rf**: Uncalibrated local moisture / rainfall risk indicator.
- **H**: Configured historical / location vulnerability score.
- **C**: Corroborating active citizen-report evidence score.

### Prototype Classification Bands
| Category | Score Range | Intended Operational Meaning |
|---|---|---|
| `LOW` | 0–24 | Routine monitoring |
| `MEDIUM` | 25–49 | Watchlist — monitor trend |
| `HIGH` | 50–74 | Elevated risk — schedule verification |
| `CRITICAL` | 75–100 | Immediate municipal inspection priority |
| `INSUFFICIENT_DATA` | `null` | Essential telemetry (`W`, `D`, or `Rf`) unavailable |

> **Important Scientific Disclosure:** These weights and thresholds are initial engineering assumptions for inspection prioritisation, **not a scientifically validated flood-prediction model**. Missing essential inputs always return `INSUFFICIENT_DATA` rather than silently substituting zero.

## 2. Anomaly Detection Baseline
Implemented in both the Node.js ingestion pipeline (`backend/src/services/riskService.ts`) and Python AI microservice (`ai-service/app/services/risk_engine.py`):
- **Rule-based baseline**: Flags rapid upward surges (≥ +15% fill between readings) and sustained elevated depth (≥ 60% fill across 3+ readings) under dry/low-moisture conditions (`slow recession indicator`).
- **Scikit-learn IsolationForest baseline**: Runs on windows of ≥ 8 telemetry points over `(water_fill_percent, rain_moisture_index)` to detect multivariate outliers.

## 3. Computer Vision Inspection Service
Implemented in `ai-service/app/models/vision_adapter.py`:
- Uses **OpenCV** (`cv2`) to compute resolution, mean brightness, Canny edge density, HSV water-surface reflectivity index, and Laplacian debris texture variance.
- **Modular Model Slot**: If `VISION_MODEL_PATH` points to an evaluated TensorFlow/Keras model (`.keras`/`.h5`), the service loads and executes it.
- **Transparent Demo Mode**: When no trained model is present, the service runs the OpenCV heuristic demo adapter and explicitly labels every response **`SIMULATED CLASSIFICATION`** (`is_simulated_inference: true`). No unverified accuracy claims are made.
- **Domain Caveat**: Surface debris or standing water in a photograph is never treated as proof of underground blockage; field officer verification is required.
