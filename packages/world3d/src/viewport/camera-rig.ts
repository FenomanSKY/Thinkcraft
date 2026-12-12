// [Diubah oleh Gemini - 2026-12-12] Tambah mode Presentasi/Clean View (left-drag orbit, drag-look Fly tanpa PointerLock, WASD+QE+Panah halus berinersia di Orbit & Fly, scroll atur kecepatan Fly, dan helper Follow).
// [Diubah oleh Gemini - 2026-11-29] Sistem kamera Z-up: OrbitControls, Fly mode (PointerLockControls + WASD/QE/Shift/Esc), Perspektif<->Ortografik target tetap, View Preset & Fit
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { PointerLockControls } from "three/examples/jsm/controls/PointerLockControls.js";

export type CameraMode = "orbit" | "fly";
export type ProjectionMode = "perspective" | "orthographic";
export type ViewPreset = "top" | "front" | "right" | "iso";

export interface CameraStateSnapshot {
  mode: CameraMode;
  projection: ProjectionMode;
  view: ViewPreset | "free";
  speed: number;
  pointerLocked: boolean;
}

export interface CameraPoseSnapshot extends CameraStateSnapshot {
  position: [number, number, number];
  target: [number, number, number];
  followObjectId: string | null;
}

const DEFAULT_TARGET = new THREE.Vector3(0, 0, 20);
const DEFAULT_ISO_DIR = new THREE.Vector3(-0.62, -0.74, 0.56).normalize();
const DEFAULT_DISTANCE = 360;
const ORTHO_BASE_HALF_HEIGHT = 140;

export class CameraRig {
  public readonly perspective: THREE.PerspectiveCamera;
  public readonly orthographic: THREE.OrthographicCamera;
  public activeCamera: THREE.PerspectiveCamera | THREE.OrthographicCamera;
  public readonly orbit: OrbitControls;
  public readonly pointerLock: PointerLockControls;

  private readonly flyDummyCamera = new THREE.PerspectiveCamera();
  private readonly domElement: HTMLElement;
  private readonly onChange: (state: CameraStateSnapshot) => void;

  private mode: CameraMode = "orbit";
  private projection: ProjectionMode = "perspective";
  private view: ViewPreset | "free" = "iso";
  private speed = 1;
  private aspect = 16 / 9;

  // Orientasi Z-up untuk mode Fly (yaw mengitari +Z, pitch dari bidang XY)
  private flyYaw = 0;
  private flyPitch = -0.35;
  private pressedKeys = new Set<string>();
  private flyVelocity = new THREE.Vector3();
  private flyDragLook: { x: number; y: number } | null = null;
  private orbitDisabledExternally = false;
  private presentationMode = false;
  private onUserMove?: () => void;

  private readonly boundKeyDown: (e: KeyboardEvent) => void;
  private readonly boundKeyUp: (e: KeyboardEvent) => void;
  private readonly boundBlur: () => void;
  private readonly boundMouseMove: (e: MouseEvent) => void;
  private readonly boundPointerDown: (e: PointerEvent) => void;
  private readonly boundPointerMove: (e: PointerEvent) => void;
  private readonly boundPointerUp: () => void;
  private readonly boundWheel: (e: WheelEvent) => void;
  private readonly boundContextMenu: (e: MouseEvent) => void;

