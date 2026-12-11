import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AuthProvider } from '../contexts/AuthContext';
import { DataModeProvider, useDataMode } from '../contexts/DataModeContext';
import { LoginPage } from '../pages/LoginPage';
import { AnalyticsPage } from '../pages/AnalyticsPage';
import { SettingsPage } from '../pages/SettingsPage';
import { LiveWeatherWidget } from '../components/common/LiveWeatherWidget';
import { DrainIntelligencePage } from '../pages/DrainIntelligencePage';
import { AIAssistantPage } from '../pages/AIAssistantPage';
import { AppRoutes } from '../routes/AppRoutes';
import { api } from '../services/api';

vi.mock('../services/api', async () => {
  const actual = await vi.importActual<typeof import('../services/api')>('../services/api');
  return {
    ...actual,
    api: {
      get: vi.fn(),
      post: vi.fn(),
      patch: vi.fn(),
      interceptors: {
        request: { use: vi.fn() },
        response: { use: vi.fn() },
      },
    },
  };
});

vi.mock('../services/socket', () => ({
  getSocket: () => ({
    connected: false,
    on: vi.fn(),
    off: vi.fn(),
    emit: vi.fn(),
  }),
  refreshSocketAuth: vi.fn(),
  disconnectSocket: vi.fn(),
}));

const mockedApi = api as unknown as {
  get: ReturnType<typeof vi.fn>;
  post: ReturnType<typeof vi.fn>;
  patch: ReturnType<typeof vi.fn>;
};

