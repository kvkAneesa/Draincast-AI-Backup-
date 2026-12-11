/*
 * DRAINCAST AI - ESP32 / ESP32-S3 Urban Drainage Telemetry Firmware
 * Team: AQUA KAVACHA AI
 *
 * Supported Hardware:
 *   - ESP32 DevKit V1 or ESP32-S3
 *   - JSN-SR04T Waterproof Ultrasonic Sensor (USE 5V->3.3V VOLTAGE DIVIDER ON ECHO PIN!)
 *   - Analog Rain Sensor Module (GPIO 34 / ADC1)
 *   - Active Buzzer (GPIO 25)
 *   - Status LEDs: Green Online (GPIO 26), Red Alert (GPIO 27)
 *
 * IMPORTANT SAFETY NOTE:
 *   The ESP32 GPIO pins are 3.3V tolerant ONLY. If powering JSN-SR04T at 5V,
 *   you MUST place a voltage divider (e.g., 1k Ohm + 2k Ohm) or logic level
 *   shifter on the Echo pin before connecting to ESP32 GPIO 18.
 */

// USB is the default for a fresh sketch. Keep existing wireless configurations working.
#if __has_include("secrets.h")
#include "secrets.h"
#else
#define DRAINCAST_USB_ONLY 1
#define DEVICE_ID "REAL-SENSOR-001"
#endif

#if !DRAINCAST_USB_ONLY
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <time.h>
#endif

// Pin definitions (adjust for ESP32-S3 if required)
const int PIN_TRIG   = 5;
const int PIN_ECHO   = 18; // Protected via 5V -> 3.3V voltage divider
const int PIN_RAIN   = 34; // ADC1 channel (safe alongside Wi-Fi)
const int PIN_BUZZER = 25;
const int PIN_LED_OK = 26;
const int PIN_LED_ALERT = 27;

#if DRAINCAST_USB_ONLY
const unsigned long READING_INTERVAL_MS = 5000;
#else
const unsigned long READING_INTERVAL_MS   = 30000; // 30s telemetry interval
const unsigned long HEARTBEAT_INTERVAL_MS = 60000; // 60s heartbeat interval
#endif
const float LOCAL_ALERT_DISTANCE_CM       = 25.0;  // Trigger local buzzer when water is within 25 cm of sensor

unsigned long lastReadingMs   = 0;
unsigned long lastHeartbeatMs = 0;

#if !DRAINCAST_USB_ONLY
void connectWiFi() {
  if (WiFi.status() == WL_CONNECTED) return;
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  Serial.print("[WIFI] Connecting");
  int attempts = 0;
  while (WiFi.status() != WL_CONNECTED && attempts < 30) {
    delay(500);
    Serial.print(".");
    attempts++;
  }
  if (WiFi.status() == WL_CONNECTED) {
    Serial.printf("\n[WIFI] Connected. IP: %s | RSSI: %d dBm\n",
                  WiFi.localIP().toString().c_str(), WiFi.RSSI());
    digitalWrite(PIN_LED_OK, HIGH);
  } else {
    Serial.println("\n[WIFI] Connection failed; will retry.");
    digitalWrite(PIN_LED_OK, LOW);
  }
}

void syncNtpTime() {
  configTime(0, 0, "pool.ntp.org", "time.nist.gov");
  struct tm timeinfo;
  if (getLocalTime(&timeinfo, 5000)) {
    Serial.println("[TIME] NTP UTC clock synchronized.");
  }
}

String getIsoTimestampUtc() {
  struct tm timeinfo;
  if (!getLocalTime(&timeinfo, 2000)) {
    return "";
  }
  char buf[32];
  strftime(buf, sizeof(buf), "%Y-%m-%dT%H:%M:%S.000Z", &timeinfo);
  return String(buf);
}

#endif

// Median-of-5 ultrasonic distance measurement in cm (filters stray echoes)
float readUltrasonicDistanceCm() {
  float samples[5];
  int validCount = 0;

  for (int i = 0; i < 5; i++) {
    digitalWrite(PIN_TRIG, LOW);
    delayMicroseconds(4);
    digitalWrite(PIN_TRIG, HIGH);
    delayMicroseconds(15); // JSN-SR04T requires >= 10us trigger pulse
    digitalWrite(PIN_TRIG, LOW);

    long durationUs = pulseIn(PIN_ECHO, HIGH, 35000); // 35ms timeout (~6m max)
    if (durationUs > 0) {
      float cm = (durationUs * 0.0343f) / 2.0f;
      if (cm >= 20.0f && cm <= 600.0f) { // JSN-SR04T blind zone ~20cm
        samples[validCount++] = cm;
      }
    }
    delay(60);
  }

  if (validCount == 0) return -1.0f;

  // Simple sort for median
  for (int i = 0; i < validCount - 1; i++) {
    for (int j = i + 1; j < validCount; j++) {
      if (samples[j] < samples[i]) {
        float tmp = samples[i];
        samples[i] = samples[j];
        samples[j] = tmp;
      }
    }
  }
  return samples[validCount / 2];
}

