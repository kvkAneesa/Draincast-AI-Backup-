import { Router, Request, Response, NextFunction } from 'express';
import { requireAuth } from '../middleware/auth';
import { Drain } from '../models/Drain';
import { Device } from '../models/Device';
import { SensorReading } from '../models/SensorReading';
import { Alert } from '../models/Alert';
import { InspectionTask } from '../models/InspectionTask';
import { CitizenReport } from '../models/CitizenReport';
import { sendSuccess } from '../utils/apiResponse';

const router = Router();

function buildDemoFilter(dataMode?: string): Record<string, unknown> {
  if (dataMode === 'production') return { isDemo: false };
  if (dataMode === 'demo') return { isDemo: true };
  return {};
}

router.get('/summary', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const dataMode = typeof req.query.dataMode === 'string' ? req.query.dataMode : 'all';
    const zone = typeof req.query.zone === 'string' ? req.query.zone : undefined;
    const riskFilter = typeof req.query.riskCategory === 'string' ? req.query.riskCategory : undefined;
    const hours = Math.min(168, Math.max(1, Number(req.query.hours) || 24));
    const since = new Date(Date.now() - hours * 60 * 60 * 1000);

    const baseFilter = buildDemoFilter(dataMode);
    const drainFilter: Record<string, unknown> = { ...baseFilter };
    if (zone && zone !== 'ALL') drainFilter.zone = zone;
    if (riskFilter && riskFilter !== 'ALL') drainFilter.latestRiskCategory = riskFilter;

    const [drains, devices, alerts, tasks, reports, recentReadings] = await Promise.all([
      Drain.find(drainFilter).sort({ latestRiskScore: -1 }).lean(),
      Device.find(baseFilter).lean(),
      Alert.find(baseFilter).sort({ createdAt: -1 }).limit(30).lean(),
      InspectionTask.find(baseFilter).sort({ createdAt: -1 }).lean(),
      CitizenReport.find(baseFilter).sort({ createdAt: -1 }).lean(),
      SensorReading.find({ ...baseFilter, recordedAt: { $gte: since } })
        .sort({ recordedAt: 1 })
        .limit(400)
        .lean(),
    ]);

    const nowMs = Date.now();
    const evaluatedDevices = devices.map((d) => {
      const stale =
        !d.lastSeenAt || nowMs - new Date(d.lastSeenAt).getTime() > d.offlineThresholdSec * 1000;
      const computedStatus = d.status === 'MAINTENANCE' ? 'MAINTENANCE' : stale ? 'OFFLINE' : 'ONLINE';
      return { ...d, computedStatus };
    });

    const onlineDevices = evaluatedDevices.filter((d) => d.computedStatus === 'ONLINE').length;
    const offlineDevices = evaluatedDevices.filter((d) => d.computedStatus === 'OFFLINE').length;
    const maintenanceDevices = evaluatedDevices.filter((d) => d.computedStatus === 'MAINTENANCE').length;

    const riskCounts = {
      LOW: 0,
      MEDIUM: 0,
      HIGH: 0,
      CRITICAL: 0,
      INSUFFICIENT_DATA: 0,
    };
    for (const d of drains) {
      riskCounts[d.latestRiskCategory] = (riskCounts[d.latestRiskCategory] || 0) + 1;
    }

    const taskCounts: Record<string, number> = {
      OPEN: 0,
      ASSIGNED: 0,
      IN_PROGRESS: 0,
      FIELD_VERIFIED: 0,
      RESOLVED: 0,
      CLOSED: 0,
    };
    for (const t of tasks) {
      taskCounts[t.status] = (taskCounts[t.status] || 0) + 1;
    }

    const openInspectionTasks = tasks.filter((t) => !['RESOLVED', 'CLOSED'].includes(t.status)).length;
    const pendingCitizenReports = reports.filter((r) =>
      ['SUBMITTED', 'UNDER_REVIEW'].includes(r.status)
    ).length;

    // Aggregate water-level and rainfall trends by 2-hour bucket
    const bucketMap = new Map<
      string,
      { time: string; waterSum: number; rainRiskSum: number; count: number; maxFill: number }
    >();
    for (const r of recentReadings) {
      const dt = new Date(r.recordedAt);
      const bucketKey = `${dt.toISOString().slice(0, 13)}:00`;
      const existing = bucketMap.get(bucketKey) || {
        time: bucketKey,
        waterSum: 0,
        rainRiskSum: 0,
        count: 0,
        maxFill: 0,
      };
      const fill = r.waterFillPercent ?? 0;
      const rainPct = Math.max(0, Math.min(100, ((4095 - r.rainSensorRaw) / (4095 - 800)) * 100));
      existing.waterSum += fill;
      existing.rainRiskSum += rainPct;
      existing.count += 1;
      existing.maxFill = Math.max(existing.maxFill, fill);
      bucketMap.set(bucketKey, existing);
    }

    const telemetryTrends = Array.from(bucketMap.values())
      .sort((a, b) => a.time.localeCompare(b.time))
      .map((b) => ({
        timestamp: b.time,
        label: b.time.slice(11, 16),
        avgWaterFillPercent: Math.round((b.waterSum / b.count) * 10) / 10,
        peakWaterFillPercent: Math.round(b.maxFill * 10) / 10,
        avgRainMoistureIndex: Math.round((b.rainRiskSum / b.count) * 10) / 10,
        sampleCount: b.count,
      }));

    // Alert breakdown by severity
    const alertSeverityCounts = { CRITICAL: 0, HIGH: 0, WARNING: 0, INFO: 0 };
    for (const a of alerts) {
      alertSeverityCounts[a.severity] = (alertSeverityCounts[a.severity] || 0) + 1;
    }

    const zones = Array.from(new Set(drains.map((d) => d.zone)));
    const containsDemoData = drains.some((d) => d.isDemo) || devices.some((d) => d.isDemo);

    return sendSuccess(
      res,
      {
        kpis: {
          totalDrains: drains.length,
          connectedDevices: evaluatedDevices.length,
          onlineDevices,
          offlineDevices,
          highRiskLocations: riskCounts.HIGH,
          criticalRiskLocations: riskCounts.CRITICAL,
          insufficientDataLocations: riskCounts.INSUFFICIENT_DATA,
          openInspectionTasks,
          pendingCitizenReports,
          unresolvedAlerts: alerts.filter((a) => a.status !== 'RESOLVED').length,
        },
        charts: {
          telemetryTrends,
          riskDistribution: [
            { name: 'CRITICAL', value: riskCounts.CRITICAL, color: '#DC4545' },
            { name: 'HIGH', value: riskCounts.HIGH, color: '#E9A23B' },
            { name: 'MEDIUM', value: riskCounts.MEDIUM, color: '#1769AA' },
            { name: 'LOW', value: riskCounts.LOW, color: '#16A36A' },
            { name: 'INSUFFICIENT_DATA', value: riskCounts.INSUFFICIENT_DATA, color: '#64748B' },
          ],
          alertHistory: [
            { severity: 'CRITICAL', count: alertSeverityCounts.CRITICAL },
            { severity: 'HIGH', count: alertSeverityCounts.HIGH },
            { severity: 'WARNING', count: alertSeverityCounts.WARNING },
            { severity: 'INFO', count: alertSeverityCounts.INFO },
          ],
          taskStatusDistribution: Object.entries(taskCounts).map(([status, count]) => ({
            status,
            count,
          })),
          deviceConnectivity: [
            { status: 'ONLINE', count: onlineDevices, color: '#16A36A' },
            { status: 'OFFLINE', count: offlineDevices, color: '#DC4545' },
            { status: 'MAINTENANCE', count: maintenanceDevices, color: '#E9A23B' },
          ],
        },
        recentAlerts: alerts.slice(0, 8),
        locationEvents: drains.map((d) => ({
          id: String(d._id),
          drainId: d.drainId,
          name: d.name,
          zone: d.zone,
          ward: d.ward,
          latestRiskCategory: d.latestRiskCategory,
          latestRiskScore: d.latestRiskScore,
          latestWaterDepthCm: d.latestWaterDepthCm,
          depthCm: d.depthCm,
          lastReadingAt: d.lastReadingAt,
          provenance: d.provenance,
          isDemo: d.isDemo,
        })),
        availableZones: zones,
      },
      'Dashboard summary loaded',
      200,
      { demoMode: containsDemoData, dataMode }
    );
  } catch (err) {
    return next(err);
  }
});

export default router;
