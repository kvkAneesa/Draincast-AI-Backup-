import { Device } from '../models/Device';

// Only the four active seeded scenarios simulate heartbeats. Never manufacture sensor readings.
export async function pulseDemoDevices() {
  return Device.updateMany({
    isDemo: true,
    provenance: 'DEMO_SIMULATED',
    status: 'ONLINE',
    lastSeenAt: { $ne: null },
    $or: ['001', '002', '003', '004'].map(suffix => ({
      deviceId: 'DRAIN-ESP32-' + suffix,
      drainCode: 'DRN-DEMO-' + suffix,
    })),
  }, { $currentDate: { lastSeenAt: true } });
}
