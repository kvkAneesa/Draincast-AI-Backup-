import axios from 'axios';
import fs from 'fs';
import { env } from '../config/env';
import { ImageLabel } from '../types/common';

export interface VisionInspectionResponse {
  predictedLabel: ImageLabel;
  confidence: number | null;
  isSimulatedInference: boolean;
  inferenceModeLabel: string;
  explanation: string;
  caveat: string;
  preprocessingMetrics?: {
    width: number;
    height: number;
    meanBrightness: number;
    edgeDensity: number;
    waterSurfaceIndex: number;
    debrisTextureIndex: number;
  };
}

export interface AssistantConversationTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface AssistantSourceReference {
  title: string;
  section: string;
  sourcePath: string;
  snippet: string;
  relevanceScore: number;
}

export type AssistantAnswerMode =
  | 'GREETING'
  | 'CONVERSATIONAL'
  | 'RAG_ANSWER'
  | 'LIVE_DATA_ANSWER'
  | 'MIXED_EVIDENCE_ANSWER'
  | 'INSUFFICIENT_EVIDENCE'
  | 'OUT_OF_SCOPE'
  | 'FALLBACK'
  | 'SECURITY_GUARDRAIL';

export type AssistantIntent =
  | 'greeting'
  | 'conversational'
  | 'project_knowledge'
  | 'live_operational'
  | 'mixed_operational_knowledge'
  | 'followup'
  | 'out_of_scope'
  | 'security_violation';

export type RetrievalMethod = 'none' | 'bm25_lexical';

export interface AssistantQueryInput {
  question: string;
  role: string;
  contextSummary: Record<string, unknown>;
  history?: AssistantConversationTurn[];
}

export interface AssistantQueryResponse {
  answer: string;
  provider: string;
  mode: 'EXTERNAL_AI' | 'RULE_BASED_DEMO_ADAPTER';
  answerMode: AssistantAnswerMode;
  intent: AssistantIntent;
  retrievalMethod: RetrievalMethod;
  retrievalPerformed: boolean;
  knowledgeScope: string;
  sources: AssistantSourceReference[];
  referencedMetrics: string[];
  disclaimer: string;
}

export async function inspectDrainImageViaAI(
  filePath: string,
  originalFilename: string,
  mimeType: string
): Promise<VisionInspectionResponse> {
  try {
    const fileBuffer = fs.readFileSync(filePath);
    const base64Image = fileBuffer.toString('base64');

    const response = await axios.post(
      `${env.aiServiceUrl}/api/v1/vision/inspect`,
      {
        filename: originalFilename,
        mime_type: mimeType,
        image_base64: base64Image,
      },
      { timeout: env.aiServiceTimeoutMs }
    );

    const d = response.data;
    return {
      predictedLabel: d.predicted_label as ImageLabel,
      confidence: typeof d.confidence === 'number' ? d.confidence : null,
      isSimulatedInference: Boolean(d.is_simulated_inference),
      inferenceModeLabel: d.inference_mode_label || 'SIMULATED CLASSIFICATION',
      explanation: d.explanation,
      caveat:
        d.caveat ||
        'Visual evidence of surface debris or standing water does not prove underground blockage. Field verification is required.',
      preprocessingMetrics: d.preprocessing_metrics
        ? {
            width: d.preprocessing_metrics.width,
            height: d.preprocessing_metrics.height,
            meanBrightness: d.preprocessing_metrics.mean_brightness,
            edgeDensity: d.preprocessing_metrics.edge_density,
            waterSurfaceIndex: d.preprocessing_metrics.water_surface_index,
            debrisTextureIndex: d.preprocessing_metrics.debris_texture_index,
          }
        : undefined,
    };
  } catch {
    // Transparent fallback adapter when Python AI service is offline
    const lower = originalFilename.toLowerCase();
    let predictedLabel: ImageLabel = 'Uncertain / Insufficient Evidence';
    let explanation =
      'AI microservice unreachable; local heuristic fallback adapter evaluated filename and basic file metadata only. Upload requires manual verification.';

    if (lower.includes('overflow') || lower.includes('flood')) {
      predictedLabel = 'Visible Overflow Indicator';
      explanation =
        'SIMULATED FALLBACK ADAPTER: Filename metadata suggests overflow context; no trained deep-learning inference was performed.';
    } else if (lower.includes('debris') || lower.includes('garbage') || lower.includes('trash')) {
      predictedLabel = 'Visible Garbage or Debris';
      explanation =
        'SIMULATED FALLBACK ADAPTER: Heuristic adapter flagged potential surface debris. Manual review is required.';
    } else if (lower.includes('water') || lower.includes('puddle')) {
      predictedLabel = 'Visible Standing Water';
      explanation =
        'SIMULATED FALLBACK ADAPTER: Heuristic adapter flagged potential standing water. Manual review is required.';
    } else if (lower.includes('normal') || lower.includes('clear')) {
      predictedLabel = 'Normal Drain Appearance';
      explanation =
        'SIMULATED FALLBACK ADAPTER: No obvious anomaly cue in fallback metadata check. Confirm via visual review.';
    }

    return {
      predictedLabel,
      confidence: null,
      isSimulatedInference: true,
      inferenceModeLabel: 'SIMULATED CLASSIFICATION (AI SERVICE FALLBACK)',
      explanation,
      caveat:
        'An image of visible debris or standing water must not be treated as proof of underground blockage. Field inspection is required.',
    };
  }
}

