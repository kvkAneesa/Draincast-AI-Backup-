# Deployment, Configuration, RAG Assistant Modes & Known Limitations

## AI Assistant Modes & LLM Configuration
The DRAINCAST AI Chatbot combines curated project documentation retrieval (`ai-service/knowledge_base/`) using heading-aware chunking and BM25 lexical search with authenticated read-only database context supplied by Express.
- **No Vector Database Required:** Uses transparent heading-aware chunking + Okapi BM25 lexical retrieval + domain synonym normalization. It does not falsely claim dense neural embeddings or vector DB retrieval.
- **Supported Answer Modes (`answer_mode` / `mode`):**
  1. `EXTERNAL_AI` / `RAG_LLM_SYNTHESIS`: Uses Google Gemini (`google-genai` Interactions API when `EXTERNAL_AI_PROVIDER=gemini` with `GEMINI_MODEL`) or an OpenAI-compatible HTTP endpoint (`EXTERNAL_AI_BASE_URL` + `EXTERNAL_AI_MODEL` when `EXTERNAL_AI_PROVIDER=openai` / `openai-compatible`), grounded strictly in retrieved doc chunks + database context.
  2. `RULE_BASED_DEMO_ADAPTER` / `LOCAL_RAG_EXTRACTION`: Works seamlessly with NO external API key (or automatic fallback when upstream LLM is unavailable/timed out) by synthesizing extractive documentation snippets alongside live database telemetry.
  3. `LIVE_DB_ONLY`: Direct operational status answers grounded in current database telemetry.
  4. `INSUFFICIENT_EVIDENCE`: Honest refusal when neither project documentation nor live database records verify the user's question.
  5. `SECURITY_GUARDRAIL`: Deterministic read-only block against privileged operations, mutation commands, prompt injection, or secret extraction.
  6. `SERVICE_FALLBACK`: Returned by Express (`retrievalPerformed: false`) when the FastAPI AI microservice is unreachable.

## Local Development & Cloud Deployment
- **Local Services:** FastAPI AI Service on port `8000` (`uvicorn main:app --host 0.0.0.0 --port 8000 --env-file .env`), Backend API on `5000` (or `5001` on macOS to avoid AirPlay Receiver on `5000`), Frontend Vite on `5173`. Root `npm run dev` checks occupied ports cleanly. Note: `esp32/firmware` contains Arduino C++ code, not a Node package.
- **Render (`render.yaml`):** Deploys `draincast-ai-backend` (`rootDir: backend`) and `draincast-ai-intelligence` (`rootDir: ai-service`), wiring internal `AI_SERVICE_URL` automatically and normalizing `host:port` values.
- **Netlify (`frontend/netlify.toml`):** Publishes `frontend/dist` with SPA fallback and `X-Frame-Options: DENY`. Requires `VITE_API_BASE_URL` and `VITE_SOCKET_URL` pointing to the Render backend URL.
- **MongoDB Atlas:** Production uses `USE_IN_MEMORY_DB=false` and `MONGODB_URI` (`draincast_ai`), with `ENABLE_DEMO_MODE=false` and strong `JWT_SECRET` (`>= 32` chars).

## Honest Known Limitations
- **Prototype Risk Weights:** `0.30W + 0.25D + 0.20Rf + 0.15H + 0.10C` is a heuristic prioritisation model, not a certified hydraulic forecast.
- **Simulated Computer Vision:** Without `VISION_MODEL_PATH`, image inspection reports `SIMULATED CLASSIFICATION` from OpenCV visual heuristics.
- **Ephemeral Render Disk Storage:** Local `backend/uploads/` files do not survive container restarts on Render Starter without attaching a Persistent Disk or object storage.
- **No External SMS/Email Gateways:** Notifications operate strictly in-app and via authenticated Socket.IO.
