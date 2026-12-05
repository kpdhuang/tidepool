// ESP32 连接 Tidepool 仪表盘的设备接口（轮询状态 + 发一句话）
// 详细协议见 docs/DEVICE.md
#include <WiFi.h>
#include <HTTPClient.h>

const char* WIFI_SSID = "你的热点名";
const char* WIFI_PASS = "你的热点密码";
const char* HOST = "10.0.0.9";   // 树莓派在热点里的 IP
const int   PORT = 8090;
const char* DEVICE_TOKEN = "把 data/device-token 的内容贴这里";

unsigned long lastPoll = 0;
const unsigned long POLL_MS = 5000;

void connectWifi() {
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  Serial.println();
  Serial.print("WiFi OK, IP: ");
  Serial.println(WiFi.localIP());
}

String getRequest(const String& path) {
  HTTPClient http;
  http.begin(String("http://") + HOST + ":" + PORT + path);
  http.addHeader("x-device-token", DEVICE_TOKEN);
  int code = http.GET();
  String body = code == 200 ? http.getString() : String("{\"error\":") + code + "}";
  http.end();
  return body;
}

void say(const String& text) {
  HTTPClient http;
  http.begin(String("http://") + HOST + ":" + PORT + "/api/device/say");
  http.addHeader("content-type", "application/json");
  http.addHeader("x-device-token", DEVICE_TOKEN);
  int code = http.POST(String("{\"text\":\"") + text + "\"}");
  Serial.printf("say -> %d %s\n", code, http.getString().c_str());
  http.end();
}

void setup() {
  Serial.begin(115200);
  connectWifi();
  Serial.println(getRequest("/api/device/status"));
}

void loop() {
  if (WiFi.status() != WL_CONNECTED) connectWifi();
  if (millis() - lastPoll > POLL_MS) {
    lastPoll = millis();
    String status = getRequest("/api/device/status");
    String messages = getRequest("/api/device/messages?limit=3");
    Serial.println(status);
    Serial.println(messages);
  }
  if (Serial.available()) {
    String line = Serial.readStringUntil('\n');
    line.trim();
    if (line.length() > 0) say(line);
  }
}
