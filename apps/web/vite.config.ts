import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Dev server only listens on localhost. /api is proxied to the local Fastify server (apps/server).
export default defineConfig({
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": { target: "http://127.0.0.1:5174", changeOrigin: false },
    },
  },
  worker: { format: "es" },
  optimizeDeps: {
    // Workspace packages ship TypeScript sources; let Vite transform them directly.
    exclude: ["@rakit/shared", "@rakit/sim-core", "@rakit/world3d", "manifold-3d"],
  },
  assetsInclude: ["**/*.wasm"],
  build: { target: "es2022", sourcemap: true },
});
