# DRAINCAST AI — ESP32 / ESP32-S3 Hardware Integration

Recommended microcontroller architecture: **ESP32 DevKit V1** or **ESP32-S3** (low power, integrated Wi-Fi, dual-core, 12-bit ADC, cost-effective for distributed municipal drainage nodes).

## Real Sensor via laptop USB

1. Open `firmware/draincast_node.ino` in Arduino IDE and allow it to create a matching sketch folder if prompted. With no local `secrets.h`, the sketch defaults to USB and device ID `REAL-SENSOR-001`. For an existing configuration, set `DRAINCAST_USB_ONLY` to 1 in the local header and choose a unique field device ID. Keep the original wireless configuration for Wi-Fi deployments.
2. Use the pin mapping for your board. Upload the sketch over a USB data cable, then close Serial Monitor. USB output uses 115200 baud and a five-second sampling interval.
3. Open Drain Intelligence in desktop Chrome or Edge on localhost or HTTPS. In **Real Sensor**, click **Connect ESP32 via USB** and select the board. Preview shows distance to water and raw moisture readings.
4. For recording, an administrator or technical operator must register a dedicated field drain and link the matching device ID in Settings. Set the actual depth, sensor mount height and rain calibration. Choose All Sources or Production Only. Enter the device key in Real Sensor and click **Start saving**. The next accepted reading selects the drain and enters the normal risk and alert pipeline. Keep this page open during recording.

## Bill of Materials (Per Node)
| Component | Specification | Purpose |
|---|---|---|
| Microcontroller | ESP32 DevKit V1 / ESP32-S3 | Telemetry capture, local alerting, HTTPS transmission |
| Water-Level Sensor | JSN-SR04T Waterproof Ultrasonic | Non-contact top-down distance to water surface |
| Moisture Indicator | Analog Rain Sensor Module | Uncalibrated surface moisture proxy (ADC 0–4095) |
| Logic Protection | 1 kΩ + 2 kΩ Resistors (or 5V↔3.3V Level Shifter) | Protects ESP32 3.3V Echo GPIO from 5V sensor logic |
| Local Audio Alert | Active 3.3V/5V Buzzer (with NPN transistor if 5V) | Immediate local flood warning |
| Status LEDs | Green (Online) + Red (Alert) with 220 Ω resistors | Field operator visual diagnostics |

## Pin Mapping & 3.3V Safety Notice
> **CRITICAL HARDWARE PROTECTION:** ESP32 GPIOs are **NOT 5V tolerant**. If powering the JSN-SR04T from 5V (`VIN`), connect the sensor `ECHO` output through a voltage divider (`ECHO -> 1kΩ -> GPIO 18 -> 2kΩ -> GND`) so the peak signal into GPIO 18 is ~3.33V.

| Signal | ESP32 GPIO | Notes |
|---|---|---|
| JSN-SR04T `TRIG` | GPIO 5 | 15 µs pulse output |
| JSN-SR04T `ECHO` | GPIO 18 | Via 5V→3.3V voltage divider or level shifter |
| Rain Sensor `AO` | GPIO 34 | ADC1 input-only pin (does not conflict with Wi-Fi) |
| Active Buzzer | GPIO 25 | Active-high local alert indicator |
| Green LED | GPIO 26 | Wi-Fi & backend link indicator |
| Red LED | GPIO 27 | Local high-water warning |

## Calibration Methodology
1. **Ultrasonic Distance vs. Water Depth**: Raw distance (`waterLevelDistanceCm`) is measured top-down from the sensor mount to the water surface. The backend derives depth using each device's configured `sensorMountHeightCm`:
   $$\text{derivedWaterDepthCm} = \max(0, \text{sensorMountHeightCm} - \text{waterLevelDistanceCm})$$
2. **Rain Sensor Analog Value**: Raw 12-bit ADC values (`0–4095`) indicate plate wetness relative to `rainDryBaseline` and `rainWetBaseline`. They are **never** represented as calibrated rainfall in millimetres.

## Quick Ingestion Verification (`curl`)
```bash
curl -X POST http://localhost:5000/api/iot/readings \
  -H "Content-Type: application/json" \
  -H "x-device-api-key: <YOUR_ONE_TIME_DEVICE_API_KEY>" \
  -d '{
    "deviceId": "DRAIN-ESP32-001",
    "waterLevelDistanceCm": 18.5,
    "rainSensorRaw": 1200,
    "timestamp": "2026-12-11T12:00:00.000Z"
  }'
```
