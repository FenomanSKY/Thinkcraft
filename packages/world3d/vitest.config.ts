// [Diubah oleh Gemini - 2026-11-29] Konfigurasi Vitest untuk uji headless @rakit/world3d
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["test/**/*.test.ts"],
    testTimeout: 30000,
  },
});