  constructor(
    domElement: HTMLElement,
    width: number,
    height: number,
    onChange: (state: CameraStateSnapshot) => void
  ) {
    this.domElement = domElement;
    this.onChange = onChange;
    this.aspect = Math.max(0.1, width / Math.max(1, height));

    this.perspective = new THREE.PerspectiveCamera(38, this.aspect, 0.5, 25000);
    this.perspective.up.set(0, 0, 1);

    this.orthographic = new THREE.OrthographicCamera(
      -ORTHO_BASE_HALF_HEIGHT * this.aspect,
      ORTHO_BASE_HALF_HEIGHT * this.aspect,
      ORTHO_BASE_HALF_HEIGHT,
      -ORTHO_BASE_HALF_HEIGHT,
      -10000,
      25000
    );
    this.orthographic.up.set(0, 0, 1);

    this.activeCamera = this.perspective;

    this.orbit = new OrbitControls(this.activeCamera, domElement);
    this.orbit.enableDamping = true;
    this.orbit.dampingFactor = 0.08;
    this.orbit.screenSpacePanning = true;
    this.orbit.maxDistance = 6000;
    this.orbit.minDistance = 12;
    // Tombol kanan = orbit, tengah = pan, roda = zoom, kiri = pilih objek (tidak mengorbit)
    this.orbit.mouseButtons = {
      LEFT: null as unknown as THREE.MOUSE,
      MIDDLE: THREE.MOUSE.PAN,
      RIGHT: THREE.MOUSE.ROTATE,
    };
    this.orbit.addEventListener("start", () => {
      if (this.view !== "free") {
        this.view = "free";
        this.emit();
      }
    });

    // PointerLockControls dipakai untuk mengelola API Pointer Lock standar browser
    this.pointerLock = new PointerLockControls(this.flyDummyCamera, domElement);
    this.pointerLock.addEventListener("lock", () => this.emit());
    this.pointerLock.addEventListener("unlock", () => {
      this.pressedKeys.clear();
      this.flyDragLook = null;
      if (this.mode === "fly") {
        this.setMode("orbit");
      } else {
        this.emit();
      }
    });

    this.boundKeyDown = (e) => this.handleKeyDown(e);
    this.boundKeyUp = (e) => this.handleKeyUp(e);
    this.boundBlur = () => this.pressedKeys.clear();
    this.boundMouseMove = (e) => this.handleLockedMouseMove(e);
    this.boundPointerDown = (e) => this.handleFlyPointerDown(e);
    this.boundPointerMove = (e) => this.handleFlyPointerMove(e);
    this.boundPointerUp = () => {
      this.flyDragLook = null;
    };
    this.boundWheel = (e) => this.handleFlyWheel(e);
    this.boundContextMenu = (e) => e.preventDefault();

    window.addEventListener("keydown", this.boundKeyDown);
    window.addEventListener("keyup", this.boundKeyUp);
    window.addEventListener("blur", this.boundBlur);
    document.addEventListener("mousemove", this.boundMouseMove);
    domElement.addEventListener("pointerdown", this.boundPointerDown);
    window.addEventListener("pointermove", this.boundPointerMove);
    window.addEventListener("pointerup", this.boundPointerUp);
    domElement.addEventListener("wheel", this.boundWheel, { passive: false });
    domElement.addEventListener("contextmenu", this.boundContextMenu);

    this.reset();
  }

  getState(): CameraStateSnapshot {
    return {
      mode: this.mode,
      projection: this.projection,
      view: this.view,
      speed: this.speed,
      pointerLocked: this.pointerLock.isLocked,
    };
  }

  private emit(): void {
    this.onChange(this.getState());
  }

  setOrbitEnabled(enabled: boolean): void {
    this.orbitDisabledExternally = !enabled;
    this.orbit.enabled = enabled && this.mode === "orbit";
  }

  setOnUserMove(cb?: () => void): void {
    this.onUserMove = cb;
  }

  setPresentationMode(enabled: boolean): void {
    const next = Boolean(enabled);
    if (this.presentationMode === next) return;
    this.presentationMode = next;
    this.pressedKeys.clear();
    this.flyVelocity.set(0, 0, 0);
    this.flyDragLook = null;
    if (next && this.pointerLock.isLocked) {
      try {
        this.pointerLock.unlock();
      } catch {
        // abaikan
      }
    }
    this.orbit.mouseButtons = next
      ? {
          LEFT: THREE.MOUSE.ROTATE,
          MIDDLE: THREE.MOUSE.PAN,
          RIGHT: THREE.MOUSE.PAN,
        }
      : {
          LEFT: null as unknown as THREE.MOUSE,
          MIDDLE: THREE.MOUSE.PAN,
          RIGHT: THREE.MOUSE.ROTATE,
        };
    this.orbit.update();
  }

  isPresentationMode(): boolean {
    return this.presentationMode;
  }

  getPosition(): [number, number, number] {
    const p = this.activeCamera.position;
    return [Number(p.x.toFixed(2)), Number(p.y.toFixed(2)), Number(p.z.toFixed(2))];
  }

