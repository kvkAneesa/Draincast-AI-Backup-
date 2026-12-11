from datetime import datetime, timezone
from typing import Dict, List, Optional
import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest
from app.schemas.contracts import (
    AnomalyDetectionRequest,
    AnomalyDetectionResponse,
    RiskCalculationRequest,
    RiskCalculationResponse,
    RiskCategory,
)

METHODOLOGY_NOTE = (
    "Prototype explainable weighted score (R = 0.30W + 0.25D + 0.20Rf + 0.15H + 0.10C). "
    "Initial engineering assumptions, not a scientifically validated flood-prediction model."
)


def classify_score(score: float) -> RiskCategory:
    if score <= 24:
        return "LOW"
    if score <= 49:
        return "MEDIUM"
    if score <= 74:
        return "HIGH"
    return "CRITICAL"


def compute_explainable_risk(req: RiskCalculationRequest) -> RiskCalculationResponse:
    weights = req.weights
    weight_sum = weights.W + weights.D + weights.Rf + weights.H + weights.C
    if abs(weight_sum - 1.0) > 0.005:
        raise ValueError("Risk factor weights must sum to 1.0.")

    missing_essential: List[str] = []
    if req.water_level_risk is None:
        missing_essential.append("W (Water-level risk)")
    if req.drainage_abnormality is None:
        missing_essential.append("D (Drainage abnormality)")
    if req.rainfall_risk is None:
        missing_essential.append("Rf (Rainfall risk)")

    missing_optional: List[str] = []
    if req.historical_vulnerability is None:
        missing_optional.append("H (Historical vulnerability)")
    if req.citizen_evidence is None:
        missing_optional.append("C (Citizen evidence)")

    all_missing = missing_essential + missing_optional

    if missing_essential:
        return RiskCalculationResponse(
            score=None,
            category="INSUFFICIENT_DATA",
            contributions={"W": None, "D": None, "Rf": None, "H": None, "C": None},
            missing_inputs=all_missing,
            explanation=(
                f"INSUFFICIENT DATA FOR RISK ASSESSMENT. Essential telemetry inputs unavailable: "
                f"{', '.join(missing_essential)}. Missing inputs are never silently treated as zero."
            ),
            methodology_note=METHODOLOGY_NOTE,
        )

    available = [
        ("W", float(req.water_level_risk), weights.W),
        ("D", float(req.drainage_abnormality), weights.D),
        ("Rf", float(req.rainfall_risk), weights.Rf),
    ]
    if req.historical_vulnerability is not None:
        available.append(("H", float(req.historical_vulnerability), weights.H))
    if req.citizen_evidence is not None:
        available.append(("C", float(req.citizen_evidence), weights.C))

    avail_weight_total = sum(w for _, _, w in available)
    contributions: Dict[str, Optional[float]] = {"W": None, "D": None, "Rf": None, "H": None, "C": None}
    total_score = 0.0

    for key, val, base_w in available:
        eff_w = base_w / avail_weight_total
        pts = round(val * eff_w, 2)
        contributions[key] = pts
        total_score += pts

    final_score = round(max(0.0, min(100.0, total_score)), 2)
    category = classify_score(final_score)

    top_factor = max(available, key=lambda x: contributions[x[0]] or 0.0)
    explanation = (
        f"Prototype risk classified as {category} ({final_score}/100). "
        f"Largest contributor: {top_factor[0]} (+{contributions[top_factor[0]]} pts). "
        "Elevated water level alone does not prove underground blockage."
    )

    return RiskCalculationResponse(
        score=final_score,
        category=category,
        contributions=contributions,
        missing_inputs=all_missing,
        explanation=explanation,
        methodology_note=METHODOLOGY_NOTE,
    )


def _parse_utc_timestamp(ts: str) -> datetime:
    """Parse ISO-8601 timestamps into timezone-aware UTC datetimes for accurate sorting."""
    try:
        normalized = ts.strip().replace("Z", "+00:00")
        dt = datetime.fromisoformat(normalized)
        if dt.tzinfo is None:
            return dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except Exception:
        return datetime.min.replace(tzinfo=timezone.utc)


def run_anomaly_baseline(req: AnomalyDetectionRequest) -> AnomalyDetectionResponse:
    # Ensure true UTC chronological ordering even when mixed timezone offsets are supplied
    ordered_readings = sorted(req.readings, key=lambda r: _parse_utc_timestamp(r.timestamp))
    df = pd.DataFrame([r.model_dump() for r in ordered_readings])
    fills = df["water_fill_percent"].to_numpy(dtype=float)
    rains = df["rain_moisture_index"].to_numpy(dtype=float)

    anomaly_indices: List[int] = []
    reasons: List[str] = []
    score = 0.0

    # 1. Rule-based surge and slow-recession checks
    if len(fills) >= 2:
        diffs = np.diff(fills)
        max_jump = float(np.max(diffs))
        if max_jump >= 15.0:
            score += 45.0
            jump_idx = int(np.argmax(diffs)) + 1
            anomaly_indices.append(jump_idx)
            reasons.append(f"Rapid water-level surge (+{max_jump:.1f}% fill)")

    if len(fills) >= 3:
        tail_high = bool(np.all(fills[-3:] >= 60.0))
        tail_dry = bool(np.mean(rains[-3:]) < 25.0)
        if tail_high and tail_dry:
            score += 40.0
            anomaly_indices.append(len(fills) - 1)
            reasons.append("Sustained high water depth despite low moisture indicator (slow recession)")

    # 2. Scikit-learn IsolationForest baseline when sufficient series length exists
    method = "rule-based-baseline"
    if len(fills) >= 8:
        method = "rule-based + scikit-learn IsolationForest baseline"
        features = np.column_stack([fills, rains])
        iso = IsolationForest(contamination=0.15, random_state=42)
        preds = iso.fit_predict(features)
        iso_indices = [int(i) for i, p in enumerate(preds) if p == -1]
        if iso_indices:
            anomaly_indices.extend(iso_indices)
            score = max(score, 55.0)
            reasons.append(f"IsolationForest flagged {len(iso_indices)} statistical outlier point(s)")

    unique_indices = sorted(set(anomaly_indices))
    clamped_score = round(min(100.0, score), 2)
    detected = clamped_score >= 40.0

    explanation = (
        "; ".join(reasons)
        if reasons
        else "No abnormal drainage recession or surge pattern detected in supplied window."
    )

    return AnomalyDetectionResponse(
        drain_code=req.drain_code,
        method=method,
        abnormality_score=clamped_score,
        anomaly_detected=detected,
        anomaly_indices=unique_indices,
        explanation=explanation,
    )
