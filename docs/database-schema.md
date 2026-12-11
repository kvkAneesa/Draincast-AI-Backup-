# DRAINCAST AI — MongoDB Database Schema Documentation

All 12 collections are defined as Mongoose models in `backend/src/models/` with strict schema validation, timestamps, and compound indexes. Sensor history is stored in a dedicated time-series-indexed collection (`SensorReading`) rather than unbounded embedded arrays.

| # | Collection / Model | Key Fields | Primary Indexes |
|---|---|---|---|
| 1 | `User` | `name`, `email` (unique), `passwordHash` (`select: false`), `role` (5 RBAC roles), `department`, `isActive`, `isDemo` | `email` (unique), `role`, `isDemo` |
| 2 | `Drain` | `drainId` (unique), `name`, `zone`, `ward`, `location` (GeoJSON Point), `coordinateProvenance`, `depthCm`, `warningLevelCm`, `criticalLevelCm`, `latestRiskCategory`, `latestRiskScore`, `provenance`, `isDemo` | `drainId` (unique), `location: '2dsphere'`, `{ isDemo, latestRiskCategory }` |
| 3 | `Device` | `deviceId` (unique), `hardwareType` (`ESP32_DEVKIT_V1 \| ESP32_S3`), `drainRef`, `apiKeyHash` (`select: false`), `apiKeyPrefix`, `calibration`, `status`, `lastSeenAt`, `offlineThresholdSec` | `deviceId` (unique), `drainCode`, `status`, `lastSeenAt` |
| 4 | `SensorReading` | `deviceId`, `drainCode`, `waterLevelDistanceCm`, `derivedWaterDepthCm`, `waterFillPercent`, `rainSensorRaw`, `rainIndicatorLevel`, `anomalyFlag`, `provenance`, `recordedAt` | `{ deviceId: 1, recordedAt: -1 }`, `{ drainCode: 1, recordedAt: -1 }`, `{ isDemo: 1, recordedAt: -1 }` |
| 5 | `RiskAssessment` | `drainCode`, `score` (nullable), `category`, `weights`, `components`, `contributions`, `missingInputs`, `explanation`, `methodologyNote`, `provenance`, `assessedAt` | `{ drainCode: 1, assessedAt: -1 }`, `{ isDemo: 1, assessedAt: -1 }` |
| 6 | `Alert` | `alertId` (unique), `drainCode`, `source`, `severity`, `status`, `conditionKey`, `occurrenceCount`, `lastTriggeredAt`, `acknowledgedBy`, `assignedTo`, `resolvedBy`, `provenance` | `alertId` (unique), `{ conditionKey: 1, status: 1 }`, `{ isDemo: 1, createdAt: -1 }` |
| 7 | `CitizenReport` | `reportId` (unique), `title`, `description`, `category`, `location` (GeoJSON Point), `gpsConsentGranted`, `photoUrl`, `status`, `reporterRef` (`select: false`), `reporterContactPrivate` (`select: false`) | `reportId` (unique), `location: '2dsphere'`, `{ isDemo: 1, createdAt: -1 }` |
| 8 | `InspectionTask` | `taskId` (unique), `title`, `priority`, `status` (6-stage workflow), `drainCode`, `relatedAlertRef`, `relatedReportRef`, `assignedOfficerRef`, `inspectionNotes[]`, `verificationPhotos[]`, `statusHistory[]` | `taskId` (unique), `{ isDemo: 1, status: 1, priority: 1 }` |
| 9 | `ImageInspection` | `inspectionId` (unique), `drainCode`, `imageUrl`, `predictedLabel`, `confidence`, `isSimulatedInference`, `inferenceModeLabel`, `preprocessingMetrics`, `manualVerificationStatus` | `inspectionId` (unique), `drainCode`, `manualVerificationStatus` |
| 10 | `AuditLog` | `action`, `actorRef`, `actorEmail`, `actorRole`, `targetType`, `targetId`, `summary`, `ipAddress`, `outcome` (`SUCCESS \| DENIED \| ERROR`) | `action`, `outcome`, `{ createdAt: -1 }` |
| 11 | `Notification` | `userRef`, `targetRoles[]`, `title`, `message`, `type`, `severity`, `readBy[]` | `{ createdAt: -1 }`, `userRef` |
| 12 | `SystemSetting` | `key` (unique), `category`, `value` (Mixed), `description`, `updatedByRef` | `key` (unique), `category` |
