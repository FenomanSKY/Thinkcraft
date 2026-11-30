// [Diubah oleh Codex - 2026-11-29] Mengarahkan proxy Vite desktop ke port API yang dipilih.
import webConfig from "../../web/vite.config.ts";

const apiPort = process.env.RAKIT_SERVER_PORT ?? "5174";

export default {
  ...webConfig,
  server: {
    ...webConfig.server,
    proxy: {
      ...webConfig.server.proxy,
      "/api": {
        ...webConfig.server.proxy["/api"],
        target: "http://127.0.0.1:" + apiPort,
      },
    },
  },
};
