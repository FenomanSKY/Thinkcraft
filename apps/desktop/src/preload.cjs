// [Diubah oleh Codex - 2026-11-29] Mengekspos identitas desktop melalui contextBridge pada preload sandbox.

"use strict";

const { contextBridge } = require("electron");

contextBridge.exposeInMainWorld(
  "rakitDesktop",
  Object.freeze({
    isDesktop: true,
    platform: process.platform,
  }),
);
