# DRAINCAST AI — Project-Aware RAG Assistant Architecture

## 1. End-to-End Request Lifecycle

```text
React AIAssistantPage (/ai-assistant)
  │  POST /api/ai/assistant  { question, drainCode?, dataMode, history? }
  ▼
Express AI Router (backend/src/routes/aiRoutes.ts)
  ├─ assistantLimiter (30 req/min/IP outside test env)
  ├─ requireAuth (verified JWT + tokenVersion; user_role read from req.user.role ONLY)
  ├─ Zod validation (question 2-1000 chars, up to 8 sanitized history turns)
  ├─ Fast Conversational Bypass (skips MongoDB & WeatherAPI calls on pure greetings/thanks)
  └─ Scoped Read-Only DB Context Builder (for project/operational queries)
       ├─ Extracts drain references from text (e.g. "drain A-101") or dropdown selector
       ├─ Honors dataMode (all | demo | production) across Drain, Device, Alert, SensorReading
       ├─ Fetches latest SensorReading & conditionally fetches drain WeatherAPI GPS guidance
       ├─ Marks missing drains explicitly (requestedDrainCode, focusedDrainFound: false)
       └─ Excludes task queues & device IDs from CITIZEN accounts (staffOperationsRestricted)
  │
  ▼  POST /api/v1/assistant/query (AI_SERVICE_URL, timeout: AI_SERVICE_TIMEOUT_MS)
FastAPI Intelligence Service (ai-service/app/services/assistant_service.py)
  ├─ Deterministic Security Guardrail (blocks DB deletion, demo resets, alert/task mutations,
  │  prompt injection, and credential/env secret exfiltration BEFORE retrieval or LLM execution)
  ├─ Conversational Intent Router (classifies GREETING, CONVERSATIONAL, PROJECT_KNOWLEDGE,
  │  LIVE_OPERATIONAL, MIXED_EVIDENCE, FOLLOWUP, OUT_OF_SCOPE)
  ├─ Follow-Up Context Resolution (expands anaphoric queries from last substantive turn)
  ├─ Heading-Aware Lexical BM25 Retrieval (ai-service/app/services/knowledge_base.py)
  │    ├─ Indexes strictly curated markdown docs in ai-service/knowledge_base/*.md
  │    ├─ Preserves document title + section headings with overlap windowing
  │    ├─ Applies domain synonyms & multi-term core coverage filtering
  │    └─ Logs retrieval scores and rejection reasons safely for diagnostics
  ├─ Grounded Answer Generation
  │    ├─ Greetings/Thanks -> immediate conversational reply (no RAG executed, sources=[])
  │    ├─ Off-topic/Unverified -> OUT_OF_SCOPE / INSUFFICIENT_EVIDENCE
  │    └─ Grounded queries -> RAG_ANSWER / LIVE_DATA_ANSWER / MIXED_EVIDENCE_ANSWER
  └─ Human-Readable Status Badges & Source Citations returned to React UI
```

## 2. Retrieval Strategy & Design Tradeoffs
- **Why Lexical BM25 + Synonym Expansion:** All verified DRAINCAST AI documentation consists of ~8 structured technical markdown guides chunked cleanly inside `ai-service/knowledge_base/` (packaged directly under Render's `rootDir: ai-service`). Heading-aware BM25 with exact-phrase matching and domain synonym expansion executes deterministically in `< 5 ms` with zero external vector database cost, zero embedding model cold-start latency, and complete citation transparency. Dense neural embeddings are not claimed or needed at this corpus size.
- **Knowledge Boundaries:** Only curated Markdown files inside `ai-service/knowledge_base/*.md` are indexed. `.env` files, secrets, `backend/uploads/`, private citizen records, and dependency trees are never indexed.

## 3. Supported External LLM Providers & Graceful Fallbacks
1. **Google Gemini (`EXTERNAL_AI_PROVIDER=gemini`):** Uses official `google-genai` Interactions API (`store=False`, `8.5s` timeout) configured via `EXTERNAL_AI_API_KEY` and `GEMINI_MODEL` (or `EXTERNAL_AI_MODEL`).
2. **OpenAI-Compatible HTTP Endpoints (`EXTERNAL_AI_PROVIDER=openai` or `EXTERNAL_AI_BASE_URL`):** Posts to `{EXTERNAL_AI_BASE_URL}/chat/completions` using `EXTERNAL_AI_API_KEY` and `EXTERNAL_AI_MODEL` (`8.5s` timeout).
3. **Zero-Key / Provider Outage Mode (`LOCAL_RAG_EXTRACTION` / `LIVE_DB_ONLY`):** Runs purely locally from curated BM25 chunks and verified database telemetry whenever no API key is configured or an upstream LLM fails, times out, or returns malformed JSON.
4. **Express Fallback (`SERVICE_FALLBACK`):** When FastAPI itself is offline, Express returns scoped database context with `retrievalPerformed: false` and empty `sources` so it never falsely claims document retrieval succeeded.
