from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field

ImageLabel = Literal[
    "Normal Drain Appearance",
    "Visible Garbage or Debris",
    "Visible Standing Water",
    "Visible Overflow Indicator",
    "Other",
    "Uncertain / Insufficient Evidence",
]

RiskCategory = Literal["LOW", "MEDIUM", "HIGH", "CRITICAL", "INSUFFICIENT_DATA"]

AssistantAnswerMode = Literal[
    "GREETING",
    "CONVERSATIONAL",
    "RAG_ANSWER",
    "LIVE_DATA_ANSWER",
    "MIXED_EVIDENCE_ANSWER",
    "INSUFFICIENT_EVIDENCE",
    "OUT_OF_SCOPE",
    "FALLBACK",
    "SECURITY_GUARDRAIL",
]

AssistantIntent = Literal[
    "greeting",
    "conversational",
    "project_knowledge",
    "live_operational",
    "mixed_operational_knowledge",
    "followup",
    "out_of_scope",
    "security_violation",
]

RetrievalMethod = Literal["none", "bm25_lexical"]


class VisionInspectRequest(BaseModel):
    filename: str = Field(..., min_length=1, max_length=255)
    mime_type: str = Field(..., pattern=r"^image/(jpeg|png|webp)$")
    image_base64: str = Field(..., min_length=16)


class PreprocessingMetrics(BaseModel):
    width: int
    height: int
    mean_brightness: float
    edge_density: float
    water_surface_index: float
    debris_texture_index: float


class VisionInspectResponse(BaseModel):
    predicted_label: ImageLabel
    confidence: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    is_simulated_inference: bool = True
    inference_mode_label: str
    explanation: str
    caveat: str
    preprocessing_metrics: Optional[PreprocessingMetrics] = None
    model_version: str


class RiskWeightsSchema(BaseModel):
    W: float = Field(default=0.30, ge=0.0, le=1.0)
    D: float = Field(default=0.25, ge=0.0, le=1.0)
    Rf: float = Field(default=0.20, ge=0.0, le=1.0)
    H: float = Field(default=0.15, ge=0.0, le=1.0)
    C: float = Field(default=0.10, ge=0.0, le=1.0)


class RiskCalculationRequest(BaseModel):
    water_level_risk: Optional[float] = Field(default=None, ge=0.0, le=100.0)
    drainage_abnormality: Optional[float] = Field(default=None, ge=0.0, le=100.0)
    rainfall_risk: Optional[float] = Field(default=None, ge=0.0, le=100.0)
    historical_vulnerability: Optional[float] = Field(default=None, ge=0.0, le=100.0)
    citizen_evidence: Optional[float] = Field(default=None, ge=0.0, le=100.0)
    weights: RiskWeightsSchema = Field(default_factory=RiskWeightsSchema)


class RiskCalculationResponse(BaseModel):
    score: Optional[float]
    category: RiskCategory
    contributions: Dict[str, Optional[float]]
    missing_inputs: List[str]
    explanation: str
    methodology_note: str


class TelemetryPoint(BaseModel):
    timestamp: str
    water_fill_percent: float = Field(..., ge=0.0, le=100.0)
    rain_moisture_index: float = Field(..., ge=0.0, le=100.0)


class AnomalyDetectionRequest(BaseModel):
    drain_code: str
    readings: List[TelemetryPoint] = Field(..., min_length=1)


class AnomalyDetectionResponse(BaseModel):
    drain_code: str
    method: str
    abnormality_score: float
    anomaly_detected: bool
    anomaly_indices: List[int]
    explanation: str


class ConversationTurn(BaseModel):
    role: Literal["user", "assistant"]
    text: str = Field(..., min_length=1, max_length=1000)


class AssistantSourceReference(BaseModel):
    title: str
    section: str
    source_path: str
    snippet: str
    relevance_score: float = Field(..., ge=0.0)


class AssistantQueryRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=1000)
    user_role: str = Field(default="CITIZEN", max_length=40)
    context: Dict[str, Any] = Field(default_factory=dict)
    history: List[ConversationTurn] = Field(default_factory=list, max_length=8)


class AssistantQueryResponse(BaseModel):
    answer: str
    provider: str
    mode: Literal["EXTERNAL_AI", "RULE_BASED_DEMO_ADAPTER"]
    answer_mode: AssistantAnswerMode
    intent: AssistantIntent
    retrieval_method: RetrievalMethod
    retrieval_performed: bool
    knowledge_scope: str
    sources: List[AssistantSourceReference] = Field(default_factory=list)
    referenced_metrics: List[str] = Field(default_factory=list)
    disclaimer: str
