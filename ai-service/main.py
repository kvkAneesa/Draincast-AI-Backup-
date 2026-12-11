import os
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

try:
    from dotenv import load_dotenv

    load_dotenv()
except ImportError:
    pass

from app.api.routes import router as v1_router
from app.services.assistant_service import resolve_llm_configuration
from app.services.knowledge_base import knowledge_base

app = FastAPI(
    title="DRAINCAST AI - Intelligence & Computer Vision Service",
    description="Modular FastAPI service providing OpenCV image preprocessing, simulated/pluggable vision inference, explainable drainage risk assessment, anomaly detection, and project-aware RAG assistant.",
    version="1.0.0",
)

origins_raw = os.getenv("AI_CORS_ORIGINS", "http://localhost:5173,http://localhost:5000")
origins = [o.strip() for o in origins_raw.split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials="*" not in origins,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(v1_router)


@app.get("/health")
def health_check():
    provider_kind, api_key, model_name, _ = resolve_llm_configuration()
    external_active = bool(provider_kind and api_key)
    provider_label = (
        "google-gemini"
        if provider_kind == "gemini"
        else "openai-compatible"
        if provider_kind == "openai-compatible"
        else "rule-based"
    )
    return {
        "status": "HEALTHY",
        "service": "draincast-ai-intelligence",
        "team": "AQUA KAVACHA AI",
        "vision_mode": "CONFIGURED_MODEL" if os.getenv("VISION_MODEL_PATH") else "SIMULATED_CLASSIFICATION",
        "assistant_mode": "EXTERNAL_AI" if external_active else "RULE_BASED_DEMO_ADAPTER",
        "assistant_provider": provider_label,
        "assistant_model": model_name if external_active else None,
        "knowledge_base_ready": len(knowledge_base.chunks) > 0,
        "knowledge_base_chunks": len(knowledge_base.chunks),
    }
