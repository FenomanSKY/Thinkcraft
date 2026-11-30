// [Diubah oleh Gemini - 2026-11-29] Web Worker CSG untuk menjalankan manifold-3d WASM di luar main thread browser
import manifoldWasmUrl from "manifold-3d/manifold.wasm?url";
import type { GroupObject, ParametricShapeKind, SceneObject } from "../scene-types.js";
import {
  buildEngineeringShapeCsg,
  evaluateBooleanOperands,
  evaluateGroupNormalizedCsg,
} from "./manifold-csg.js";

export type CsgWorkerRequest =
  | {
      id: number;
      type: "evaluateOperands";
      operands: SceneObject[];
      cacheKey?: string;
    }
  | {
      id: number;
      type: "evaluateGroup";
      group: GroupObject;
    }
  | {
      id: number;
      type: "engineeringShape";
      kind: Extract<ParametricShapeKind, "roller" | "perforated-plate" | "l-bracket" | "gear">;
      segments: number;
      params?: Record<string, number | string | boolean>;
    };

export type CsgWorkerResponse =
  | {
      id: number;
      ok: true;
      positions: Float32Array;
      indices: Uint32Array;
      volumeMm3?: number;
      position?: [number, number, number];
      dimensions?: [number, number, number];
    }
  | {
      id: number;
      ok: false;
      error: string;
    };

const ctx = self as unknown as {
  onmessage: ((ev: MessageEvent<CsgWorkerRequest>) => void) | null;
  postMessage: (msg: CsgWorkerResponse, transfer?: Transferable[]) => void;
};

ctx.onmessage = async (ev: MessageEvent<CsgWorkerRequest>) => {
  const req = ev.data;
  try {
    if (req.type === "evaluateOperands") {
      const res = await evaluateBooleanOperands(req.operands, req.cacheKey, manifoldWasmUrl);
      const pos = new Float32Array(res.mesh.positions);
      const idx = new Uint32Array(res.mesh.indices);
      ctx.postMessage(
        {
          id: req.id,
          ok: true,
          positions: pos,
          indices: idx,
          volumeMm3: res.volumeMm3,
        },
        [pos.buffer, idx.buffer]
      );
      return;
    }

    if (req.type === "evaluateGroup") {
      const res = await evaluateGroupNormalizedCsg(req.group, manifoldWasmUrl);
      const pos = new Float32Array(res.mesh.positions);
      const idx = new Uint32Array(res.mesh.indices);
      ctx.postMessage(
        {
          id: req.id,
          ok: true,
          positions: pos,
          indices: idx,
          volumeMm3: res.volumeMm3,
          position: res.position,
          dimensions: res.dimensions,
        },
        [pos.buffer, idx.buffer]
      );
      return;
    }

    if (req.type === "engineeringShape") {
      const mesh = await buildEngineeringShapeCsg(req.kind, req.segments, req.params, manifoldWasmUrl);
      const pos = new Float32Array(mesh.positions);
      const idx = new Uint32Array(mesh.indices);
      ctx.postMessage({ id: req.id, ok: true, positions: pos, indices: idx }, [pos.buffer, idx.buffer]);
    }
  } catch (err) {
    ctx.postMessage({
      id: req.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