  getTarget(): [number, number, number] {
    const t = this.orbit.target;
    return [Number(t.x.toFixed(2)), Number(t.y.toFixed(2)), Number(t.z.toFixed(2))];
  }

  translateBoth(dx: number, dy: number, dz: number): void {
    this.activeCamera.position.x += dx;
    this.activeCamera.position.y += dy;
    this.activeCamera.position.z += dz;
    this.orbit.target.x += dx;
    this.orbit.target.y += dy;
    this.orbit.target.z += dz;
    this.syncOtherCameraFromActive();
    if (this.mode === "fly") this.applyFlyLook();
    else this.orbit.update();
  }

  hasActiveMotion(): boolean {
    return this.pressedKeys.size > 0 || this.flyVelocity.lengthSq() > 0.01;
  }

  setSpeed(multiplier: number): void {
    const clamped = Math.max(0.25, Math.min(8, Number.isFinite(multiplier) ? multiplier : 1));
    this.speed = Math.round(clamped * 100) / 100;
    this.emit();
  }

  resize(width: number, height: number): void {
    this.aspect = Math.max(0.1, width / Math.max(1, height));
    this.perspective.aspect = this.aspect;
    this.perspective.updateProjectionMatrix();

    const halfH = this.orthographic.top;
    this.orthographic.left = -halfH * this.aspect;
    this.orthographic.right = halfH * this.aspect;
    this.orthographic.updateProjectionMatrix();
  }

  reset(): void {
    this.setMode("orbit");
    this.setProjection("perspective");
    this.orbit.target.copy(DEFAULT_TARGET);
    this.activeCamera.position
      .copy(DEFAULT_TARGET)
      .addScaledVector(DEFAULT_ISO_DIR, DEFAULT_DISTANCE);
    this.activeCamera.up.set(0, 0, 1);
    this.activeCamera.lookAt(this.orbit.target);
    this.syncOtherCameraFromActive();
    this.orbit.update();
    this.view = "iso";
    this.emit();
  }

  setMode(mode: CameraMode): void {
    if (this.mode === mode) return;
    if (mode === "fly") {
      // Mode Fly selalu memakai kamera perspektif
      if (this.projection !== "perspective") {
        this.setProjection("perspective");
      }
      this.mode = "fly";
      this.view = "free";
      this.orbit.enabled = false;
      this.syncFlyAnglesFromCamera();
    } else {
      this.mode = "orbit";
      this.pressedKeys.clear();
      this.flyDragLook = null;
      if (this.pointerLock.isLocked) {
        try {
          this.pointerLock.unlock();
        } catch {
          // Abaikan jika sudah unlock
        }
      }
      // Tempatkan target orbit di depan kamera saat keluar Fly agar tidak melompat
      const dir = this.getFlyForward();
      const dist = Math.max(80, Math.min(400, this.activeCamera.position.distanceTo(this.orbit.target)));
      this.orbit.target.copy(this.activeCamera.position).addScaledVector(dir, dist);
      this.orbit.enabled = !this.orbitDisabledExternally;
      this.orbit.update();
    }
    this.emit();
  }

  setProjection(projection: ProjectionMode): void {
    if (this.projection === projection) return;
    const target = this.orbit.target.clone();
    const pos = this.activeCamera.position.clone();
    const dist = Math.max(1, pos.distanceTo(target));

    if (projection === "orthographic") {
      if (this.mode === "fly") {
        this.mode = "orbit";
        this.pressedKeys.clear();
        if (this.pointerLock.isLocked) {
          try {
            this.pointerLock.unlock();
          } catch {
            // abaikan
          }
        }
      }
      const halfH = Math.tan(THREE.MathUtils.degToRad(this.perspective.fov * 0.5)) * dist;
      this.orthographic.top = halfH;
      this.orthographic.bottom = -halfH;
      this.orthographic.left = -halfH * this.aspect;
      this.orthographic.right = halfH * this.aspect;
      this.orthographic.zoom = 1;
      this.orthographic.position.copy(pos);
      this.orthographic.up.set(0, 0, 1);
      this.orthographic.lookAt(target);
      this.orthographic.updateProjectionMatrix();
      this.activeCamera = this.orthographic;
    } else {
      const halfH = this.orthographic.top / Math.max(0.01, this.orthographic.zoom);
      const newDist = halfH / Math.tan(THREE.MathUtils.degToRad(this.perspective.fov * 0.5));
      const dir = pos.clone().sub(target).normalize();
      if (dir.lengthSq() < 1e-6) dir.copy(DEFAULT_ISO_DIR);
      this.perspective.position.copy(target).addScaledVector(dir, Math.max(15, newDist));
      this.perspective.up.set(0, 0, 1);
      this.perspective.lookAt(target);
      this.perspective.updateProjectionMatrix();
      this.activeCamera = this.perspective;
    }

    this.projection = projection;
    this.orbit.object = this.activeCamera;
    this.orbit.target.copy(target);
    this.orbit.enabled = !this.orbitDisabledExternally && this.mode === "orbit";
    this.orbit.update();
    this.emit();
  }

