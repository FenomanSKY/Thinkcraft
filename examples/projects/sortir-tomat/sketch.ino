// [Diubah oleh Gemini - 2026-11-29] Templat simulasi Sortir Tomat memakai HX711 + TCS3200 + Servo + Solenoid MOSFET

#include <HX711.h>
#include <Servo.h>
#include <math.h>

// Pemetaan pin (sesuai project.json)
const uint8_t PIN_HX_DOUT = 2;
const uint8_t PIN_HX_SCK = 3;
const uint8_t PIN_TCS_S0 = 4;
const uint8_t PIN_TCS_S1 = 5;
const uint8_t PIN_TCS_S2 = 6;
const uint8_t PIN_TCS_S3 = 7;
const uint8_t PIN_TCS_OUT = 8;
const uint8_t PIN_SERVO = 9;
const uint8_t PIN_SOLENOID = 10;

// Ambang klasifikasi dari kalibrasi sistem sortir tomat
const float S_BUSUK = 0.653f;  // kecerahan terkoreksi di bawah ini = busuk
const float T1 = 0.082f;       // indeks r - g di bawah ini = mentah
const float T2 = 0.354f;       // indeks r - g di bawah ini = setengah matang, di atasnya matang
const float M_BATAS = 36.0f;   // g, matang >= ini = besar (jalur 1), < ini = kecil (jalur 2)
const float M_ADA = 5.0f;      // g, di bawah ini dianggap tidak ada tomat
const float RHO = 0.98f;       // g/cm3 massa jenis tomat
const float K_BENTUK = 0.94f;  // faktor kebulatan tomat

// Kalibrasi sensor simulasi (HX711 gain 128 & TCS3200 skala 20% pada kartu putih 16 mm)
const float HX_SCALE = 420.0f;
const float TCS_WHITE_HZ = 10000.0f;
const float TCS_DARK_HZ = 150.0f;

// Sudut servo lengan sortir per jalur (derajat)
const int SUDUT_NETRAL = 90;
const int SUDUT_BUSUK = 15;          // jalur 0 (wadah buang)
const int SUDUT_MATANG_BESAR = 45;   // jalur 1
const int SUDUT_MATANG_KECIL = 75;   // jalur 2
const int SUDUT_SETENGAH = 130;      // jalur 3
const int SUDUT_MENTAH = 165;        // jalur 4

// Waktu buka solenoid stopper saat melepas tomat ke jalur sortir
const unsigned long SOLENOID_PULSE_MS = 500;
// Jeda antar-timbangan saat menunggu berat stabil
const unsigned long SETTLE_MS = 250;

HX711 scale;
Servo lengan;

float bacaKanalWarna(bool s2High, bool s3High) {
  digitalWrite(PIN_TCS_S2, s2High ? HIGH : LOW);
  digitalWrite(PIN_TCS_S3, s3High ? HIGH : LOW);
  delayMicroseconds(400);

  unsigned long totalUs = 0;
  uint8_t valid = 0;
  for (uint8_t i = 0; i < 3; i++) {
    unsigned long pw = pulseIn(PIN_TCS_OUT, LOW, 25000);
    if (pw > 0) {
      totalUs += pw;
      valid++;
    }
  }
  if (valid == 0) return 0.0f;

  float freqHz = 500000.0f / ((float)totalUs / (float)valid);
  float norm = (freqHz - TCS_DARK_HZ) / TCS_WHITE_HZ;
  return norm > 0.0f ? norm : 0.0f;
}

float gainJarak(float d_mm) {
  // Koreksi jarak sensor-tomat dengan batas aman agar cocok untuk tomat 30..70 mm (20..150 g)
  float jarak = 76.0f - d_mm;
  if (jarak < 12.0f) jarak = 12.0f;
  if (jarak > 20.0f) jarak = 20.0f;
  float g = (16.0f + 8.0f) / (jarak + 8.0f);
  return g * g;
}

