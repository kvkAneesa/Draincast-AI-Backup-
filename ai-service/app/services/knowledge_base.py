import logging
import math
import re
from collections import Counter
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List, Optional, Sequence, Tuple

logger = logging.getLogger("draincast.rag.kb")

SERVICE_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_KB_DIR = SERVICE_ROOT / "knowledge_base"

STOPWORDS = {
    "a",
    "about",
    "an",
    "and",
    "are",
    "as",
    "at",
    "be",
    "by",
    "can",
    "could",
    "describe",
    "do",
    "does",
    "explain",
    "for",
    "from",
    "get",
    "give",
    "help",
    "how",
    "i",
    "in",
    "into",
    "is",
    "it",
    "its",
    "many",
    "me",
    "more",
    "much",
    "my",
    "of",
    "on",
    "or",
    "our",
    "please",
    "purpose",
    "represent",
    "show",
    "should",
    "some",
    "stand",
    "tell",
    "that",
    "the",
    "their",
    "them",
    "these",
    "this",
    "those",
    "to",
    "understand",
    "us",
    "was",
    "what",
    "when",
    "where",
    "which",
    "who",
    "why",
    "will",
    "with",
    "work",
    "works",
    "you",
    "your",
}

# Broad brand/corpus terms get reduced weight when mixed with unrelated words so off-topic
# queries like "Does DRAINCAST control nuclear submarines?" do not match on the brand alone.
LOW_DISCRIMINATIVE_TERMS = {
    "draincast",
    "ai",
    "system",
    "platform",
    "application",
    "project",
    "support",
    "use",
    "used",
    "using",
}

SYNONYM_MAP: Dict[str, List[str]] = {
    "architecture": ["subsystem", "react", "express", "fastapi", "mongodb", "esp32", "socketio"],
    "overview": ["purpose", "modules", "routes", "workflow"],
    "ultrasound": ["ultrasonic", "jsn-sr04t", "distance", "depth", "blind", "zone", "mount"],
    "ultrasonic": ["jsn-sr04t", "mountheightcm", "echo", "trig", "blind", "depth"],
    "sr04t": ["jsn-sr04t", "ultrasonic"],
    "calibration": ["calibrate", "calibrated", "mountheightcm", "raindrybaseline", "rainwetbaseline", "derivedwaterdepthcm", "blind"],
    "calibrate": ["calibration", "mountheightcm", "raindrybaseline", "rainwetbaseline"],
    "calibrated": ["calibration", "mountheightcm", "derivedwaterdepthcm"],
    "moisture": ["rain", "adc", "rf", "rainfall", "weather"],
    "rain": ["adc", "rainfall", "moisture", "rf", "weatherapi"],
    "precip": ["rainfall", "weatherapi", "derivedrainfallriskrf"],
    "weather": ["weatherapi", "rainfall", "rf", "forecast", "ttl", "cache"],
    "formula": ["weights", "0.30w", "0.25d", "0.20rf", "0.15h", "0.10c", "risk"],
    "score": ["risk", "weights", "insufficient_data"],
    "scoring": ["risk", "formula", "weights"],
    "bands": ["low", "medium", "high", "critical", "thresholds"],
    "categories": ["low", "medium", "high", "critical", "insufficient_data"],
    "risk": ["formula", "weights", "low", "medium", "high", "critical", "insufficient_data"],
    "anomaly": ["abnormality", "isolationforest", "recession", "surge", "outlier"],
    "abnormality": ["anomaly", "surge", "isolationforest", "recession"],
    "cv": ["vision", "opencv", "image", "simulated", "keras"],
    "vision": ["image", "inspection", "opencv", "simulated", "keras", "vision_model_path"],
    "image": ["inspection", "opencv", "simulated", "upload", "multer", "magic"],
    "twin": ["digital", "leaflet", "gis", "2dsphere", "map"],
    "digital": ["twin", "leaflet", "gis", "2dsphere", "map"],
    "gis": ["digital", "twin", "leaflet", "coordinates", "2dsphere"],
    "map": ["digital", "twin", "leaflet", "gis", "2dsphere"],
    "deduplication": ["conditionkey", "occurrencecount", "alert", "unique"],
    "alert": ["alerts", "conditionkey", "acknowledge", "assign", "resolve", "deduplication"],
    "alerts": ["conditionkey", "acknowledge", "assign", "resolve", "deduplication"],
    "officer": ["workspace", "task", "workflow", "assigned", "field_verified"],
    "inspection": ["task", "officer", "workspace", "field_verified", "evidence", "image"],
    "citizen": ["reporting", "gps", "privacy", "reporterref", "reportid"],
    "reporting": ["citizen", "gps", "consent", "reportid", "privacy"],
    "privacy": ["pii", "reporterref", "reportercontactprivate", "gps", "consent"],
    "roles": ["rbac", "super_admin", "municipal_admin", "field_officer", "technical_operator", "citizen"],
    "rbac": ["roles", "super_admin", "municipal_admin", "field_officer", "technical_operator", "citizen"],
    "auth": ["jwt", "tokenversion", "rbac", "bcrypt", "login", "logout"],
    "jwt": ["tokenversion", "revocation", "authentication", "middleware"],
    "socket": ["socketio", "websocket", "realtime", "heartbeat", "rooms"],
    "collections": ["mongodb", "mongoose", "schema", "database", "12"],
    "database": ["mongodb", "atlas", "mongoose", "collections", "draincast_ai"],
    "deploy": ["render", "netlify", "render.yaml", "netlify.toml", "production"],
    "deployment": ["render", "netlify", "render.yaml", "netlify.toml", "atlas"],
    "hosting": ["render", "netlify", "deployment", "ephemeral"],
    "limitations": ["prototype", "simulated", "ephemeral", "sms", "hydraulic"],
    "chatbot": ["assistant", "rag", "gemini", "openai", "bm25", "knowledge_base"],
    "rag": ["retrieval", "bm25", "knowledge", "chunks", "sources"],
    "firmware": ["esp32", "draincast_node.ino", "arduino", "gpio", "median"],
    "esp32": ["firmware", "jsn-sr04t", "gpio", "calibration", "adc1", "heartbeat"],
    "offline": ["offlinethresholdsec", "heartbeat", "lastseenat", "maintenance"],
}