  viewFrom(preset: ViewPreset): void {
    if (this.mode === "fly") {
      this.setMode("orbit");
    }
    const target = this.orbit.target.clone();
    const dist = Math.max(80, this.activeCamera.position.distanceTo(target));

    let dir: THREE.Vector3;
    if (preset === "top") {
      // Sedikit offset -Y agar vektor up Z-up tidak singular saat melihat lurus ke bawah
      dir = new THREE.Vector3(0, -0.001, 1).normalize();
    } else if (preset === "front") {
      dir = new THREE.Vector3(0, -1, 0);
    } else if (preset === "right") {
      dir = new THREE.Vector3(1, 0, 0);
    } else {
      dir = DEFAULT_ISO_DIR.clone();
    }

    if (preset !== "iso" && this.projection !== "orthographic") {
      this.setProjection("orthographic");
    } else if (preset === "iso" && this.projection !== "perspective") {
      this.setProjection("perspective");
    }

    this.activeCamera.position.copy(target).addScaledVector(dir, dist);
    this.activeCamera.up.set(0, 0, 1);
    this.activeCamera.lookAt(target);
    this.activeCamera.updateProjectionMatrix();
    this.syncOtherCameraFromActive();
    this.orbit.target.copy(target);
    this.orbit.update();
    this.view = preset;
    this.emit();
  }

  fitBox(box: THREE.Box3): void {
    if (box.isEmpty()) {
      this.reset();
      return;
    }
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const radius = Math.max(12, size.length() * 0.5);

    const currentDir = this.activeCamera.position.clone().sub(this.orbit.target);
    if (currentDir.lengthSq() < 1e-4) currentDir.copy(DEFAULT_ISO_DIR);
    currentDir.normalize();

    const fovRad = THREE.MathUtils.degToRad(this.perspective.fov);
    const fitDist = Math.max(55, (radius / Math.sin(fovRad * 0.5)) * 1.18);

    this.orbit.target.copy(center);
    this.activeCamera.position.copy(center).addScaledVector(currentDir, fitDist);
    this.activeCamera.up.set(0, 0, 1);
    this.activeCamera.lookAt(center);

    if (this.projection === "orthographic") {
      const halfH = Math.max(25, radius * 1.35);
      this.orthographic.top = halfH;
      this.orthographic.bottom = -halfH;
      this.orthographic.left = -halfH * this.aspect;
      this.orthographic.right = halfH * this.aspect;
      this.orthographic.zoom = 1;
      this.orthographic.updateProjectionMatrix();
    } else {
      this.perspective.updateProjectionMatrix();
    }

    this.syncOtherCameraFromActive();
    this.orbit.update();
    this.syncFlyAnglesFromCamera();
  }

  private syncOtherCameraFromActive(): void {
    const target = this.orbit.target;
    const dist = Math.max(1, this.activeCamera.position.distanceTo(target));
    if (this.activeCamera === this.perspective) {
      const halfH = Math.tan(THREE.MathUtils.degToRad(this.perspective.fov * 0.5)) * dist;
      this.orthographic.top = halfH;
      this.orthographic.bottom = -halfH;
      this.orthographic.left = -halfH * this.aspect;
      this.orthographic.right = halfH * this.aspect;
      this.orthographic.zoom = 1;
      this.orthographic.position.copy(this.perspective.position);
      this.orthographic.lookAt(target);
      this.orthographic.updateProjectionMatrix();
    } else {
      this.perspective.position.copy(this.orthographic.position);
      this.perspective.lookAt(target);
      this.perspective.updateProjectionMatrix();
    }
  }

