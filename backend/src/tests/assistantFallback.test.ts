import { describe, expect, it, vi } from 'vitest';
import axios from 'axios';
import { queryAIAssistant } from '../services/aiClientService';

describe('assistant when Python is unavailable', () => {
  it('keeps setup help, live counts and unrelated questions separate', async () => {
    const down = vi.spyOn(axios, 'post').mockRejectedValue(new Error('offline'));
    try {
      const ask = (question: string) => queryAIAssistant({
        question, role: 'CITIZEN', contextSummary: {
          dataMode: 'demo', onlineDevicesCount: 4, offlineDevicesCount: 2, openAlertsCount: 8,
        },
      });
      expect((await ask('How do I connect the ESP32 via USB?')).answer).toContain('Real Sensor');
      const count = await ask('How many devices are online?');
      expect(count.answer).toContain('4 online');
      expect(count.answer).not.toContain('alert');
      expect((await ask('How many alerts are unresolved?')).answer).toContain('8 unresolved');
      expect((await ask('How do I bake a cake?')).referencedMetrics).toEqual([]);
    } finally {
      down.mockRestore();
    }
  });
});