describe('DRAINCAST AI Frontend Verification Suite', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('1. LoginPage validates email/password and switches cleanly to Citizen Registration', async () => {
    mockedApi.get.mockResolvedValueOnce({
      data: {
        data: {
          demoModeEnabled: true,
          accounts: [{ name: 'Rajesh Nair', email: 'admin@draincast.demo', role: 'MUNICIPAL_ADMIN' }],
        },
      },
    });

    render(
      <MemoryRouter>
        <AuthProvider>
          <LoginPage />
        </AuthProvider>
      </MemoryRouter>
    );

    const demoBtn = await screen.findByText('admin@draincast.demo');
    fireEvent.click(demoBtn);

    const emailInput = screen.getByLabelText('Email Address') as HTMLInputElement;
    expect(emailInput.value).toBe('admin@draincast.demo');

    // Short password fails client-side validation without calling API
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: '123' } });
    const submitSignInBtn = screen
      .getAllByRole('button', { name: /^Sign In$/i })
      .find((b) => b.getAttribute('type') === 'submit')!;
    fireEvent.click(submitSignInBtn);
    expect(await screen.findByText(/at least 6 characters/i)).toBeInTheDocument();
    expect(mockedApi.post).not.toHaveBeenCalled();

    // Switch to Register tab and check password policy validation
    fireEvent.click(screen.getByRole('button', { name: /Register \(Citizen\)/i }));
    fireEvent.change(screen.getByLabelText('Full Name'), { target: { value: 'Test Citizen' } });
    fireEvent.change(screen.getByLabelText('Email Address'), { target: { value: 'new@example.com' } });
    fireEvent.change(screen.getByLabelText(/Password \(8\+ chars/i), { target: { value: 'weakpass' } });
    fireEvent.click(screen.getByRole('button', { name: /Create Citizen Account/i }));

    expect(await screen.findByText(/uppercase letter/i)).toBeInTheDocument();
    expect(mockedApi.post).not.toHaveBeenCalled();
  });

  it('2. AppRoutes exposes public Citizen Reporting with header navigation when signed out', async () => {
    window.history.pushState({}, '', '/citizen-reporting');
    mockedApi.get.mockResolvedValue({ data: { data: [] } });

    render(
      <AuthProvider>
        <DataModeProvider>
          <AppRoutes />
        </DataModeProvider>
      </AuthProvider>
    );

    expect(await screen.findByText('Citizen Reporting & Status Tracking')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Sign In \/ Staff Portal/i })).toHaveAttribute('href', '/login');
  });

  it('3. ProtectedRoute blocks CITIZEN role from Officer Workspace and redirects to Dashboard', async () => {
    localStorage.setItem('draincast_token', 'fake-jwt');
    localStorage.setItem(
      'draincast_user',
      JSON.stringify({ id: 'u1', name: 'Citizen User', email: 'c@demo.local', role: 'CITIZEN' })
    );
    window.history.pushState({}, '', '/officer-workspace');

    mockedApi.get.mockImplementation((url: string) => {
      if (url === '/auth/me') {
        return Promise.resolve({
          data: { data: { id: 'u1', name: 'Citizen User', email: 'c@demo.local', role: 'CITIZEN' } },
        });
      }
      if (url === '/dashboard/summary') {
        return Promise.resolve({
          data: {
            data: {
              kpis: {
                totalDrains: 0,
                connectedDevices: 0,
                onlineDevices: 0,
                criticalRiskLocations: 0,
                highRiskLocations: 0,
                openInspectionTasks: 0,
                pendingCitizenReports: 0,
              },
              charts: {
                telemetryTrends: [],
                riskDistribution: [{ name: 'LOW', value: 0, color: '#16A36A' }],
                alertHistory: [],
                taskStatusDistribution: [],
                deviceConnectivity: [{ status: 'ONLINE', count: 0, color: '#16A36A' }],
              },
              recentAlerts: [],
              locationEvents: [],
              availableZones: [],
            },
          },
        });
      }
      return Promise.resolve({ data: { data: [] } });
    });

    render(
      <AuthProvider>
        <DataModeProvider>
          <AppRoutes />
        </DataModeProvider>
      </AuthProvider>
    );

    expect(await screen.findByText('Operational Command Centre')).toBeInTheDocument();
    expect(screen.queryByText('Municipal Officer Workspace')).not.toBeInTheDocument();
  });

  it('4. AnalyticsPage Explainable Risk Evaluator triggers INSUFFICIENT_DATA on missing input', async () => {
    mockedApi.get.mockImplementation((url: string) => {
      if (url === '/weather/current') {
        return Promise.resolve({ data: { data: { derivedRainfallRiskRf: 62.5 } } });
      }
      return Promise.resolve({
        data: {
          data: {
            locationComparison: [],
            rainfallVsWater: [],
            abnormalEvents: [],
          },
        },
      });
    });
    mockedApi.post.mockResolvedValueOnce({
      data: {
        data: {
          score: null,
          category: 'INSUFFICIENT_DATA',
          contributions: { W: null, D: null, Rf: null, H: null, C: null },
          explanation: 'INSUFFICIENT DATA FOR RISK ASSESSMENT. Essential telemetry inputs unavailable.',
          provenance: 'AI_ANALYSIS',
        },
      },
    });

    render(
      <MemoryRouter>
        <DataModeProvider>
          <AnalyticsPage />
        </DataModeProvider>
      </MemoryRouter>
    );

    const simBtn = await screen.findByRole('button', { name: /Simulate Missing Sensor Input/i });
    fireEvent.click(simBtn);
    fireEvent.click(screen.getByRole('button', { name: /Compute Risk/i }));

    await waitFor(() => {
      expect(mockedApi.post).toHaveBeenCalledWith(
        '/analytics/calculate-risk',
        expect.objectContaining({ waterLevelRisk: null })
      );
    });
    expect(await screen.findByText(/INSUFFICIENT DATA FOR RISK ASSESSMENT/i)).toBeInTheDocument();

    const weatherBtn = await screen.findByRole('button', { name: /Use Live Weather Rf \(62\.5\)/i });
    fireEvent.click(weatherBtn);
    expect((screen.getByLabelText(/Rf: Rainfall/i) as HTMLInputElement).value).toBe('62.5');
  });

  it('5. SettingsPage validates risk weights sum and requires modal confirmation for demo reset', async () => {
    localStorage.setItem('draincast_token', 'fake-admin-jwt');
    localStorage.setItem(
      'draincast_user',
      JSON.stringify({ id: 'a1', name: 'Admin', email: 'admin@draincast.demo', role: 'MUNICIPAL_ADMIN' })
    );

    mockedApi.get.mockImplementation((url: string) => {
      if (url === '/auth/me') {
        return Promise.resolve({
          data: { data: { id: 'a1', name: 'Admin', email: 'admin@draincast.demo', role: 'MUNICIPAL_ADMIN' } },
        });
      }
      if (url === '/settings') {
        return Promise.resolve({
          data: {
            data: {
              settings: [{ key: 'risk_weights', value: { W: 0.3, D: 0.25, Rf: 0.2, H: 0.15, C: 0.1 } }],
              systemInfo: {
                platformName: 'DRAINCAST AI',
                teamName: 'AQUA KAVACHA AI',
                version: '1.0.0',
                databaseMode: 'ATLAS_OR_URI',
                demoModeEnabled: true,
              },
            },
          },
        });
      }
      return Promise.resolve({ data: { data: [] } });
    });

    render(
      <MemoryRouter>
        <AuthProvider>
          <DataModeProvider>
            <SettingsPage />
          </DataModeProvider>
        </AuthProvider>
      </MemoryRouter>
    );

    const wInput = await screen.findByLabelText('Weight W');
    fireEvent.change(wInput, { target: { value: '0.8' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Risk Weights/i }));
    expect(await screen.findByText(/Risk weights must sum to 1\.00/i)).toBeInTheDocument();
    expect(mockedApi.patch).not.toHaveBeenCalled();

    // Clicking Reset Demo Data opens confirmation dialog without immediate POST
    fireEvent.click(screen.getByRole('button', { name: /Reset Demo Data/i }));
    expect(screen.getByText('Reset Demonstration Dataset?')).toBeInTheDocument();
    expect(mockedApi.post).not.toHaveBeenCalled();
  });

  it('6. LiveWeatherWidget displays live precipitation context and reloads for selected drain', async () => {
    mockedApi.get.mockResolvedValue({
      data: {
        data: {
          configured: true,
          status: 'LIVE',
          provider: 'WeatherAPI.com',
          location: {
            name: 'Bangalore',
            region: 'Karnataka',
            localtime: '2026-12-12 01:30',
          },
          current: {
            tempC: 17.5,
            conditionText: 'Moderate rain',
            conditionIconUrl: 'https://cdn.weatherapi.com/weather/64x64/night/302.png',
            humidity: 88,
            precipMm: 4.2,
            cloudPercent: 80,
            windKph: 11.2,
            gustKph: 19.4,
            chanceOfRain: 75,
          },
          todayForecast: {
            totalPrecipMm: 18.0,
            dailyChanceOfRain: 80,
          },
          nextHours: [
            {
              time: '2026-12-12 02:00',
              tempC: 17.0,
              precipMm: 3.1,
              chanceOfRain: 70,
              conditionText: 'Light rain',
            },
          ],
          alerts: [],
          derivedRainfallRiskRf: 43.7,
        },
      },
    });

    render(<LiveWeatherWidget locations={[{ drainId: 'DRN-DEMO-001', name: 'Corridor A' }]} />);

    expect(await screen.findByText(/17\.5/)).toBeInTheDocument();
    expect(screen.getByText(/4\.2 mm/i)).toBeInTheDocument();
    expect(screen.getByText(/43\.7/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Weather location selector'), {
      target: { value: 'DRN-DEMO-001' },
    });

    await waitFor(() => {
      expect(mockedApi.get).toHaveBeenCalledWith('/weather/current', {
        params: { drainId: 'DRN-DEMO-001' },
      });
    });
  });

  it('7. DrainIntelligencePage handles empty dataset cleanly without infinite spinner', async () => {
    localStorage.setItem('draincast_token', 'fake-jwt');
    localStorage.setItem(
      'draincast_user',
      JSON.stringify({ id: 'u1', name: 'Operator', email: 'op@demo.local', role: 'TECHNICAL_OPERATOR' })
    );
    mockedApi.get.mockResolvedValue({ data: { data: [] } });

    render(
      <MemoryRouter>
        <AuthProvider>
          <DataModeProvider>
            <DrainIntelligencePage />
          </DataModeProvider>
        </AuthProvider>
      </MemoryRouter>
    );

    expect(await screen.findByText(/No drainage telemetry nodes available/i)).toBeInTheDocument();
  });

  it('8. AIAssistantPage renders human-readable greeting/RAG/live badges, sources, empty validation, follow-ups, retry & clear chat', async () => {
    mockedApi.get.mockResolvedValue({
      data: {
        data: [
          { drainId: 'DRN-DEMO-001', latestRiskCategory: 'HIGH' },
        ],
      },
    });
    mockedApi.post
      .mockResolvedValueOnce({
        data: {
          data: {
            answer: "Hello! Welcome to DRAINCAST AI. I'm your project-aware assistant.",
            provider: 'draincast-intent-router',
            mode: 'RULE_BASED_DEMO_ADAPTER',
            answerMode: 'GREETING',
            intent: 'greeting',
            retrievalMethod: 'none',
            retrievalPerformed: false,
            sources: [],
            referencedMetrics: [],
            disclaimer: 'Conversational greeting response.',
          },
        },
      })
      .mockResolvedValueOnce({
        data: {
          data: {
            answer: 'D is Drainage Abnormality Score and C is Citizen-Report Evidence.',
            provider: 'draincast-rag-knowledge-engine',
            mode: 'RULE_BASED_DEMO_ADAPTER',
            answerMode: 'RAG_ANSWER',
            intent: 'project_knowledge',
            retrievalMethod: 'bm25_lexical',
            retrievalPerformed: true,
            knowledgeScope: 'PUBLIC_DOCS',
            sources: [
              {
                title: 'Explainable Risk Scoring',
                section: 'Prototype Explainable Risk Formula',
                sourcePath: 'ai-service/knowledge_base/02-risk-model-and-anomaly-detection.md',
                snippet: 'D (0.25) = Drainage Abnormality Score; C (0.10) = Citizen-Report Evidence Score.',
                relevanceScore: 8.2,
              },
            ],
            referencedMetrics: [],
            disclaimer: 'Grounded in lexical BM25 extraction.',
          },
        },
      })
      .mockRejectedValueOnce(new Error('Network timeout'))
      .mockResolvedValueOnce({
        data: {
          data: {
            answer: 'Recovered follow-up reply focusing on DRN-DEMO-001.',
            provider: 'google-gemini:gemini-3.5-flash-lite',
            mode: 'EXTERNAL_AI',
            answerMode: 'MIXED_EVIDENCE_ANSWER',
            intent: 'followup',
            retrievalMethod: 'bm25_lexical',
            retrievalPerformed: true,
            sources: [],
            referencedMetrics: ['focusedDrain'],
            disclaimer: 'RAG synthesis via Gemini.',
          },
        },
      });

    render(
      <MemoryRouter>
        <DataModeProvider>
          <AIAssistantPage />
        </DataModeProvider>
      </MemoryRouter>
    );

    const drainSelect = await screen.findByLabelText('Focus assistant on specific drain');
    await screen.findByRole('option', { name: /DRN-DEMO-001/i });
    fireEvent.change(drainSelect, { target: { value: 'DRN-DEMO-001' } });
    // Focusing a drain should NOT re-fetch /drains redundantly
    expect(mockedApi.get).toHaveBeenCalledTimes(1);

    const input = screen.getByLabelText('Ask DRAINCAST AI assistant');
    const askBtn = screen.getByRole('button', { name: /^Ask$/i });

    // Empty submission shows validation feedback without API call
    fireEvent.click(askBtn);
    expect(await screen.findByText(/Please enter a message or question before sending/i)).toBeInTheDocument();
    expect(mockedApi.post).not.toHaveBeenCalled();

    // 1. Greeting renders human-readable "Greeting" badge with zero Sources Referenced and zero "UNVERIFIED / NO EVIDENCE"
    fireEvent.change(input, { target: { value: 'hello' } });
    fireEvent.click(askBtn);
    expect(await screen.findByText(/Hello! Welcome to DRAINCAST AI/i)).toBeInTheDocument();
    expect(screen.getByText(/^Greeting$/i)).toBeInTheDocument();
    expect(screen.queryByText(/UNVERIFIED/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Sources Referenced/i)).not.toBeInTheDocument();

    // 2. Project knowledge renders "Project Knowledge" badge + Sources Referenced
    fireEvent.change(input, { target: { value: 'Explain risk weights' } });
    fireEvent.click(askBtn);
    expect(
      await screen.findByText(/D is Drainage Abnormality Score and C is Citizen-Report Evidence\./i)
    ).toBeInTheDocument();
    expect(screen.getByText(/^Project Knowledge$/i)).toBeInTheDocument();
    expect(screen.getByText(/Sources Referenced/i)).toBeInTheDocument();
    expect(screen.getByText(/Explainable Risk Scoring — Prototype Explainable Risk Formula/i)).toBeInTheDocument();

    // 3. Failed follow-up shows retry button -> retry excludes greeting turn from priorHistory
    fireEvent.change(input, { target: { value: 'Tell me more' } });
    fireEvent.click(askBtn);

    const retryBtn = await screen.findByRole('button', { name: /Retry last question/i });
    fireEvent.click(retryBtn);

    expect(await screen.findByText(/Recovered follow-up reply focusing on DRN-DEMO-001\./i)).toBeInTheDocument();
    expect(screen.getByText(/^Documentation \+ Live Data$/i)).toBeInTheDocument();
    expect(mockedApi.post).toHaveBeenNthCalledWith(
      3,
      '/ai/assistant',
      expect.objectContaining({
        question: 'Tell me more',
        drainCode: 'DRN-DEMO-001',
        history: expect.arrayContaining([
          expect.objectContaining({ role: 'user', text: 'Explain risk weights' }),
        ]),
      })
    );
    // Greeting should have been excluded from follow-up history and retry must not duplicate the retried question
    const sentHistory = mockedApi.post.mock.calls[3][1].history as Array<{ text: string }>;
    expect(sentHistory.some((h) => h.text === 'hello')).toBe(false);
    expect(sentHistory.some((h) => h.text === 'Tell me more')).toBe(false);

    // Clear conversation resets messages cleanly
    fireEvent.click(screen.getByRole('button', { name: /Clear conversation/i }));
    expect(screen.queryByText(/Recovered follow-up reply/i)).not.toBeInTheDocument();
  });

  it('9. AIAssistantPage isolates stale conversation context when DataMode switches and tolerates missing optional fields', async () => {
    const ModeSwitcherHarness = () => {
      const { setDataMode } = useDataMode();
      return (
        <div>
          <button type="button" onClick={() => setDataMode('production')}>
            Switch Production
          </button>
          <AIAssistantPage />
        </div>
      );
    };

    mockedApi.get.mockResolvedValue({ data: { data: [] } });
    // Deliberately omit optional fields (answerMode, sources, referencedMetrics) to verify defensive rendering
    mockedApi.post.mockResolvedValueOnce({
      data: {
        data: {
          answer: 'Demo snapshot shows 5 demo drains.',
          mode: 'RULE_BASED_DEMO_ADAPTER',
          disclaimer: 'Rule-based fallback.',
        },
      },
    });

    render(
      <MemoryRouter>
        <DataModeProvider>
          <ModeSwitcherHarness />
        </DataModeProvider>
      </MemoryRouter>
    );

    const input = screen.getByLabelText('Ask DRAINCAST AI assistant');
    fireEvent.change(input, { target: { value: 'How many drains are monitored?' } });
    fireEvent.click(screen.getByRole('button', { name: /^Ask$/i }));

    expect(await screen.findByText(/Demo snapshot shows 5 demo drains\./i)).toBeInTheDocument();

    // Switching dataMode clears stale messages from the prior scope and re-queries drains
    fireEvent.click(screen.getByRole('button', { name: 'Switch Production' }));
    expect(screen.queryByText(/Demo snapshot shows 5 demo drains\./i)).not.toBeInTheDocument();
    expect(await screen.findByText(/Scoped to data mode "production"/i)).toBeInTheDocument();
  });
});