int readRainSensorRaw() {
  long sum = 0;
  for (int i = 0; i < 8; i++) {
    sum += analogRead(PIN_RAIN);
    delay(5);
  }
  return (int)(sum / 8); // Uncalibrated 12-bit ADC value (0-4095)
}

#if !DRAINCAST_USB_ONLY
void postJsonPayload(const String& endpointPath, const String& jsonBody) {
  if (WiFi.status() != WL_CONNECTED) return;

  HTTPClient http;
  String fullUrl = String(API_BASE_URL) + endpointPath;

  if (fullUrl.startsWith("https://")) {
    WiFiClientSecure client;
    // In production, load your server CA certificate with client.setCACert(ROOT_CA_PEM)
    client.setInsecure();
    http.begin(client, fullUrl);
  } else {
    http.begin(fullUrl);
  }

  http.addHeader("Content-Type", "application/json");
  http.addHeader("x-device-api-key", DEVICE_API_KEY);
  http.addHeader("x-device-id", DEVICE_ID);

  int statusCode = http.POST(jsonBody);
  Serial.printf("[HTTP] POST %s -> %d\n", endpointPath.c_str(), statusCode);
  if (statusCode > 0) {
    Serial.println(http.getString());
  }
  http.end();
}

#endif

void setup() {
  Serial.begin(115200);
  pinMode(PIN_TRIG, OUTPUT);
  pinMode(PIN_ECHO, INPUT);
  pinMode(PIN_BUZZER, OUTPUT);
  pinMode(PIN_LED_OK, OUTPUT);
  pinMode(PIN_LED_ALERT, OUTPUT);

  digitalWrite(PIN_BUZZER, LOW);
  digitalWrite(PIN_LED_OK, LOW);
  digitalWrite(PIN_LED_ALERT, LOW);

#if !DRAINCAST_USB_ONLY
  connectWiFi();
  syncNtpTime();
#endif
}

void loop() {
#if !DRAINCAST_USB_ONLY
  connectWiFi();
#endif
  unsigned long now = millis();

  if (now - lastReadingMs >= READING_INTERVAL_MS || lastReadingMs == 0) {
    lastReadingMs = now;

    float distanceCm = readUltrasonicDistanceCm();
    int rainRaw = readRainSensorRaw();

    if (distanceCm < 0) {
      Serial.println("[SENSOR] Invalid ultrasonic echo (check blind zone / wiring). Skipping packet.");
    } else {
      bool localAlert = distanceCm <= LOCAL_ALERT_DISTANCE_CM;
      digitalWrite(PIN_LED_ALERT, localAlert ? HIGH : LOW);
      digitalWrite(PIN_BUZZER, localAlert ? HIGH : LOW);

#if DRAINCAST_USB_ONLY
      Serial.printf("DC1 {\"deviceId\":\"%s\",\"waterLevelDistanceCm\":%.1f,\"rainSensorRaw\":%d}\n",
                    DEVICE_ID, distanceCm, rainRaw);
#else
      String ts = getIsoTimestampUtc();
      String payload = "{";
      payload += "\"deviceId\":\"" + String(DEVICE_ID) + "\",";
      payload += "\"waterLevelDistanceCm\":" + String(distanceCm, 1) + ",";
      payload += "\"rainSensorRaw\":" + String(rainRaw) + ",";
      payload += "\"rssiDbm\":" + String(WiFi.RSSI());
      if (ts.length() > 0) {
        payload += ",\"timestamp\":\"" + ts + "\"";
      }
      payload += "}";

      postJsonPayload("/api/iot/readings", payload);
#endif
    }
  }

#if !DRAINCAST_USB_ONLY
  if (now - lastHeartbeatMs >= HEARTBEAT_INTERVAL_MS) {
    lastHeartbeatMs = now;
    String hb = "{\"deviceId\":\"" + String(DEVICE_ID) + "\",\"firmwareVersion\":\"1.2.0-esp32\"}";
    postJsonPayload("/api/iot/heartbeat", hb);
  }

#endif
  delay(200);
}
