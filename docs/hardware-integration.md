# DRAINCAST AI — Hardware Integration Guide (ESP32 / ESP32-S3)

DRAINCAST AI uses **ESP32 DevKit V1** and **ESP32-S3** microcontrollers for distributed urban stormwater sensing.

## 1. Electrical & Pin Safety
- **JSN-SR04T Echo Pin Protection:** ESP32 GPIO inputs are strictly **3.3V maximum**. When supplying 5V to the JSN-SR04T module, wire the `ECHO` line through a `1 kΩ` (series) and `2 kΩ` (to GND) resistor divider or bidirectional 5V↔3.3V logic level shifter before GPIO 18.
- **Blind Zone Awareness:** The JSN-SR04T transducer has a ~20 cm minimum sensing blind zone. Mount the sensor at least 25 cm above maximum expected crown level and configure `sensorMountHeightCm` accurately in **Settings / Drain Intelligence**.
- **ADC Channel Selection:** Connect the analog rain sensor module to an **ADC1** pin (GPIO 34 / 35 / 36 / 39 on ESP32 DevKit V1), because ADC2 conflicts with the Wi-Fi radio.

## 2. Provisioning & Authentication Flow
1. Log into DRAINCAST AI as an Administrator or Technical Operator.
2. Open **Settings → Register ESP32 Sensor Node**.
3. Enter a unique `deviceId` (e.g., `DRAIN-ESP32-010`), select hardware type (`ESP32_DEVKIT_V1` or `ESP32_S3`), and link a registered Drain ID.
4. Copy the **one-time API key** displayed upon creation into `esp32/firmware/secrets.h`. The backend stores only its SHA-256 hash and verifies every packet in constant time (`crypto.timingSafeEqual`).

## 3. Device Connectivity & Offline Detection
- Each device has a configurable `offlineThresholdSec` (default `300` seconds).
- If neither a reading (`POST /api/iot/readings`) nor heartbeat (`POST /api/iot/heartbeat`) arrives within that window, the platform marks the node `OFFLINE` and displays:
  `DEVICE OFFLINE – LAST DATA RECEIVED AT [TIMESTAMP]`
- Simulated or stale values are never fabricated as live hardware telemetry.
