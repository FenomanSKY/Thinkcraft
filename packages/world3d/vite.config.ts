// [Diubah oleh Gemini - 2026-11-29] Konfigurasi Vite untuk demo @rakit/world3d
import { defineConfig } from "vite";
import { resolve } from "node:path";

export default defineConfig({
  root: resolve(__dirname, "demo"),
  server: {
    host: "127.0.0.1",
    port: 5175,
    strictPort: true,
    fs: {
      allow: [resolve(__dirname), resolve(__dirname, "..", "..")],
    },
  },
  worker: {
    format: "es",
  },
  optimizeDeps: {
    exclude: ["manifold-3d"],
  },
  assetsInclude: ["**/*.wasm"],
  build: {
    target: "es2022",
    sourcemap: true,
    outDir: resolve(__dirname, "dist-demo"),
    emptyOutDir: true,
  },
});
