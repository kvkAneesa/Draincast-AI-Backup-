import { pulseDemoDevices } from '../services/demoHeartbeat';
import { Device } from '../models/Device';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import request from 'supertest';
import axios from 'axios';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { createApp } from '../app';
import { initSocketServer, emitRealtimeEvent } from '../sockets/socketServer';
import { connectDatabase, disconnectDatabase } from '../config/database';
import { seedDemoData } from '../services/demoSeedService';
import { env } from '../config/env';
import { Alert } from '../models/Alert';
import { User } from '../models/User';
import {
  clearWeatherCache,
  deriveWeatherRainfallRisk,
  normalizeWeatherIconUrl,
} from '../services/weatherService';

const app = createApp();
let superAdminToken = '';
let adminToken = '';
let citizenToken = '';
let officerToken = '';
let registeredDeviceKey = '';
let registeredDeviceId = 'DRAIN-ESP32-TEST-99';
let registeredDeviceMongoId = '';
const uploadedFilesToClean: string[] = [];

// Minimal valid 1x1 PNG buffer for upload testing
const ONE_PIXEL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

const testDemoPassword = 'DemoTestOnly-984!';
beforeAll(async () => {
  vi.stubEnv('DEMO_ADMIN_PASSWORD', testDemoPassword);
  await connectDatabase();
  await seedDemoData(true);
});

afterAll(async () => {
  vi.unstubAllEnvs();
  for (const relUrl of uploadedFilesToClean) {
    const filePath = path.join(env.uploadDir, path.basename(relUrl));
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  }
  await disconnectDatabase();
});

