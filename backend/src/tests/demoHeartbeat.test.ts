import { expect, it, vi } from 'vitest';
import { Device } from '../models/Device';
import { pulseDemoDevices } from '../services/demoHeartbeat';

vi.mock('../models/Device', () => ({ Device: { updateMany: vi.fn() } }));

it('limits simulated heartbeats to the four configured active demo pairs and leaves readings intact', async () => {
  await pulseDemoDevices();
  expect(Device.updateMany).toHaveBeenCalledWith({
    isDemo: true,
    provenance: 'DEMO_SIMULATED',
    status: 'ONLINE',
    lastSeenAt: { $ne: null },
    $or: [
      { deviceId: 'DRAIN-ESP32-001', drainCode: 'DRN-DEMO-001' },
      { deviceId: 'DRAIN-ESP32-002', drainCode: 'DRN-DEMO-002' },
      { deviceId: 'DRAIN-ESP32-003', drainCode: 'DRN-DEMO-003' },
      { deviceId: 'DRAIN-ESP32-004', drainCode: 'DRN-DEMO-004' },
    ],
  }, { $currentDate: { lastSeenAt: true } });
});