FOLLOWUP_TRIGGERS = re.compile(
    r"^\s*(why|how does that work|what about (that|this|it|those)|tell me more|explain (it|that|this|further|more)|go deeper|give (me )?an example|what is its purpose|and why|elaborate|clarify|can you expand)[?.!]*\s*$",
    re.IGNORECASE,
)

CONTAINS_ANAPHORA = re.compile(
    r"\b(it|its|that|this|those|them|these|further|more)\b",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class RetrievalPolicy:
    max_chunk_chars: int = 1100
    overlap_chars: int = 140
    top_k: int = 4
    min_bm25_score: float = 1.75
    min_coverage_multi_term: float = 0.34


@dataclass(frozen=True)
class KnowledgeChunk:
    chunk_id: str
    title: str
    section: str
    source_path: str
    text: str
    tokens: Tuple[str, ...]
    title_tokens: Tuple[str, ...]
    section_tokens: Tuple[str, ...]
    tf: Dict[str, int]
    length: int


@dataclass(frozen=True)
class RetrievedChunk:
    chunk: KnowledgeChunk
    score: float
    matched_terms: List[str]
    best_snippet: str


@dataclass(frozen=True)
class RetrievalResult:
    chunks: List[RetrievedChunk]
    status: str  # "OK" | "EMPTY_INDEX" | "BELOW_THRESHOLD" | "EMPTY_QUERY"
    rejection_reason: Optional[str] = None
    expanded_query: str = ""


def tokenize(text: str, include_stopwords: bool = False) -> List[str]:
    """Tokenize markdown text while preserving technical identifiers like JSN-SR04T, 0.30W, and snake_case."""
    cleaned = text.lower()
    raw_tokens = re.findall(r"[a-z0-9][a-z0-9._-]{0,60}[a-z0-9]|[a-z0-9]", cleaned)
    tokens: List[str] = []
    for tok in raw_tokens:
        tok = tok.strip("._-")
        if not tok:
            continue
        if not include_stopwords and tok in STOPWORDS and len(tok) > 1:
            continue
        tokens.append(tok)
        if any(sep in tok for sep in ("-", "_", ".")):
            for part in re.split(r"[-_.]+", tok):
                part = part.strip()
                if len(part) >= 2 and (include_stopwords or part not in STOPWORDS):
                    tokens.append(part)
    return tokens


def expand_query_tokens(base_tokens: Sequence[str]) -> Tuple[List[str], List[str], List[str]]:
    """
    Returns (all_weighted_tokens, discriminative_tokens, all_original_non_stop_tokens).
    If a query only asks broad overview words (e.g. 'What is DRAINCAST AI?'), treats those as valid anchor terms.
    """
    seen = set()
    expanded: List[str] = []
    discriminative: List[str] = []
    original_non_stop: List[str] = []

    for tok in base_tokens:
        if tok not in seen:
            expanded.append(tok)
            seen.add(tok)
        if tok not in STOPWORDS and (len(tok) >= 2 or tok in {"w", "d", "h", "c"}):
            original_non_stop.append(tok)
            if tok not in LOW_DISCRIMINATIVE_TERMS:
                discriminative.append(tok)

    # Pure platform overview question fallback (e.g. "What is DRAINCAST AI?")
    if not discriminative and any(t in {"draincast", "platform", "project", "system", "application"} for t in original_non_stop):
        discriminative = list(original_non_stop)
        for anchor in ["platform", "overview", "modules", "workflow", "draincast"]:
            if anchor not in seen:
                expanded.append(anchor)
                seen.add(anchor)

    for tok in list(base_tokens):
        for syn in SYNONYM_MAP.get(tok, []):
            for sub in tokenize(syn):
                if sub not in seen:
                    expanded.append(sub)
                    seen.add(sub)

    return expanded, discriminative, original_non_stop


class CuratedKnowledgeBase:
    """
    Heading-aware Markdown chunker & Okapi BM25 lexical retriever over curated
    DRAINCAST AI documentation stored inside ai-service/knowledge_base/.
    """

    def __init__(self, kb_dir: Optional[Path] = None, policy: Optional[RetrievalPolicy] = None) -> None:
        self.kb_dir = kb_dir or DEFAULT_KB_DIR
        self.policy = policy or RetrievalPolicy()
        self.chunks: List[KnowledgeChunk] = []
        self.doc_freq: Counter[str] = Counter()
        self.avg_doc_len: float = 1.0
        self.load_errors: List[str] = []
        self.reload()

    def reload(self) -> None:
        self.chunks = []
        self.doc_freq = Counter()
        self.load_errors = []

        if not self.kb_dir.exists() or not self.kb_dir.is_dir():
            logger.warning("Knowledge base directory not available: %s", self.kb_dir)
            return

        md_files = sorted(
            p for p in self.kb_dir.glob("*.md")
            if p.is_file() and not p.name.startswith(".") and "secret" not in p.name.lower()
        )

        for file_path in md_files:
            try:
                raw = file_path.read_text(encoding="utf-8").strip()
            except Exception as exc:
                self.load_errors.append(f"{file_path.name}: {exc}")
                continue
            if not raw:
                continue
            rel_source = f"ai-service/knowledge_base/{file_path.name}"
            file_chunks = self._chunk_markdown(raw, rel_source, file_path.stem)
            self.chunks.extend(file_chunks)

        if not self.chunks:
            self.avg_doc_len = 1.0
            return

        total_len = 0
        for chunk in self.chunks:
            total_len += chunk.length
            for term in set(chunk.tokens):
                self.doc_freq[term] += 1
        self.avg_doc_len = max(1.0, total_len / len(self.chunks))
        logger.debug("Indexed %d curated RAG chunks from %s", len(self.chunks), self.kb_dir)

    def _chunk_markdown(self, content: str, source_path: str, fallback_title: str) -> List[KnowledgeChunk]:
        lines = content.splitlines()
        doc_title = fallback_title
        sections: List[Tuple[str, List[str]]] = []
        current_heading = "Overview"
        current_lines: List[str] = []

        for line in lines:
            stripped = line.strip()
            if stripped.startswith("# ") and not stripped.startswith("## "):
                doc_title = stripped[2:].strip()
                continue
            if stripped.startswith("## ") or stripped.startswith("### "):
                if current_lines:
                    sections.append((current_heading, current_lines))
                    current_lines = []
                current_heading = stripped.lstrip("#").strip()
                continue
            current_lines.append(line)

        if current_lines:
            sections.append((current_heading, current_lines))

        chunks: List[KnowledgeChunk] = []
        for sec_idx, (section_name, sec_lines) in enumerate(sections):
            section_text = "\n".join(sec_lines).strip()
            if not section_text:
                continue

            windows = self._split_with_overlap(section_text)
            title_toks = tuple(tokenize(doc_title))
            section_toks = tuple(tokenize(section_name))
            for win_idx, window_text in enumerate(windows):
                combined_for_index = f"{section_name}\n{window_text}"
                tokens = tokenize(combined_for_index)
                if not tokens:
                    continue
                tf = dict(Counter(tokens))
                chunk_id = f"{Path(source_path).stem}#{sec_idx}-{win_idx}"
                chunks.append(
                    KnowledgeChunk(
                        chunk_id=chunk_id,
                        title=doc_title,
                        section=section_name,
                        source_path=source_path,
                        text=window_text,
                        tokens=tuple(tokens),
                        title_tokens=title_toks,
                        section_tokens=section_toks,
                        tf=tf,
                        length=len(tokens),
                    )
                )
        return chunks

    def _split_with_overlap(self, text: str) -> List[str]:
        max_chars = self.policy.max_chunk_chars
        overlap = self.policy.overlap_chars
        if len(text) <= max_chars:
            return [text]

        units: List[str] = []
        for para in [p.strip() for p in re.split(r"\n{2,}", text) if p.strip()]:
            if len(para) <= max_chars:
                units.append(para)
                continue
            for ln in [l.strip() for l in para.splitlines() if l.strip()]:
                if len(ln) <= max_chars:
                    units.append(ln)
                else:
                    for sent in re.split(r"(?<=[.!?])\s+", ln):
                        sent = sent.strip()
                        if sent:
                            units.append(sent[:max_chars])

        windows: List[str] = []
        current = ""

        for unit in units:
            sep = "\n\n" if "\n" not in unit else "\n"
            candidate = f"{current}{sep}{unit}".strip() if current else unit
            if len(candidate) <= max_chars:
                current = candidate
                continue

            if current:
                windows.append(current)
                tail = current[-overlap:].strip()
                space_pos = tail.find(" ")
                if space_pos > 0:
                    tail = tail[space_pos + 1 :]
                overlapped = f"{tail}{sep}{unit}".strip() if tail else unit
                current = overlapped if len(overlapped) <= max_chars else unit
            else:
                current = unit[:max_chars]

        if current:
            windows.append(current)

        return windows

    @staticmethod
    def is_followup_question(question: str) -> bool:
        q = question.strip()
        if FOLLOWUP_TRIGGERS.match(q):
            return True
        words = q.split()
        if len(words) <= 6 and CONTAINS_ANAPHORA.search(q):
            return True
        # Questions about single model factors like "What does D represent?"
        if re.search(r"\b(w|d|rf|h|c)\b", q.lower()) and len(words) <= 7:
            return True
        return False

    @staticmethod
    def resolve_followup_query(
        question: str,
        history: Sequence[Tuple[str, str]],
        focused_drain_id: Optional[str] = None,
    ) -> Tuple[str, bool]:
        """
        Resolve short/anaphoric follow-up references using the most recent relevant
        domain turn in sanitized history (ignoring pure greetings/thanks turns).
        Returns (resolved_query, used_history).
        """
        trimmed = question.strip()
        is_followup = CuratedKnowledgeBase.is_followup_question(trimmed)
        if not history or not is_followup:
            return (f"{trimmed} {focused_drain_id}".strip() if focused_drain_id else trimmed), False

        # Scan backward for the most recent substantive domain user/assistant exchange
        relevant_context_tokens: List[str] = []
        greeting_skip = re.compile(r"^(hi|hello|hey|thanks|thank you|ok|okay|got it|good morning)[!.\s]*$", re.IGNORECASE)

        for role, text in reversed(history[-6:]):
            clean = text.strip()
            if not clean or greeting_skip.match(clean):
                continue
            cand_tokens = [
                tok for tok in tokenize(clean)
                if tok not in STOPWORDS and tok not in LOW_DISCRIMINATIVE_TERMS
            ]
            if cand_tokens:
                # Prioritize user question tokens, supplement briefly with assistant topic tokens
                limit = 8 if role == "user" else 5
                for t in cand_tokens[:limit]:
                    if t not in relevant_context_tokens:
                        relevant_context_tokens.append(t)
                if role == "user" or len(relevant_context_tokens) >= 7:
                    break

        if not relevant_context_tokens:
            return (f"{trimmed} {focused_drain_id}".strip() if focused_drain_id else trimmed), False

        parts = [trimmed, " ".join(relevant_context_tokens[:8])]
        if focused_drain_id:
            parts.append(focused_drain_id)
        return " ".join(parts), True

    def retrieve_with_diagnostics(
        self,
        query: str,
        top_k: Optional[int] = None,
        min_score: Optional[float] = None,
    ) -> RetrievalResult:
        if not self.chunks:
            return RetrievalResult([], status="EMPTY_INDEX", rejection_reason="Knowledge base index is empty", expanded_query=query)

        if not query.strip():
            return RetrievalResult([], status="EMPTY_QUERY", rejection_reason="Empty query", expanded_query=query)

        raw_query_tokens = tokenize(query)
        if not raw_query_tokens:
            return RetrievalResult([], status="EMPTY_QUERY", rejection_reason="No indexable tokens", expanded_query=query)

        expanded_tokens, disc_tokens, orig_non_stop = expand_query_tokens(raw_query_tokens)
        if not disc_tokens:
            return RetrievalResult([], status="BELOW_THRESHOLD", rejection_reason="Only generic/stopword terms", expanded_query=query)

        n_docs = len(self.chunks)
        k1 = 1.5
        b = 0.50
        threshold = min_score if min_score is not None else self.policy.min_bm25_score
        k_limit = top_k if top_k is not None else self.policy.top_k

        scored: List[RetrievedChunk] = []
        disc_set = set(disc_tokens)

        for chunk in self.chunks:
            bm25 = 0.0
            matched_disc: List[str] = []
            matched_orig: List[str] = []
            eff_len = max(chunk.length, 55)
            title_set = set(chunk.title_tokens)
            section_set = set(chunk.section_tokens)

            for term in expanded_tokens:
                tf = chunk.tf.get(term, 0)
                if tf == 0:
                    continue
                df = self.doc_freq.get(term, 0)
                idf = math.log(1.0 + (n_docs - df + 0.5) / (df + 0.5))
                if term in LOW_DISCRIMINATIVE_TERMS:
                    idf *= 0.35
                denom = tf + k1 * (1.0 - b + b * (eff_len / self.avg_doc_len))
                is_raw = term in raw_query_tokens
                weight = 1.0 if is_raw else 0.35
                eff_idf = idf if is_raw else min(idf, 1.8)
                bm25 += weight * eff_idf * ((tf * (k1 + 1.0)) / denom)
                if term in disc_set or is_raw:
                    matched_disc.append(term)
                if is_raw and term not in STOPWORDS:
                    matched_orig.append(term)

            if not matched_disc and not (set(expanded_tokens) & title_set):
                continue

            # Add bounded contribution if document title matches when body alone missed a term
            for term in disc_set:
                if chunk.tf.get(term, 0) == 0 and term in title_set:
                    matched_disc.append(term)
                    if term in raw_query_tokens:
                        matched_orig.append(term)

            if not matched_disc:
                continue

            section_hits = sum(1 for t in expanded_tokens if t in section_set and t not in STOPWORDS)
            title_hits = sum(1 for t in expanded_tokens if t in title_set and t not in STOPWORDS)
            heading_hits = section_hits + title_hits
            heading_bonus = (section_hits * 1.15) + (title_hits * 0.45)

            phrase_bonus = 0.0
            lower_text = chunk.text.lower()
            lower_sec = chunk.section.lower()
            lower_title = chunk.title.lower()
            for idx in range(len(raw_query_tokens) - 1):
                phrase = f"{raw_query_tokens[idx]} {raw_query_tokens[idx + 1]}"
                if phrase in lower_text or phrase in lower_sec or phrase in lower_title:
                    phrase_bonus += 1.35

            # Bonus when a variable factor in question (W/D/Rf/H/C) is directly defined cleanly in chunk text
            def_bonus = 0.0
            for tok in raw_query_tokens:
                if tok in {"w", "d", "rf", "h", "c"} and re.search(rf"\*\*{tok}\s*\(", lower_text):
                    def_bonus += 5.5

            total_score = bm25 + heading_bonus + phrase_bonus + def_bonus
            unique_disc = set(matched_disc)
            # Exclude low-discriminative corpus/brand terms when checking coverage of multi-topic queries
            matched_disc_orig = {t for t in matched_orig if t in disc_set}
            orig_coverage = len(matched_disc_orig) / max(1, len(set(disc_tokens)))

            # Multi-term relevance coverage policy:
            # Prevents e.g. "Does DRAINCAST control nuclear submarines?" matching "Access Control" via 1 word + brand name.
            if len(set(disc_tokens)) >= 3 and len(matched_disc_orig) <= 1 and orig_coverage < self.policy.min_coverage_multi_term:
                if total_score < threshold + 3.0:
                    continue
            elif len(set(disc_tokens)) >= 2 and len(unique_disc) < 2 and heading_hits == 0 and total_score < threshold + 1.2:
                continue

            if total_score >= threshold:
                snippet = self._extract_best_snippet(chunk.text, expanded_tokens)
                scored.append(
                    RetrievedChunk(
                        chunk=chunk,
                        score=round(total_score, 3),
                        matched_terms=sorted(unique_disc)[:8],
                        best_snippet=snippet,
                    )
                )

        if not scored:
            logger.debug("RAG retrieval returned 0 chunks (below threshold=%.2f)", threshold)
            return RetrievalResult(
                [],
                status="BELOW_THRESHOLD",
                rejection_reason=f"No chunks met relevance threshold >= {threshold:.2f} with required topic coverage",
                expanded_query=" ".join(expanded_tokens),
            )

        scored.sort(key=lambda item: item.score, reverse=True)
        top_score = scored[0].score
        rel_floor = max(threshold, top_score * 0.42)

        selected: List[RetrievedChunk] = []
        section_counts: Counter[Tuple[str, str]] = Counter()
        for item in scored:
            if item.score < rel_floor:
                continue
            sec_key = (item.chunk.source_path, item.chunk.section)
            if section_counts[sec_key] >= 2:
                continue
            section_counts[sec_key] += 1
            selected.append(item)
            if len(selected) >= k_limit:
                break

        logger.debug(
            "RAG retrieved %d chunk(s), top score=%.3f (%s)",
            len(selected),
            selected[0].score,
            selected[0].chunk.source_path,
        )
        return RetrievalResult(
            selected,
            status="OK",
            expanded_query=" ".join(expanded_tokens),
        )

    def retrieve(self, query: str, top_k: Optional[int] = None, min_score: Optional[float] = None) -> List[RetrievedChunk]:
        return self.retrieve_with_diagnostics(query, top_k=top_k, min_score=min_score).chunks

    @staticmethod
    def _extract_best_snippet(text: str, query_tokens: Sequence[str], max_chars: int = 240) -> str:
        lines = [ln.strip(" -*\t") for ln in text.splitlines() if ln.strip()]
        qset = set(query_tokens)
        best_line = lines[0] if lines else text[:max_chars]
        best_hits = -1

        for ln in lines:
            ltoks = set(tokenize(ln))
            hits = sum(1 for t in qset if t in ltoks and t not in LOW_DISCRIMINATIVE_TERMS)
            if hits > best_hits:
                best_hits = hits
                best_line = ln

        if len(best_line) <= max_chars:
            return best_line
        return best_line[: max_chars - 3].rstrip() + "..."


knowledge_base = CuratedKnowledgeBase()