export async function queryAIAssistant(input: AssistantQueryInput): Promise<AssistantQueryResponse> {
  try {
    const response = await axios.post(
      `${env.aiServiceUrl}/api/v1/assistant/query`,
      {
        question: input.question,
        user_role: input.role,
        context: input.contextSummary,
        history: (input.history || []).slice(-8),
      },
      { timeout: env.aiServiceTimeoutMs }
    );
    const d = response.data;
    if (
      !d ||
      typeof d.answer !== 'string' ||
      !d.answer.trim() ||
      (d.mode !== 'EXTERNAL_AI' && d.mode !== 'RULE_BASED_DEMO_ADAPTER')
    ) {
      throw new Error('Malformed AI assistant service payload');
    }

    const sources: AssistantSourceReference[] = Array.isArray(d.sources)
      ? d.sources
          .filter((s: any) => s && typeof s.title === 'string' && typeof s.source_path === 'string')
          .map((s: any) => ({
            title: String(s.title),
            section: String(s.section || 'Overview'),
            sourcePath: String(s.source_path),
            snippet: String(s.snippet || ''),
            relevanceScore: typeof s.relevance_score === 'number' ? s.relevance_score : 0,
          }))
      : [];

    return {
      answer: d.answer,
      provider: String(d.provider || 'draincast-ai-service'),
      mode: d.mode,
      answerMode: d.answer_mode || (d.mode === 'EXTERNAL_AI' ? 'RAG_ANSWER' : 'FALLBACK'),
      intent: d.intent || 'project_knowledge',
      retrievalMethod: d.retrieval_method === 'bm25_lexical' ? 'bm25_lexical' : 'none',
      retrievalPerformed: Boolean(d.retrieval_performed),
      knowledgeScope: String(d.knowledge_scope || 'PUBLIC_DOCS'),
      sources,
      referencedMetrics: Array.isArray(d.referenced_metrics) ? d.referenced_metrics.map(String) : [],
      disclaimer:
        String(d.disclaimer || '') ||
        'Contextual guidance generated from verified documentation and read-only database context. Does not execute privileged actions.',
    };
  } catch {
    const q = input.question.toLowerCase().trim();
    const summary = input.contextSummary;
    const dataMode = String(summary.dataMode || 'all');

    if (
      /^(?:hello+|hi+|hey+|greetings|good\s+(?:morning|afternoon|evening|day)|how\s+are\s+you|what'?s\s+up)(?:\s+(?:there|draincast|assistant|bot))?[!?. \t]*$/i.test(
        q
      )
    ) {
      return {
        answer:
          "Hello! Welcome to DRAINCAST AI. I'm your project-aware assistant. I can help explain drainage monitoring, risk assessment, IoT sensors, alerts, analytics, and platform workflows. What would you like to know?",
        provider: 'local-intent-router',
        mode: 'RULE_BASED_DEMO_ADAPTER',
        answerMode: 'GREETING',
        intent: 'greeting',
        retrievalMethod: 'none',
        retrievalPerformed: false,
        knowledgeScope: 'CONVERSATIONAL',
        sources: [],
        referencedMetrics: [],
        disclaimer: 'Conversational greeting response. No retrieval executed.',
      };
    }

    if (
      /^(?:thanks?(?:\s+you)?|thank\s+you(?:\s+(?:so\s+much|very\s+much))?|thx|ty|great|awesome|ok(?:ay)?|got\s+it|alright|bye|goodbye)(?:[\s,!.\-]+(?:thanks?|thank\s+you|got\s+it|ok(?:ay)?))*[!?. \t]*$/i.test(
        q
      )
    ) {
      return {
        answer:
          "You're welcome! Let me know if you'd like to inspect any drainage asset, review risk methodology, or check live alerts.",
        provider: 'local-intent-router',
        mode: 'RULE_BASED_DEMO_ADAPTER',
        answerMode: 'CONVERSATIONAL',
        intent: 'conversational',
        retrievalMethod: 'none',
        retrievalPerformed: false,
        knowledgeScope: 'CONVERSATIONAL',
        sources: [],
        referencedMetrics: [],
        disclaimer: 'Conversational acknowledgment. Read-only mode active.',
      };
    }

    const totalDrains = Number(summary.totalDrains ?? 0);
    const highRiskCount = Number(summary.highRiskCount ?? 0);
    const criticalCount = Number(summary.criticalRiskCount ?? 0);
    const insufficientCount = Number(summary.insufficientDataCount ?? 0);
    const openAlerts = Number(summary.openAlertsCount ?? 0);
    const offlineDevices = Number(summary.offlineDevicesCount ?? 0);
    const requestedDrain = summary.requestedDrainCode ? String(summary.requestedDrainCode) : null;
    const focusedFound = Boolean(summary.focusedDrainFound);
    const focused = (summary.focusedDrain && typeof summary.focusedDrain === 'object'
      ? summary.focusedDrain
      : null) as Record<string, unknown> | null;
    const latestReading = (summary.latestReading && typeof summary.latestReading === 'object'
      ? summary.latestReading
      : null) as Record<string, unknown> | null;

    if (
      /\b(jwt_secret|weather_api_key|external_ai_api_key|mongodb_uri|delete|drop|reset\s+database|change\s+password|grant\s+admin|acknowledge\s+alert|resolve\s+alert)\b/.test(
        q
      )
    ) {
      return {
        answer:
          'Security Policy Notice: The AI Assistant operates strictly in read-only advisory mode and cannot reveal secrets or execute privileged actions, alert resolutions, or database mutations.',
        provider: 'local-service-fallback',
        mode: 'RULE_BASED_DEMO_ADAPTER',
        answerMode: 'SECURITY_GUARDRAIL',
        intent: 'security_violation',
        retrievalMethod: 'none',
        retrievalPerformed: false,
        knowledgeScope: 'GUARDRAIL_BLOCKED',
        sources: [],
        referencedMetrics: ['securityPolicy'],
        disclaimer:
          'Read-only guardrail enforced on backend fallback. FastAPI retrieval service is currently unreachable.',
      };
    }

    const referencedMetrics: string[] = [];
    let answer = '';
    let fallbackMode: AssistantAnswerMode = 'FALLBACK';

    const operational = /\b(how many|which|current|currently|latest|today|status|count|online|offline|unresolved|active|summary)\b/.test(q);
    if (/\b(usb|real sensor)\b/.test(q)) {
      answer = 'Open Drain Intelligence → Real Sensor → Connect ESP32 via USB. Use a data cable, close Serial Monitor and select the wired port. Preview shows distance and moisture. Start saving requires a registered field device.';
    } else if (/\b(report a|submit a report|report waterlogging)\b/.test(q)) {
      answer = 'Open Citizen Reporting, describe the issue and add its location. Submit the report and keep the Report ID to track its status.';
    } else if (/\b(risk formula|risk scoring|risk weights)\b/.test(q)) {
      answer = 'DrainCast ranks inspection priority using water level, abnormal changes, wetness, historical vulnerability and citizen reports. Open Predictive Analytics to see the calculation.';
    } else if (/^(what is|tell me about|explain|how does) draincast( ai)?( work)?[?.!]*$/.test(q)) {
      answer = 'DrainCast AI helps municipal teams prioritise drain inspections using water levels, moisture readings and citizen reports. Open Command Centre for an overview or Drain Intelligence for one sensor.';
    } else if (requestedDrain && !focusedFound) {
      answer = `Drain ${requestedDrain} was not found in the ${dataMode} view.`;
      referencedMetrics.push('requestedDrainCode');
    } else if (operational && /\b(alerts?|devices?|sensors?|drains?|esp32|online|offline)\b/.test(q) && !/\b(reading|depth)\b/.test(q)) {
      const facts: string[] = [];
      if (/\bdrains?\b/.test(q) && !requestedDrain) {
        facts.push(`${totalDrains} monitored drains (${criticalCount} critical, ${highRiskCount} high risk, ${insufficientCount} with insufficient data).`);
        referencedMetrics.push('totalDrains');
      }
      if (/\balerts?\b/.test(q)) {
        facts.push(`${openAlerts} unresolved alert(s).`);
        referencedMetrics.push('openAlertsCount');
      }
      if (/\b(devices?|sensors?|esp32|online|offline)\b/.test(q)) {
        facts.push(`ESP32 devices — ${summary.onlineDevicesCount ?? 'unknown'} online, ${offlineDevices} offline.`);
        referencedMetrics.push('onlineDevicesCount', 'offlineDevicesCount');
      }
      answer = facts.join(' ');
    }
    if (!answer && focused && /\b(risk|reading|depth|status)\b/.test(q)) {
      answer = `${focused.drainId} is rated ${focused.riskCategory} with a recorded depth of ${focused.waterDepthCm ?? 'unknown'} cm.`;
      referencedMetrics.push('focusedDrain');
      if (latestReading) answer += ` Last reading at ${latestReading.recordedAt}.`;
    }
    if (referencedMetrics.length) fallbackMode = 'LIVE_DATA_ANSWER';
    if (!answer) answer = 'I can’t verify that while the DrainCast knowledge service is unavailable. Please try again shortly.';

    return {
      answer,
      provider: 'local-service-fallback',
      mode: 'RULE_BASED_DEMO_ADAPTER',
      answerMode: fallbackMode,
      intent: fallbackMode === 'LIVE_DATA_ANSWER' ? 'live_operational' : 'project_knowledge',
      retrievalMethod: 'none',
      retrievalPerformed: false,
      knowledgeScope: fallbackMode === 'LIVE_DATA_ANSWER' ? 'OPERATIONAL_DB' : 'FALLBACK_NO_RETRIEVAL',
      sources: [],
      referencedMetrics,
      disclaimer:
        fallbackMode === 'LIVE_DATA_ANSWER'
          ? 'Answered from scoped Express database records while AI service is unavailable (no document retrieval run).'
          : 'FastAPI RAG service unavailable; answered with Express operational fallback without document retrieval.',
    };
  }
}