  private syncFlyAnglesFromCamera(): void {
    const dir = new THREE.Vector3();
    this.perspective.getWorldDirection(dir);
    this.flyPitch = Math.asin(THREE.MathUtils.clamp(dir.z, -0.995, 0.995));
    this.flyYaw = Math.atan2(dir.x, dir.y);
  }

  private getFlyForward(): THREE.Vector3 {
    const cp = Math.cos(this.flyPitch);
    return new THREE.Vector3(Math.sin(this.flyYaw) * cp, Math.cos(this.flyYaw) * cp, Math.sin(this.flyPitch)).normalize();
  }

  private applyFlyLook(): void {
    const forward = this.getFlyForward();
    const lookTarget = this.perspective.position.clone().add(forward);
    this.perspective.up.set(0, 0, 1);
    this.perspective.lookAt(lookTarget);
  }

  private lookByDelta(dx: number, dy: number): void {
    const sensitivity = 0.0028;
    this.flyYaw += dx * sensitivity;
    this.flyPitch = THREE.MathUtils.clamp(this.flyPitch - dy * sensitivity, -Math.PI * 0.48, Math.PI * 0.48);
    this.applyFlyLook();
  }

  private handleLockedMouseMove(e: MouseEvent): void {
    if (this.mode !== "fly" || !this.pointerLock.isLocked) return;
    this.lookByDelta(e.movementX, e.movementY);
  }

  private handleFlyPointerDown(e: PointerEvent): void {
    if (this.mode !== "fly") return;
    if (this.presentationMode) {
      if (e.button !== 0 && e.button !== 2) return;
      this.flyDragLook = { x: e.clientX, y: e.clientY };
      return;
    }
    if (e.button !== 0) return;
    if (!this.pointerLock.isLocked) {
      this.flyDragLook = { x: e.clientX, y: e.clientY };
      try {
        this.pointerLock.lock();
      } catch {
        // Fallback drag-look aktif jika browser membatasi pointer lock
      }
    }
  }

  private handleFlyWheel(e: WheelEvent): void {
    if (!this.presentationMode || this.mode !== "fly") return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    this.setSpeed(Math.max(0.25, Math.min(6, this.speed * factor)));
  }

