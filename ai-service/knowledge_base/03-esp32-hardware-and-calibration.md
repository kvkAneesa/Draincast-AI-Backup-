# ESP32 Hardware Integration, Calibration & Offline Detection

## Supported Microcontrollers & Wiring
DRAINCAST AI integrates with **ESP32 DevKit V1** and **ESP32-S3** edge nodes running `esp32/firmware/draincast_node.ino`:
- `PIN_TRIG = GPIO 5` -> JSN-SR04T Ultrasonic Trigger (`>= 10us` pulse).
- `PIN_ECHO = GPIO 18` -> JSN-SR04T Echo **MUST use a 5V-to-3.3V resistor voltage divider (`1 kOhm` series + `2 kOhm` to GND) or logic level shifter** because ESP32 GPIO pins are strictly 3.3V tolerant only.
- `PIN_RAIN = GPIO 34` -> Analog rain sensor module connected strictly to **ADC1** (`GPIO 34/35/36/39` on ESP32 DevKit V1), because ADC2 conflicts with active Wi-Fi radio.
- `PIN_BUZZER = GPIO 25`, `PIN_LED_OK = GPIO 26` (green online LED), `PIN_LED_ALERT = GPIO 27` (red local alert LED).
- Local telemetry cadence defaults to `30s` reading interval and `60s` heartbeat interval (`configTime` NTP UTC sync).

## JSN-SR04T Ultrasonic Calibration & Blind Zone
- The waterproof **JSN-SR04T** ultrasonic transducer has a minimum sensing **blind zone of ~20 cm**. Mount the transducer at least `25 cm` above expected maximum flood crown height.
- On the microcontroller (`draincast_node.ino`), `readUltrasonicDistanceCm()` captures up to 5 pings (valid window `20–600 cm`) and computes a **median-of-5** distance to filter stray acoustic echoes.
- On the server (`riskService.ts`), distance is converted to water depth using device calibration (`invertUltrasonicDistance: true` by default):
  `derivedWaterDepthCm = max(0, round(sensorMountHeightCm - waterLevelDistanceCm, 2))`
  and fill percentage relative to `drain.depthCm` (default `150 cm`).

## Analog Rain Sensor Calibration
- The 12-bit ESP32 ADC reads `0–4095`. Typically dry air reads near `rainDryBaseline = 4095` and soaked surfaces drop toward `rainWetBaseline = 800`.
- `deriveRainIndicator` maps ADC counts to ordinal wetness levels (`DRY`, `LIGHT_MOISTURE`, `MODERATE_WET`, `HEAVY_WET`, or `UNCALIBRATED` if baselines are invalid/equal) and a normalised `rainfallRisk` score (`0-100`).
- **Critical honesty rule:** Analog resistance rain pads are **uncalibrated surface moisture indicators**, NOT physical rainfall accumulation measured in millimeters (`mm`).

## Device Provisioning, Authentication & Offline Detection
- Admins/Technical Operators provision nodes via Settings (`POST /api/devices`), receiving a **one-time API key** (`oneTimeApiKey`) placed into `esp32/firmware/secrets.h`. Only its SHA-256 hash (`apiKeyHash`) is persisted and checked via constant-time comparison (`crypto.timingSafeEqual`).
- Each node has an `offlineThresholdSec` (default `300` seconds). If neither `POST /api/iot/readings` nor `POST /api/iot/heartbeat` arrives within that threshold (and `status` is not `MAINTENANCE`), connectivity computes as `OFFLINE`, halting live updates and rendering `"DEVICE OFFLINE – LAST DATA RECEIVED AT [TIMESTAMP]"`. Telemetry timestamps >15 minutes in the future are rejected (`FUTURE_TIMESTAMP`).

## Real Sensor USB connection
Open **Drain Intelligence → Real Sensor → Connect ESP32 via USB** in desktop Chrome or Edge on localhost or HTTPS. Select the wired ESP32 port.
Use a USB data cable and close Arduino Serial Monitor. The USB sketch sends distance and rain readings every five seconds at 115200 baud without Wi-Fi.
If the port is missing, check the cable. If the board connects but no data appears, check the USB firmware mode and ultrasonic echo.
To save readings, have an administrator or technical operator link the device ID to a dedicated field drain in Settings. Enter the key in Real Sensor and choose **Start saving**. Never paste the key into chat.

## Troubleshoot an offline sensor
A connected server means the browser can reach DrainCast. An ESP32 can still be offline if no reading or heartbeat has arrived within the configured interval, normally five minutes.
In **Drain Intelligence**, check the last heartbeat and last reading separately. A heartbeat alone does not mean a fresh depth measurement arrived.
For USB, keep the page open and check **Real Sensor**. Preview alone does not update the database. For Wi-Fi, check the device connection and registration.
The local demo intentionally includes one offline device and one without readings. Switch to **Production Only** to check actual devices.

## ESP32 sensor operation
The ESP32 reads two sensors. The ultrasonic sensor measures the gap to the water, and a rain pad measures surface wetness.
DrainCast subtracts the gap from the calibrated mounting height to estimate water depth. For example, a 150 cm mounting height and a 60 cm gap give 90 cm of water.
The board can send measurements through USB or Wi-Fi. **Drain Intelligence** shows the latest readings and their timestamps.
