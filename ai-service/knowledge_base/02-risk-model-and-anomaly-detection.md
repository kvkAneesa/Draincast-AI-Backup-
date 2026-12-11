# Explainable Risk Scoring & Anomaly Detection Methodology

## Prototype Explainable Risk Formula
DrainCast ranks inspection priority from 0 to 100. A higher score means a site needs attention sooner. The default weights are configurable.
`R = 0.30W + 0.25D + 0.20Rf + 0.15H + 0.10C`
- **W (30% — Water-Level Risk)** measures how full the drain is using calibrated ultrasonic distance.
- **D (25% — Drainage Abnormality Score)** captures unusual changes such as a sudden rise or slow recession. It does not measure flow velocity.
- **Rf (20% — Rainfall Indicator Risk)** uses a wetness indicator or weather guidance. Raw sensor readings are not rainfall in millimetres.
- **H (15% — Historical Vulnerability)** reflects how prone the location is to waterlogging.
- **C (10% — Citizen-Report Evidence)** reflects recent reports linked to the drain.
Example with the default weights and fictional inputs W=80, D=60, Rf=50, H=40 and C=0 gives 24 + 15 + 10 + 6 + 0 = **55/100**, in the HIGH band.

## Classification Bands
- `LOW`: `0 – 24` (Routine monitoring)
- `MEDIUM`: `25 – 49` (Watchlist — monitor trend)
- `HIGH`: `50 – 74` (Elevated risk — schedule verification)
- `CRITICAL`: `75 – 100` (Immediate municipal inspection priority)
- `INSUFFICIENT_DATA`: `score = null` (Returned when one or more essential telemetry inputs `W`, `D`, or `Rf` are unavailable)

## Missing Input Safeguards & Weight Normalization
- If any **essential** factor (`W`, `D`, or `Rf`) is missing or `null`, the risk engine strictly returns `category: "INSUFFICIENT_DATA"` and `score: null`. It NEVER substitutes zero for missing sensor inputs.
- If essential inputs (`W`, `D`, `Rf`) are present and only optional factors (`H` or `C`) are missing, weights are proportionally renormalized over the available inputs while listing missing inputs transparently.
- Administrators can update `risk_weights` in Settings (`W + D + Rf + H + C` must equal `1.0` within `±0.001`).

## Anomaly Detection Baseline
Anomaly detection runs in both Node.js ingestion (`riskService.ts`) and FastAPI (`risk_engine.py`):
1. **Rule-Based Baseline:** Flags rapid upward surges (`>= +15%` fill increase between consecutive readings -> `+45` abnormality points) and sustained high fill (`>= 60%` fill across 3+ consecutive readings) while average rain moisture remains low (`< 25%`, "slow recession indicator" -> `+40` points). An overall abnormality score `>= 40` sets `anomalyFlag = true`.
2. **Scikit-learn IsolationForest:** When a time-series window contains `>= 8` chronologically ordered readings (`_parse_utc_timestamp` handles UTC and timezone offsets), FastAPI runs `IsolationForest(contamination=0.15, random_state=42)` over `[water_fill_percent, rain_moisture_index]`.

## Scientific Limitation Disclosure
The prototype risk formula uses engineering weights designed for transparent field triage, not a hydrologically validated hydraulic flood model. High water or visual debris never proves underground pipe obstruction without physical inspection.
