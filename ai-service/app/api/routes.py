import os
from fastapi import APIRouter, HTTPException
from app.schemas.contracts import (
    AnomalyDetectionRequest,
    AnomalyDetectionResponse,
    AssistantQueryRequest,
    AssistantQueryResponse,
    RiskCalculationRequest,
    RiskCalculationResponse,
    VisionInspectRequest,
    VisionInspectResponse,
)
from app.models.vision_adapter import vision_inspector
from app.services.risk_engine import compute_explainable_risk, run_anomaly_baseline
from app.services.assistant_service import answer_contextual_query

router = APIRouter(prefix="/api/v1", tags=["DRAINCAST AI Intelligence"])


@router.post("/vision/inspect", response_model=VisionInspectResponse)
def inspect_drain_image(payload: VisionInspectRequest) -> VisionInspectResponse:
    try:
        return vision_inspector.inspect(payload.filename, payload.image_base64)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        if os.getenv("AI_ENV", "development").lower() == "production":
            raise HTTPException(status_code=500, detail="Image inspection processing error") from exc
        raise HTTPException(status_code=500, detail=f"Image inspection error: {exc}") from exc


@router.post("/risk/calculate", response_model=RiskCalculationResponse)
def calculate_risk(payload: RiskCalculationRequest) -> RiskCalculationResponse:
    try:
        return compute_explainable_risk(payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/analytics/anomaly", response_model=AnomalyDetectionResponse)
def detect_anomaly(payload: AnomalyDetectionRequest) -> AnomalyDetectionResponse:
    return run_anomaly_baseline(payload)


@router.post("/assistant/query", response_model=AssistantQueryResponse)
def query_assistant(payload: AssistantQueryRequest) -> AssistantQueryResponse:
    return answer_contextual_query(payload)
