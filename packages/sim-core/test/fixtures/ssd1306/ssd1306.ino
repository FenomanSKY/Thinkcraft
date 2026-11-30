// [Diubah oleh Codex - 2026-11-29] Firmware Wire untuk framebuffer SSD1306 dan opsi driver Adafruit.
#include <Wire.h>

constexpr uint8_t OLED = 0x3c;
constexpr uint8_t ALT = 0x3d;

void control(uint8_t address, uint8_t prefix, const uint8_t *bytes, uint8_t count) {
  Wire.beginTransmission(address);
  Wire.write(prefix);
  Wire.write(bytes, count);
  Wire.endTransmission();
}

#ifdef OLED_ADAFRUIT
#include <Adafruit_SSD1306.h>
Adafruit_SSD1306 display(128, 64, &Wire, -1);

void drawMain() {
  display.begin(SSD1306_SWITCHCAPVCC, OLED);
  display.clearDisplay();
  display.drawPixel(17, 16, WHITE);
  display.drawPixel(18, 17, WHITE);
  display.drawPixel(17, 26, WHITE);
  display.drawPixel(18, 27, WHITE);
  display.display();
}
#else
void drawMain() {
  const uint8_t init[] = {0xae, 0xa8, 0x3f, 0x8d, 0x14, 0xa1, 0xc8, 0xae, 0xaf, 0x20, 0x00, 0x21, 17, 18, 0x22, 2, 3};
  control(OLED, 0x00, init, sizeof init);
  const uint8_t data[] = {1, 2, 4, 8};
  control(OLED, 0x40, data, sizeof data);
  const uint8_t page[] = {0x20, 0x02, 0xb4, 0x13, 0x02};
  control(OLED, 0x00, page, sizeof page);
  const uint8_t pageData[] = {0x80};
  control(OLED, 0x40, pageData, sizeof pageData);
}
#endif

void setup() {
  Wire.begin();
  drawMain();
  const uint8_t alt[] = {0xaf, 0x20, 0x01, 0x21, 85, 86, 0x22, 5, 6};
  control(ALT, 0x00, alt, sizeof alt);
  const uint8_t data[] = {0x11, 0x22, 0x33, 0x44};
  control(ALT, 0x40, data, sizeof data);
}

void loop() {
  const int mode = analogRead(A0) / 256;
  const uint8_t flags[] = {uint8_t(mode == 0 ? 0xa6 : 0xa7), uint8_t(mode >= 2 ? 0xae : 0xaf)};
  control(OLED, 0x00, flags, sizeof flags);
  delay(12);
}