  private handleFlyPointerMove(e: PointerEvent): void {
    if (this.mode !== "fly" || this.pointerLock.isLocked || !this.flyDragLook) return;
    const dx = e.clientX - this.flyDragLook.x;
    const dy = e.clientY - this.flyDragLook.y;
    this.flyDragLook = { x: e.clientX, y: e.clientY };
    this.lookByDelta(dx, dy);
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (!this.presentationMode && this.mode !== "fly") return;
    if (e.ctrlKey || e.metaKey) return;
    const target = e.target as HTMLElement | null;
    if (target) {
      const isTextInput =
        (target.tagName === "INPUT" && (target as HTMLInputElement).type !== "range") ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" ||
        target.isContentEditable;
      if (isTextInput) return;
    }
    const key = e.key.toLowerCase();
    if (key === "escape" && !this.presentationMode && this.mode === "fly") {
      e.preventDefault();
      this.setMode("orbit");
      return;
    }
    if (
      key === "w" ||
      key === "a" ||
      key === "s" ||
      key === "d" ||
      key === "q" ||
      key === "e" ||
      key === "shift" ||
      key === "alt" ||
      (this.presentationMode && (key === "arrowup" || key === "arrowdown" || key === "arrowleft" || key === "arrowright"))
    ) {
      if (key.startsWith("arrow")) e.preventDefault();
      this.pressedKeys.add(key);
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.pressedKeys.delete(e.key.toLowerCase());
  }

  /** Dipanggil setiap frame render dengan delta detik. */
  update(dtSec: number): void {
    const dt = Math.min(0.1, Math.max(0.001, dtSec));
    const fast = this.pressedKeys.has("shift") ? 2.8 : 1;
    const fine = this.pressedKeys.has("alt") ? 0.3 : 1;
    const targetSpeed = 175 * this.speed * fast * fine;

    const fwd = this.pressedKeys.has("w") || (this.presentationMode && this.pressedKeys.has("arrowup"));
    const back = this.pressedKeys.has("s") || (this.presentationMode && this.pressedKeys.has("arrowdown"));
    const rightKey = this.pressedKeys.has("d") || (this.presentationMode && this.pressedKeys.has("arrowright"));
    const leftKey = this.pressedKeys.has("a") || (this.presentationMode && this.pressedKeys.has("arrowleft"));
    const upKey = this.pressedKeys.has("e");
    const downKey = this.pressedKeys.has("q");
    const anyMove = fwd || back || rightKey || leftKey || upKey || downKey;

    if (this.mode === "orbit") {
      if (this.presentationMode && (anyMove || this.flyVelocity.lengthSq() > 0.01)) {
        const look = new THREE.Vector3();
        this.activeCamera.getWorldDirection(look);
        const horizFwd = new THREE.Vector3(look.x, look.y, 0);
        if (horizFwd.lengthSq() < 1e-4) horizFwd.set(0, 1, 0);
        else horizFwd.normalize();
        const horizRight = new THREE.Vector3(horizFwd.y, -horizFwd.x, 0).normalize();
        const dir = new THREE.Vector3();
        if (fwd) dir.add(horizFwd);
        if (back) dir.sub(horizFwd);
        if (rightKey) dir.add(horizRight);
        if (leftKey) dir.sub(horizRight);
        if (upKey) dir.z += 1;
        if (downKey) dir.z -= 1;

        const desired = dir.lengthSq() > 1e-6 ? dir.normalize().multiplyScalar(targetSpeed) : new THREE.Vector3();
        const damp = 1 - Math.exp(-14 * dt);
        this.flyVelocity.lerp(desired, damp);
        if (this.flyVelocity.lengthSq() > 0.01) {
          const step = this.flyVelocity.clone().multiplyScalar(dt);
          this.activeCamera.position.add(step);
          this.orbit.target.add(step);
          this.syncOtherCameraFromActive();
          if (this.view !== "free") {
            this.view = "free";
            this.emit();
          }
          this.onUserMove?.();
        } else {
          this.flyVelocity.set(0, 0, 0);
        }
      }
      this.orbit.update();
      return;
    }

    const forward = this.getFlyForward();
    const right = new THREE.Vector3(Math.cos(this.flyYaw), -Math.sin(this.flyYaw), 0).normalize();
    const move = new THREE.Vector3();
    if (fwd) move.add(forward);
    if (back) move.sub(forward);
    if (rightKey) move.add(right);
    if (leftKey) move.sub(right);
    if (upKey) move.z += 1;
    if (downKey) move.z -= 1;

    const desired = move.lengthSq() > 1e-6 ? move.normalize().multiplyScalar(targetSpeed) : new THREE.Vector3();
    const damp = this.presentationMode ? 1 - Math.exp(-14 * dt) : 1;
    this.flyVelocity.lerp(desired, damp);

    if (this.flyVelocity.lengthSq() > 0.01) {
      const step = this.flyVelocity.clone().multiplyScalar(dt);
      this.perspective.position.add(step);
      this.orbit.target.add(step);
      this.applyFlyLook();
      this.onUserMove?.();
    } else {
      this.flyVelocity.set(0, 0, 0);
    }
  }

  dispose(): void {
    window.removeEventListener("keydown", this.boundKeyDown);
    window.removeEventListener("keyup", this.boundKeyUp);
    window.removeEventListener("blur", this.boundBlur);
    document.removeEventListener("mousemove", this.boundMouseMove);
    this.domElement.removeEventListener("pointerdown", this.boundPointerDown);
    window.removeEventListener("pointermove", this.boundPointerMove);
    window.removeEventListener("pointerup", this.boundPointerUp);
    this.domElement.removeEventListener("wheel", this.boundWheel);
    this.domElement.removeEventListener("contextmenu", this.boundContextMenu);
    this.pointerLock.dispose();
    this.orbit.dispose();
  }
}