void setup() {
  Serial.begin(9600);

  pinMode(PIN_TCS_S0, OUTPUT);
  pinMode(PIN_TCS_S1, OUTPUT);
  pinMode(PIN_TCS_S2, OUTPUT);
  pinMode(PIN_TCS_S3, OUTPUT);
  pinMode(PIN_TCS_OUT, INPUT);
  // Skala frekuensi TCS3200 = 20%
  digitalWrite(PIN_TCS_S0, HIGH);
  digitalWrite(PIN_TCS_S1, LOW);

  pinMode(PIN_SOLENOID, OUTPUT);
  digitalWrite(PIN_SOLENOID, LOW);

  lengan.attach(PIN_SERVO);
  lengan.write(SUDUT_NETRAL);

  scale.begin(PIN_HX_DOUT, PIN_HX_SCK);
  scale.set_scale(HX_SCALE);
  scale.tare(2);

  Serial.println("READY: Sortir Tomat (HX711 + TCS3200 + Servo + Solenoid)");
}

void loop() {
  float m = scale.get_units(2);
  if (m < M_ADA) {
    // Pelat kosong: lengan tetap di sudut terakhir sampai tomat sebelumnya lewat (posisi netral 90°
    // berdiri tepat di tengah jalur dan akan menahan tomat yang masih menggelinding).
    digitalWrite(PIN_SOLENOID, LOW);
    delay(50);
    return;
  }

  // Tomat baru menggelinding masuk: bacaan pertama masih ikut benturan (atau sisa tomat sebelumnya).
  // Timbang ulang tiap SETTLE_MS sampai dua bacaan berturut-turut selisihnya < 1,5 g (maks 3 detik).
  float sebelum = m;
  for (uint8_t i = 0; i < 12; i++) {
    delay(SETTLE_MS);
    m = scale.get_units(3);
    if (fabsf(m - sebelum) < 1.5f) break;
    sebelum = m;
  }
  if (m < M_ADA) return;

  float R = bacaKanalWarna(false, false); // Red
  float G = bacaKanalWarna(true, true);   // Green
  float B = bacaKanalWarna(false, true);  // Blue
  float S = R + G + B;
  float r = S > 0.001f ? (R / S) : 0.0f;
  float g = S > 0.001f ? (G / S) : 0.0f;
  float d_est = 10.0f * powf((6.0f * m) / (PI * RHO * K_BENTUK), 1.0f / 3.0f);
  float S_kor = S / gainJarak(d_est);
  float idx = r - g;

  const char* kelas;
  int jalur;
  int sudut;

  if (S_kor < S_BUSUK) {
    kelas = "BUSUK";
    jalur = 0;
    sudut = SUDUT_BUSUK;
  } else if (idx < T1) {
    kelas = "MENTAH";
    jalur = 4;
    sudut = SUDUT_MENTAH;
  } else if (idx < T2) {
    kelas = "SETENGAH MATANG";
    jalur = 3;
    sudut = SUDUT_SETENGAH;
  } else if (m >= M_BATAS) {
    kelas = "MATANG BESAR";
    jalur = 1;
    sudut = SUDUT_MATANG_BESAR;
  } else {
    kelas = "MATANG KECIL";
    jalur = 2;
    sudut = SUDUT_MATANG_KECIL;
  }

  Serial.print("Berat ");
  Serial.print(m, 1);
  Serial.print(" g (d~");
  Serial.print(d_est, 0);
  Serial.print(" mm) | R ");
  Serial.print(R, 2);
  Serial.print(" G ");
  Serial.print(G, 2);
  Serial.print(" B ");
  Serial.print(B, 2);
  Serial.print(" | r-g ");
  Serial.print(idx, 2);
  Serial.print(" S' ");
  Serial.print(S_kor, 2);
  Serial.print(" | ");
  Serial.print(kelas);
  Serial.print(" -> ");
  if (jalur == 0) {
    Serial.println("wadah buang");
  } else {
    Serial.print("jalur ");
    Serial.println(jalur);
  }

  // Urutan aktuasi: arahkan servo lengan sortir dulu, lalu buka solenoid stopper 0,5 s
  lengan.write(sudut);
  delay(120);

  digitalWrite(PIN_SOLENOID, HIGH);
  delay(SOLENOID_PULSE_MS);
  digitalWrite(PIN_SOLENOID, LOW);
  delay(80);
}