describe('DRAINCAST AI Backend Integration Suite', () => {
  it('1. Health endpoint returns healthy status', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.service).toBe('draincast-ai-backend');
  });

  it('2. Authentication: rejects invalid credentials and authenticates valid roles', async () => {
    const bad = await request(app)
      .post('/api/auth/login')
      .send({ email: 'admin@draincast.demo', password: 'WrongPassword123' });
    expect(bad.status).toBe(401);

    const superLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'superadmin@draincast.demo', password: testDemoPassword });
    expect(superLogin.status).toBe(200);
    superAdminToken = superLogin.body.data.token;

    const adminLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'admin@draincast.demo', password: testDemoPassword });
    expect(adminLogin.status).toBe(200);
    expect(adminLogin.body.data.token).toBeTruthy();
    adminToken = adminLogin.body.data.token;

    const officerLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'officer@draincast.demo', password: testDemoPassword });
    expect(officerLogin.status).toBe(200);
    officerToken = officerLogin.body.data.token;

    const citizenLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'citizen@draincast.demo', password: testDemoPassword });
    expect(citizenLogin.status).toBe(200);
    citizenToken = citizenLogin.body.data.token;
  });

  it('restores only active demo heartbeats after the offline timeout', async () => {
    const old = new Date(Date.now() - 600_000);
    await Device.updateMany({ isDemo: true, status: 'ONLINE' }, { lastSeenAt: old });
    const list = () => request(app).get('/api/drains?dataMode=demo')
      .set('Authorization', 'Bearer ' + adminToken).expect(200);
    const before = await list();
    expect(before.body.data.filter((d: any) => d.connectivity === 'ONLINE')).toHaveLength(0);
    expect((await pulseDemoDevices()).matchedCount).toBe(4);
    const after = await list();
    expect(after.body.data.filter((d: any) => d.connectivity === 'OFFLINE')
      .map((d: any) => d.drainId).sort()).toEqual(['DRN-DEMO-005', 'DRN-DEMO-006']);
    const summary = await request(app).get('/api/dashboard/summary?dataMode=demo')
      .set('Authorization', 'Bearer ' + adminToken).expect(200);
    expect(summary.body.data.kpis.onlineDevices).toBe(4);
  });

  it('3. RBAC permissions: blocks Citizen from Officer Workspace and Audit Logs', async () => {
    const taskAttempt = await request(app)
      .get('/api/tasks')
      .set('Authorization', `Bearer ${citizenToken}`);
    expect(taskAttempt.status).toBe(403);

    const auditAttempt = await request(app)
      .get('/api/audit')
      .set('Authorization', `Bearer ${citizenToken}`);
    expect(auditAttempt.status).toBe(403);

    const adminAudit = await request(app)
      .get('/api/audit')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminAudit.status).toBe(200);
    expect(adminAudit.body.data.securityPosture.rbacEnforced).toBe(true);
  });

  it('4. ESP32 Device Registration, Device Auth, Sensor Ingestion & Alert Deduplication', async () => {
    // Reject invalid drain thresholds
    const badThresholdDrain = await request(app)
      .post('/api/drains')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        drainId: 'DRN-BAD-THRESH',
        name: 'Bad Thresholds Drain',
        zone: 'Test Zone',
        ward: 'Ward 1',
        address: 'Bad Site',
        latitude: 12.97,
        longitude: 77.6,
        depthCm: 150,
        warningLevelCm: 130,
        criticalLevelCm: 110,
      });
    expect(badThresholdDrain.status).toBe(400);

    // Register a production test drain and device
    const drainRes = await request(app)
      .post('/api/drains')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        drainId: 'DRN-TEST-99',
        name: 'Test Integration Culvert',
        zone: 'Test Zone',
        ward: 'Ward 1',
        address: 'Integration Test Site',
        latitude: 12.97,
        longitude: 77.6,
        coordinateProvenance: 'CONFIGURED_FIELD_COORDINATES',
        depthCm: 150,
        warningLevelCm: 95,
        criticalLevelCm: 120,
        historicalVulnerabilityScore: 60,
      });
    expect(drainRes.status).toBe(201);

    const devRes = await request(app)
      .post('/api/devices')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        deviceId: registeredDeviceId,
        name: 'Test ESP32 Node 99',
        hardwareType: 'ESP32_DEVKIT_V1',
        drainCode: 'DRN-TEST-99',
      });
    expect(devRes.status).toBe(201);
    registeredDeviceKey = devRes.body.data.oneTimeApiKey;
    registeredDeviceMongoId = devRes.body.data.id;
    expect(registeredDeviceKey).toBeTruthy();

    // Update calibration safely (reject identical baselines, persist valid update)
    const badCalRes = await request(app)
      .patch(`/api/devices/${registeredDeviceMongoId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ calibration: { rainDryBaseline: 2000, rainWetBaseline: 2000 } });
    expect(badCalRes.status).toBe(400);

    const calRes = await request(app)
      .patch(`/api/devices/${registeredDeviceMongoId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ calibration: { sensorMountHeightCm: 150, rainDryBaseline: 4095, rainWetBaseline: 850 } });
    expect(calRes.status).toBe(200);
    expect(calRes.body.data.calibration.rainWetBaseline).toBe(850);

    // Unauthenticated reading must be rejected
    const unauthReading = await request(app).post('/api/iot/readings').send({
      deviceId: registeredDeviceId,
      waterLevelDistanceCm: 20,
      rainSensorRaw: 1000,
    });
    expect(unauthReading.status).toBe(401);

    // Wrong API key must be rejected
    const badKeyReading = await request(app)
      .post('/api/iot/readings')
      .set('x-device-api-key', 'invalid-key')
      .send({
        deviceId: registeredDeviceId,
        waterLevelDistanceCm: 20,
        rainSensorRaw: 1000,
      });
    expect(badKeyReading.status).toBe(401);

    // Valid reading 1: triggers CRITICAL water level alert (150 - 20 = 130cm >= 120cm)
    const r1 = await request(app)
      .post('/api/iot/readings')
      .set('x-device-api-key', registeredDeviceKey)
      .send({
        deviceId: registeredDeviceId,
        waterLevelDistanceCm: 20,
        rainSensorRaw: 1000,
      });
    expect(r1.status).toBe(201);
    expect(r1.body.data.derivedWaterDepthCm).toBe(130);
    expect(r1.body.data.provenance).toBe('IOT_DEVICE');

    // Valid reading 2 (same condition): must DEDUPLICATE alert instead of creating a duplicate
    const r2 = await request(app)
      .post('/api/iot/readings')
      .set('x-device-api-key', registeredDeviceKey)
      .send({
        deviceId: registeredDeviceId,
        waterLevelDistanceCm: 18,
        rainSensorRaw: 980,
      });
    expect(r2.status).toBe(201);

    const waterCritAlerts = await Alert.find({ conditionKey: 'WATER_CRITICAL:DRN-TEST-99' }).lean();
    expect(waterCritAlerts).toHaveLength(1);
    expect(waterCritAlerts[0].occurrenceCount).toBe(2);
  });

  it('5. Citizen Report submission protects private reporter contact', async () => {
    const submitRes = await request(app)
      .post('/api/reports')
      .set('Authorization', `Bearer ${citizenToken}`)
      .send({
        title: 'Water pooling near Test Integration Culvert',
        description: 'Observed steady rainwater accumulation across the drain opening during evening commute.',
        category: 'WATERLOGGING',
        drainCode: 'DRN-TEST-99',
        locationText: 'Test Site Corner',
        latitude: 12.97,
        longitude: 77.6,
        gpsConsentGranted: true,
        reporterContactPrivate: '+91-99999-00000',
      });
    expect(submitRes.status).toBe(201);
    const reportId = submitRes.body.data.reportId;

    // Public tracking endpoint must NOT leak private contact details
    const trackRes = await request(app).get(`/api/reports/track/${reportId}`);
    expect(trackRes.status).toBe(200);
    expect(trackRes.body.data.reporterContactPrivate).toBeUndefined();
    expect(trackRes.body.data.reporterRef).toBeUndefined();
  });

  it('6. Municipal Inspection Task creation and validated status transitions', async () => {
    const createRes = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Inspect Test Integration Culvert Grate',
        description: 'Verify ultrasonic reading and inspect grate for surface debris.',
        priority: 'HIGH',
        drainCode: 'DRN-TEST-99',
      });
    expect(createRes.status).toBe(201);
    const taskId = createRes.body.data._id;

    // Invalid jump OPEN -> FIELD_VERIFIED should fail
    const badJump = await request(app)
      .patch(`/api/tasks/${taskId}/status`)
      .set('Authorization', `Bearer ${officerToken}`)
      .send({ status: 'FIELD_VERIFIED' });
    expect(badJump.status).toBe(400);

    // Valid transition OPEN -> IN_PROGRESS -> FIELD_VERIFIED -> RESOLVED
    const step1 = await request(app)
      .patch(`/api/tasks/${taskId}/status`)
      .set('Authorization', `Bearer ${officerToken}`)
      .send({ status: 'IN_PROGRESS', reason: 'Officer arrived on site' });
    expect(step1.status).toBe(200);
    expect(step1.body.data.statusHistory).toHaveLength(2);

    const step2 = await request(app)
      .patch(`/api/tasks/${taskId}/status`)
      .set('Authorization', `Bearer ${officerToken}`)
      .send({ status: 'FIELD_VERIFIED', reason: 'Grate cleared' });
    expect(step2.status).toBe(200);

    const step3 = await request(app)
      .patch(`/api/tasks/${taskId}/status`)
      .set('Authorization', `Bearer ${officerToken}`)
      .send({ status: 'RESOLVED', resolutionRemarks: 'Drain flow restored' });
    expect(step3.status).toBe(200);
    expect(step3.body.data.completedAt).toBeTruthy();
  });

  it('7. Image upload validation rejects invalid MIME types & spoofed magic bytes, and accepts valid PNG', async () => {
    const invalidUpload = await request(app)
      .post('/api/ai/image-inspection')
      .set('Authorization', `Bearer ${officerToken}`)
      .attach('image', Buffer.from('not-an-image'), { filename: 'exploit.exe', contentType: 'application/octet-stream' });
    expect(invalidUpload.status).toBe(400);

    const filesBefore = fs.readdirSync(env.uploadDir).length;
    const spoofedJpg = await request(app)
      .post('/api/ai/image-inspection')
      .set('Authorization', `Bearer ${officerToken}`)
      .attach('image', Buffer.from('<html><script>alert(1)</script></html>'), {
        filename: 'spoofed.jpg',
        contentType: 'image/jpeg',
      });
    expect(spoofedJpg.status).toBe(400);
    expect(fs.readdirSync(env.uploadDir).length).toBe(filesBefore);

    const validUpload = await request(app)
      .post('/api/ai/image-inspection')
      .set('Authorization', `Bearer ${officerToken}`)
      .field('drainCode', 'DRN-TEST-99')
      .attach('image', ONE_PIXEL_PNG, { filename: 'drain_debris_sample.png', contentType: 'image/png' });
    expect(validUpload.status).toBe(201);
    expect(validUpload.body.data.isSimulatedInference).toBe(true);
    expect(validUpload.body.data.inferenceModeLabel).toContain('SIMULATED');
    if (validUpload.body.data.imageUrl) {
      uploadedFilesToClean.push(validUpload.body.data.imageUrl);
    }

    // OVERRIDDEN verification requires explicit manualVerificationLabel
    const badVerify = await request(app)
      .patch(`/api/ai/image-inspection/${validUpload.body.data._id}/verify`)
      .set('Authorization', `Bearer ${officerToken}`)
      .send({ manualVerificationStatus: 'OVERRIDDEN' });
    expect(badVerify.status).toBe(400);
  });

  it('8. Security hardening: CORS allowlist, NoSQL query guard, user privilege protections, and JWT revocation', async () => {
    // Disallowed CORS origin is rejected with 403
    const badCors = await request(app)
      .get('/api/health')
      .set('Origin', 'https://attacker.example.com');
    expect(badCors.status).toBe(403);

    const goodCors = await request(app)
      .get('/api/health')
      .set('Origin', 'http://localhost:5173');
    expect(goodCors.status).toBe(200);
    expect(goodCors.headers['access-control-allow-origin']).toBe('http://localhost:5173');

    // NoSQL operator query injection (?zone[$ne]=Test Zone) is neutralized by simple query parser
    const nosqlAttempt = await request(app)
      .get('/api/drains?zone[$ne]=Test%20Zone')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(nosqlAttempt.status).toBe(200);
    expect(nosqlAttempt.body.data.some((d: any) => d.drainId === 'DRN-TEST-99')).toBe(true);

    // MUNICIPAL_ADMIN cannot modify SUPER_ADMIN account or deactivate self
    const superUser = await User.findOne({ email: 'superadmin@draincast.demo' }).lean();
    const adminUser = await User.findOne({ email: 'admin@draincast.demo' }).lean();

    const modifySuper = await request(app)
      .patch(`/api/users/${superUser!._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false });
    expect(modifySuper.status).toBe(403);

    const selfDeactivate = await request(app)
      .patch(`/api/users/${adminUser!._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false });
    expect(selfDeactivate.status).toBe(400);

    // Super admin verifies token revocation upon logout for a citizen account
    const citizenReg = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Test Revoke Citizen',
        email: 'revoke.test@example.com',
        password: 'Password123',
      });
    expect(citizenReg.status).toBe(201);
    const revokableToken = citizenReg.body.data.token;

    const meBeforeLogout = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${revokableToken}`);
    expect(meBeforeLogout.status).toBe(200);

    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${revokableToken}`);
    expect(logoutRes.status).toBe(200);

    const meAfterLogout = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${revokableToken}`);
    expect(meAfterLogout.status).toBe(401);

    // CSV export succeeds with proper content-type
    const csvRes = await request(app)
      .get('/api/analytics/export?format=csv')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
  });

  it('9. Sequential ID generation remains collision-free after demo reset', async () => {
    const resetRes = await request(app)
      .post('/api/settings/reset-demo')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(resetRes.status).toBe(200);

    const postResetTask = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Post-reset unique task verification',
        description: 'Ensures atomic sequential task IDs do not collide after demo reset.',
        priority: 'LOW',
        drainCode: 'DRN-TEST-99',
      });
    expect(postResetTask.status).toBe(201);
    expect(postResetTask.body.data.taskId).toBeTruthy();
  });

  it('10. Weather integration: validates inputs, normalizes WeatherAPI response, caches, and derives Rf', async () => {
    expect(deriveWeatherRainfallRisk(0, 0, 0)).toBe(0);
    expect(deriveWeatherRainfallRisk(15, 100, 50)).toBe(100);
    expect(normalizeWeatherIconUrl('//cdn.weatherapi.com/weather/64x64/day/116.png')).toBe(
      'https://cdn.weatherapi.com/weather/64x64/day/116.png'
    );
    expect(normalizeWeatherIconUrl('https://evil.example.com/bad.png')).toBeNull();

    // Unauthenticated rejected
    const unauth = await request(app).get('/api/weather/current');
    expect(unauth.status).toBe(401);

    // Invalid query rejected
    const badQuery = await request(app)
      .get('/api/weather/current?q=bad;injection$test')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(badQuery.status).toBe(400);

    // Unknown drain rejected cleanly
    const missingDrain = await request(app)
      .get('/api/weather/current?drainId=DRN-UNKNOWN-999')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(missingDrain.status).toBe(404);

    clearWeatherCache();
    const prevKey = env.weatherApiKey;
    env.weatherApiKey = 'test_dummy_weather_key_value';
    const axiosSpy = vi.spyOn(axios, 'get').mockResolvedValue({
      data: {
        location: {
          name: 'Bangalore',
          region: 'Karnataka',
          country: 'India',
          lat: 12.97,
          lon: 77.6,
          tz_id: 'Asia/Kolkata',
          localtime_epoch: 1797019000,
          localtime: '2026-12-12 01:30',
        },
        current: {
          temp_c: 21.5,
          feelslike_c: 21.5,
          humidity: 88,
          precip_mm: 6.0,
          cloud: 75,
          wind_kph: 14.0,
          gust_kph: 22.0,
          pressure_mb: 1012,
          vis_km: 8.0,
          will_it_rain: 1,
          chance_of_rain: 80,
          last_updated: '2026-12-12 01:15',
          condition: {
            text: 'Moderate rain',
            icon: '//cdn.weatherapi.com/weather/64x64/night/302.png',
          },
        },
        forecast: {
          forecastday: [
            {
              day: {
                maxtemp_c: 26.0,
                mintemp_c: 18.0,
                totalprecip_mm: 25.0,
                daily_will_it_rain: 1,
                daily_chance_of_rain: 85,
                avghumidity: 82,
                maxwind_kph: 18.0,
              },
              hour: [
                {
                  time_epoch: 1797019200,
                  time: '2026-12-12 02:00',
                  temp_c: 21.0,
                  precip_mm: 4.5,
                  chance_of_rain: 75,
                  humidity: 89,
                  condition: {
                    text: 'Light rain',
                    icon: '//cdn.weatherapi.com/weather/64x64/night/296.png',
                  },
                },
              ],
            },
          ],
        },
        alerts: { alert: [] },
      },
    });

    try {
      const firstRes = await request(app)
        .get('/api/weather/current?drainId=DRN-TEST-99')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(firstRes.status).toBe(200);
      expect(firstRes.body.data.status).toBe('LIVE');
      expect(firstRes.body.data.cached).toBe(false);
      expect(firstRes.body.data.drainContext.drainId).toBe('DRN-TEST-99');
      expect(firstRes.body.data.current.precipMm).toBe(6);
      expect(firstRes.body.data.derivedRainfallRiskRf).toBe(54);
      expect(axiosSpy).toHaveBeenCalledTimes(1);

      // Second request hits TTL cache without another upstream HTTP call
      const cachedRes = await request(app)
        .get('/api/weather/current?drainId=DRN-TEST-99')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(cachedRes.status).toBe(200);
      expect(cachedRes.body.data.cached).toBe(true);
      expect(axiosSpy).toHaveBeenCalledTimes(1);
    } finally {
      axiosSpy.mockRestore();
      env.weatherApiKey = prevKey;
      clearWeatherCache();
    }
  });

  it('11. Evidence upload cleanup, alert escalation notification, settings validation, & MAINTENANCE /iot/latest', async () => {
    const beforeFiles = new Set(fs.readdirSync(env.uploadDir));

    // Task evidence upload with invalid ID or nonexistent task must NOT leak files on disk
    const badTaskEv = await request(app)
      .post('/api/tasks/invalid-object-id/evidence')
      .set('Authorization', `Bearer ${officerToken}`)
      .attach('photo', ONE_PIXEL_PNG, { filename: 'orphan_check.png', contentType: 'image/png' });
    expect(badTaskEv.status).toBe(400);

    const missingTaskEv = await request(app)
      .post('/api/tasks/000000000000000000000000/evidence')
      .set('Authorization', `Bearer ${officerToken}`)
      .attach('photo', ONE_PIXEL_PNG, { filename: 'orphan_check2.png', contentType: 'image/png' });
    expect(missingTaskEv.status).toBe(404);

    const afterFiles = fs.readdirSync(env.uploadDir).filter((f) => !beforeFiles.has(f));
    expect(afterFiles).toHaveLength(0);

    // Non-existent relatedAlertRef rejected cleanly
    const badRefTask = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Task with bad alert ref',
        description: 'Should reject non-existent relatedAlertRef cleanly',
        relatedAlertRef: '000000000000000000000000',
      });
    expect(badRefTask.status).toBe(404);

    // Assigning alert creates targeted Notification for assignee
    const officerUser = await User.findOne({ email: 'officer@draincast.demo' }).lean();
    const openAlert = await Alert.findOne({ status: { $ne: 'RESOLVED' } }).lean();
    if (officerUser && openAlert) {
      const assignRes = await request(app)
        .patch(`/api/alerts/${openAlert._id}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ assignedTo: String(officerUser._id) });
      expect(assignRes.status).toBe(200);

      const notifRes = await request(app)
        .get('/api/notifications')
        .set('Authorization', `Bearer ${officerToken}`);
      expect(notifRes.status).toBe(200);
      expect(notifRes.body.data.some((n: any) => String(n.title).includes(openAlert.alertId))).toBe(true);
    }

    // Settings per-key validation blocks invalid keys and corrupted alert_rules
    const unknownKey = await request(app)
      .patch('/api/settings/arbitrary_unknown_key')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ value: { foo: 'bar' } });
    expect(unknownKey.status).toBe(400);

    const badAlertRules = await request(app)
      .patch('/api/settings/alert_rules')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        value: {
          highWaterPercent: 90,
          criticalWaterPercent: 60,
          offlineThresholdSec: 300,
          deduplicationEnabled: true,
        },
      });
    expect(badAlertRules.status).toBe(400);

    // MAINTENANCE device preserves MAINTENANCE status on GET /api/iot/latest/:deviceId
    await request(app)
      .patch(`/api/devices/${registeredDeviceMongoId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'MAINTENANCE' });

    const latestRes = await request(app)
      .get(`/api/iot/latest/${registeredDeviceId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(latestRes.status).toBe(200);
    expect(latestRes.body.data.device.status).toBe('MAINTENANCE');
    expect(latestRes.body.data.offlineBanner).toBeNull();
  });

  it('12. Socket.IO rejects unauthenticated connections and isolates staffOnly operational events', async () => {
    const server = http.createServer(app);
    const io = initSocketServer(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;

    try {
      // Unauthenticated polling connect should be rejected with error packet (44...)
      const openUnauth = await fetch(`http://127.0.0.1:${port}/socket.io/?EIO=4&transport=polling`).then((r) => r.text());
      const sidUnauth = JSON.parse(openUnauth.slice(1)).sid;
      await fetch(`http://127.0.0.1:${port}/socket.io/?EIO=4&transport=polling&sid=${sidUnauth}`, {
        method: 'POST',
        body: '40',
      });
      const pollUnauth = await fetch(
        `http://127.0.0.1:${port}/socket.io/?EIO=4&transport=polling&sid=${sidUnauth}`
      ).then((r) => r.text());
      expect(pollUnauth).toContain('Authentication required for realtime stream');

      // Authenticate one staff socket and one citizen socket
      const connectSocket = async (token: string) => {
        const openTxt = await fetch(`http://127.0.0.1:${port}/socket.io/?EIO=4&transport=polling`).then((r) => r.text());
        const sid = JSON.parse(openTxt.slice(1)).sid;
        await fetch(`http://127.0.0.1:${port}/socket.io/?EIO=4&transport=polling&sid=${sid}`, {
          method: 'POST',
          body: `40${JSON.stringify({ token })}`,
        });
        const connAck = await fetch(
          `http://127.0.0.1:${port}/socket.io/?EIO=4&transport=polling&sid=${sid}`
        ).then((r) => r.text());
        expect(connAck).toContain('40{');
        return sid;
      };

      const staffSid = await connectSocket(adminToken);
      const citizenSid = await connectSocket(citizenToken);

      const staffPollPromise = fetch(
        `http://127.0.0.1:${port}/socket.io/?EIO=4&transport=polling&sid=${staffSid}`
      ).then((r) => r.text());

      // Emit staffOnly device:heartbeat
      emitRealtimeEvent('device:heartbeat', { deviceId: 'DRAIN-ESP32-TEST-99', status: 'ONLINE' }, 'DRN-TEST-99', {
        staffOnly: true,
      });

      const staffMsg = await staffPollPromise;
      expect(staffMsg).toContain('device:heartbeat');
      // Only a single occurrence delivered
      expect(staffMsg.split('device:heartbeat').length - 1).toBe(1);

      // Citizen must NOT receive staffOnly device:heartbeat; send public sensor ping right after so citizen poll returns
      const citizenPollPromise = fetch(
        `http://127.0.0.1:${port}/socket.io/?EIO=4&transport=polling&sid=${citizenSid}`
      ).then((r) => r.text());
      emitRealtimeEvent('sensor:reading', { drainCode: 'DRN-TEST-99', internalSecretField: true }, 'DRN-TEST-99');

      const citizenMsg = await citizenPollPromise;
      expect(citizenMsg).not.toContain('device:heartbeat');
      expect(citizenMsg).not.toContain('internalSecretField');
      expect(citizenMsg).toContain('sensor:reading');
    } finally {
      await new Promise<void>((resolve) => io.close(() => resolve()));
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('13. AI Assistant enforces JWT auth, skips DB on greetings, extracts drain IDs from text, isolates roles/dataModes, & rate limits', async () => {
    // 1. Unauthenticated request rejected
    const unauth = await request(app)
      .post('/api/ai/assistant')
      .send({ question: 'How many drains are monitored?' });
    expect(unauth.status).toBe(401);

    // 2. Invalid/empty question rejected
    const badInput = await request(app)
      .post('/api/ai/assistant')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ question: ' ', dataMode: 'production' });
    expect(badInput.status).toBe(400);

    // 3. Pure greetings bypass heavy MongoDB queries and return GREETING cleanly even if FastAPI is mocked/offline
    const { Drain } = await import('../models/Drain');
    const drainFindSpy = vi.spyOn(Drain, 'find');
    const postSpy = vi.spyOn(axios, 'post');

    postSpy.mockResolvedValueOnce({
      data: {
        answer: 'Hello! Welcome to DRAINCAST AI.',
        provider: 'draincast-intent-router',
        mode: 'RULE_BASED_DEMO_ADAPTER',
        answer_mode: 'GREETING',
        intent: 'greeting',
        retrieval_method: 'none',
        retrieval_performed: false,
        knowledge_scope: 'CONVERSATIONAL',
        sources: [],
        referenced_metrics: [],
        disclaimer: 'Conversational greeting response.',
      },
    });

    try {
      const helloRes = await request(app)
        .post('/api/ai/assistant')
        .set('Authorization', `Bearer ${citizenToken}`)
        .send({ question: 'hello', dataMode: 'all' });
      expect(helloRes.status).toBe(200);
      expect(helloRes.body.data.answerMode).toBe('GREETING');
      expect(helloRes.body.data.retrievalPerformed).toBe(false);
      expect(helloRes.body.data.sources).toEqual([]);
      expect(drainFindSpy).not.toHaveBeenCalled();
    } finally {
      drainFindSpy.mockRestore();
      postSpy.mockRestore();
    }

    // 4. Authenticated queries extract drain references from text & forward scoped DB context
    const capturedPayloads: any[] = [];
    const spy2 = vi.spyOn(axios, 'post').mockImplementation(async (_url, body: any) => {
      capturedPayloads.push(body);
      return {
        data: {
          answer: 'Mocked mixed documentation and telemetry reply.',
          provider: 'draincast-rag-knowledge-engine',
          mode: 'RULE_BASED_DEMO_ADAPTER',
          answer_mode: 'MIXED_EVIDENCE_ANSWER',
          intent: 'mixed_operational_knowledge',
          retrieval_method: 'bm25_lexical',
          retrieval_performed: true,
          knowledge_scope: 'PUBLIC_DOCS + OPERATIONAL_DB',
          sources: [
            {
              title: 'Explainable Risk Scoring',
              section: 'Prototype Explainable Risk Formula',
              source_path: 'ai-service/knowledge_base/02-risk-model-and-anomaly-detection.md',
              snippet: 'D = Drainage Abnormality Score',
              relevance_score: 6.4,
            },
          ],
          referenced_metrics: ['totalDrains', 'latestReading'],
          disclaimer: 'Local BM25 RAG extraction.',
        },
      };
    });

    try {
      // Production dataMode finds DRN-TEST-99 from question text even without drainCode param
      const staffRes = await request(app)
        .post('/api/ai/assistant')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          question: 'What is the latest reading for drain DRN-TEST-99?',
          dataMode: 'production',
          userRole: 'CITIZEN',
          history: [{ role: 'user', text: 'Explain risk scoring' }],
        });
      expect(staffRes.status).toBe(200);
      expect(staffRes.body.data.answerMode).toBe('MIXED_EVIDENCE_ANSWER');
      expect(staffRes.body.data.retrievalMethod).toBe('bm25_lexical');
      expect(staffRes.body.data.retrievalPerformed).toBe(true);
      expect(staffRes.body.data.sources).toHaveLength(1);

      const staffPayload = capturedPayloads[0];
      expect(staffPayload.user_role).toBe('MUNICIPAL_ADMIN');
      expect(staffPayload.context.dataMode).toBe('production');
      expect(staffPayload.context.focusedDrainFound).toBe(true);
      expect(staffPayload.context.focusedDrain.drainId).toBe('DRN-TEST-99');
      expect(staffPayload.context.latestReading.drainCode).toBe('DRN-TEST-99');
      expect(staffPayload.context.openTasksCount).toBeTypeOf('number');
      expect(JSON.stringify(staffPayload)).not.toContain('passwordHash');
      expect(JSON.stringify(staffPayload)).not.toContain('apiKeyHash');
      expect(JSON.stringify(staffPayload)).not.toContain(env.jwtSecret);

      // Citizen asking about missing drain A-101 flags A-101 as missing and hides staff task counts
      const citizenRes = await request(app)
        .post('/api/ai/assistant')
        .set('Authorization', `Bearer ${citizenToken}`)
        .send({
          question: 'What is the risk status of drain A-101?',
          dataMode: 'demo',
        });
      expect(citizenRes.status).toBe(200);
      const citizenPayload = capturedPayloads[1];
      expect(citizenPayload.user_role).toBe('CITIZEN');
      expect(citizenPayload.context.staffOperationsRestricted).toBe(true);
      expect(citizenPayload.context.openTasksCount).toBeUndefined();
      expect(citizenPayload.context.focusedDrainFound).toBe(false);
      expect(citizenPayload.context.requestedDrainCode).toBe('A-101');
    } finally {
      spy2.mockRestore();
    }

    // 5. Malformed FastAPI response triggers honest FALLBACK with retrievalPerformed=false
    const badAiSpy = vi.spyOn(axios, 'post').mockResolvedValue({ data: { unexpected: 'html-or-garbage' } });
    try {
      const malformedRes = await request(app)
        .post('/api/ai/assistant')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ question: 'How does deployment work?' });
      expect(malformedRes.status).toBe(200);
      expect(malformedRes.body.data.answerMode).toBe('FALLBACK');
      expect(malformedRes.body.data.retrievalPerformed).toBe(false);
      expect(malformedRes.body.data.sources).toEqual([]);
    } finally {
      badAiSpy.mockRestore();
    }

    // 6. Timeout triggers honest LIVE_DATA_ANSWER / FALLBACK and rate limiter enforces 429
    const timeoutSpy = vi.spyOn(axios, 'post').mockRejectedValue(Object.assign(new Error('timeout'), { code: 'ECONNABORTED' }));
    try {
      const fallbackRes = await request(app)
        .post('/api/ai/assistant')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ question: 'How many alerts are unresolved?', dataMode: 'all' });
      expect(fallbackRes.status).toBe(200);
      expect(fallbackRes.body.data.answerMode).toBe('LIVE_DATA_ANSWER');
      expect(fallbackRes.body.data.retrievalPerformed).toBe(false);
      expect(fallbackRes.body.data.answer).toContain('unresolved alert');

      process.env.TEST_ASSISTANT_RATE_LIMIT = '2';
      try {
        const ipHeader = '198.51.100.77';
        const r1 = await request(app)
          .post('/api/ai/assistant')
          .set('Authorization', `Bearer ${adminToken}`)
          .set('X-Forwarded-For', ipHeader)
          .send({ question: 'hello' });
        const r2 = await request(app)
          .post('/api/ai/assistant')
          .set('Authorization', `Bearer ${adminToken}`)
          .set('X-Forwarded-For', ipHeader)
          .send({ question: 'thanks' });
        const r3 = await request(app)
          .post('/api/ai/assistant')
          .set('Authorization', `Bearer ${adminToken}`)
          .set('X-Forwarded-For', ipHeader)
          .send({ question: 'Third throttled query' });
        expect(r1.status).toBe(200);
        expect(r1.body.data.answerMode).toBe('GREETING');
        expect(r2.status).toBe(200);
        expect(r2.body.data.answerMode).toBe('CONVERSATIONAL');
        expect(r3.status).toBe(429);
        expect(r3.body.error.code).toBe('ASSISTANT_RATE_LIMITED');
      } finally {
        delete process.env.TEST_ASSISTANT_RATE_LIMIT;
      }
    } finally {
      timeoutSpy.mockRestore();
    }
  });
});
