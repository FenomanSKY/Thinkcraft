// [Diubah oleh Gemini - 2026-12-07] Tambah tipe sensor gas (MQ-2) dengan rangeMm & ambientPpm untuk simulasi 3D.
// [Diubah oleh Codex - 2026-11-30] Tipe dan parameter baku sensor binding 3D.

export const SENSOR_DEFAULTS = {
  mass: {},
  color: {},
  imu: {},
  barometer: { scale: 1, offsetM: 0 },
  tilt: { thresholdDeg: 30 },
  distance: { axis: 0 },
  obstacle: { axis: 0, rangeMm: 100 },
  line: { threshold: 64, rangeMm: 140 },
  motion: { rangeMm: 50, speedMmS: 50 },
  magnet: { rangeMm: 40 },
  gas: { rangeMm: 75, ambientPpm: 250 },
  force: { scale: 1, offset: 0 },
  encoder: { axis: 2, degreesPerDetent: 15, offset: 0 },
} satisfies Record<string, Record<string, number>>;

export type SensorKind = keyof typeof SENSOR_DEFAULTS;
export const IMU_INPUTS = ["accelX", "accelY", "accelZ", "gyroX", "gyroY", "gyroZ"] as const;
export type SensorValue = number | string | Record<(typeof IMU_INPUTS)[number], number>;

export interface SensorSpec {
  id: string;
  objectId: string;
  kind: SensorKind;
  params?: Record<string, number>;
}

export interface SensorEvent {
  /** Absent for legacy sensors declared in the scene metadata. */
  sensorId?: string;
  objectId: string;
  kind: SensorKind;
  value: SensorValue;
}
