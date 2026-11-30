// [Diubah oleh Gemini - 2026-11-29] Layanan CSG adaptif: memakai Web Worker di browser dan fallback main-thread dengan cache per revisi
import manifoldWasmUrl from "manifold-3d/manifold.wasm?url";
import type { GroupObject, ParametricShapeKind, SceneObject, Vec3 } from "../scene-types.js";
import { computeBounds, type RawTriangleMesh } from "../geometry/mesh-math.js";
import {
  buildEngineeringShapeCsg,
  evaluateBooleanOperands,
  evaluateGroupNormalizedCsg,
  type CsgEvalResult,
} from "./manifold-csg.js";
import type { CsgWorkerRequest, CsgWorkerResponse } from "./csg-worker.js";

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

interface PendingRequest {
  resolve: (res: Extract<CsgWorkerResponse, { ok: true }>) => void;
  reject: (err: Error) => void;
}

export class CsgService {
  private worker: Worker | null = null;
  private workerFailed = false;
  private reqId = 0;
  private pending = new Map<number, PendingRequest>();
  private resultCache = new Map<string, { mesh: RawTriangleMesh; volumeMm3?: number; position?: Vec3; dimensions?: Vec3 }>();

  constructor(private readonly enableWorker = true) {}

  private ensureWorker(): Worker | null {
    if (!this.enableWorker || this.workerFailed || typeof Worker === "undefined") {
      return null;
    }
    if (!this.worker) {
      try {
        const w = new Worker(new URL("./csg-worker.ts", import.meta.url), { type: "module" });
        w.onmessage = (ev: MessageEvent<CsgWorkerResponse>) => {
          const msg = ev.data;
          const slot = this.pending.get(msg.id);
          if (!slot) return;
          this.pending.delete(msg.id);
          if (msg.ok) slot.resolve(msg);
          else slot.reject(new Error(msg.error));
        };
        w.onerror = () => {
          this.workerFailed = true;
          this.worker?.terminate();
          this.worker = null;
          for (const [, slot] of this.pending) {
            slot.reject(new Error("CSG worker mengalami galat; beralih ke main thread."));
          }
          this.pending.clear();
        };
        this.worker = w;
      } catch {
        this.workerFailed = true;
        return null;
      }
    }
    return this.worker;
  }

  private runWorker(req: DistributiveOmit<CsgWorkerRequest, "id">): Promise<Extract<CsgWorkerResponse, { ok: true }>> {
    const worker = this.ensureWorker();
    if (!worker) {
      return Promise.reject(new Error("Worker tidak tersedia"));
    }
    const id = ++this.reqId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      worker.postMessage({ ...req, id } as CsgWorkerRequest);
    });
  }

  async evaluateOperands(operands: SceneObject[], cacheKey?: string): Promise<CsgEvalResult> {
    if (cacheKey) {
      const hit = this.resultCache.get(cacheKey);
      if (hit) {
        return {
          mesh: hit.mesh,
          volumeMm3: hit.volumeMm3 ?? 0,
          bounds: computeBounds(hit.mesh.positions),
          triangleCount: Math.floor(hit.mesh.indices.length / 3),
        };
      }
    }
    try {
      if (this.ensureWorker()) {
        const msg = await this.runWorker({ type: "evaluateOperands", operands, cacheKey });
        const mesh: RawTriangleMesh = { positions: msg.positions, indices: msg.indices };
        if (cacheKey) this.resultCache.set(cacheKey, { mesh, volumeMm3: msg.volumeMm3 });
        return {
          mesh,
          volumeMm3: msg.volumeMm3 ?? 0,
          bounds: computeBounds(mesh.positions),
          triangleCount: Math.floor(mesh.indices.length / 3),
        };
      }
    } catch {
      // Fallback mulus ke main thread
    }
    const res = await evaluateBooleanOperands(operands, cacheKey, manifoldWasmUrl);
    if (cacheKey) this.resultCache.set(cacheKey, { mesh: res.mesh, volumeMm3: res.volumeMm3 });
    return res;
  }

  async evaluateGroup(
    group: GroupObject
  ): Promise<{ mesh: RawTriangleMesh; position: Vec3; dimensions: Vec3; volumeMm3: number }> {
    const key = `grp:${group.id}:r${group.revision ?? 1}:${JSON.stringify(
      group.operands.map((o) => [
        o.id,
        o.role,
        o.transform,
        o.dimensions,
        o.kind === "shape" ? [o.shape, o.segments, o.text, o.params] : o.kind === "group" ? o.revision : o.asset,
      ])
    )}`;
    const hit = this.resultCache.get(key);
    if (hit && hit.position && hit.dimensions) {
      return {
        mesh: hit.mesh,
        position: hit.position,
        dimensions: hit.dimensions,
        volumeMm3: hit.volumeMm3 ?? 0,
      };
    }
    try {
      if (this.ensureWorker()) {
        const msg = await this.runWorker({ type: "evaluateGroup", group });
        const mesh: RawTriangleMesh = { positions: msg.positions, indices: msg.indices };
        const position = msg.position ?? group.transform.position;
        const dimensions = msg.dimensions ?? group.dimensions;
        this.resultCache.set(key, { mesh, position, dimensions, volumeMm3: msg.volumeMm3 });
        return { mesh, position, dimensions, volumeMm3: msg.volumeMm3 ?? 0 };
      }
    } catch {
      // Fallback mulus ke main thread
    }
    const res = await evaluateGroupNormalizedCsg(group, manifoldWasmUrl);
    this.resultCache.set(key, res);
    return res;
  }

  async buildEngineeringShape(
    kind: Extract<ParametricShapeKind, "roller" | "perforated-plate" | "l-bracket" | "gear">,
    segments: number,
    params?: Record<string, number | string | boolean>
  ): Promise<RawTriangleMesh> {
    const key = `eng:${kind}:${segments}:${JSON.stringify(params ?? {})}`;
    const hit = this.resultCache.get(key);
    if (hit) return hit.mesh;
    try {
      if (this.ensureWorker()) {
        const msg = await this.runWorker({ type: "engineeringShape", kind, segments, params });
        const mesh: RawTriangleMesh = { positions: msg.positions, indices: msg.indices };
        this.resultCache.set(key, { mesh });
        return mesh;
      }
    } catch {
      // Fallback mulus ke main thread
    }
    const mesh = await buildEngineeringShapeCsg(kind, segments, params, manifoldWasmUrl);
    this.resultCache.set(key, { mesh });
    return mesh;
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
    this.pending.clear();
    this.resultCache.clear();
  }
}
