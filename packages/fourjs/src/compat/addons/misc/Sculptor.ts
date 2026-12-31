import {
  Sculptor as NativeSculptor,
  type SculptSurface,
  type SculptTool,
} from "../../../sculptor.js";
import type { Camera } from "../../cameras.js";
import { EventDispatcher } from "../../events.js";
import { BufferGeometry } from "../../geometry.js";
import { Ray, Vector3 } from "../../math.js";
import type { Mesh, MeshSurface } from "../../mesh.js";

/**
 * Interactive mesh sculpting controller backed by native fourJS
 * {@link NativeSculptor}, exposing the Three.js r187 `Sculptor` API.
 */
export class Sculptor extends EventDispatcher {
  readonly #native: NativeSculptor;
  readonly #mesh: Mesh<BufferGeometry, MeshSurface>;
  readonly #unsubs: (() => void)[] = [];

  constructor(
    mesh: Mesh<BufferGeometry, MeshSurface>,
    camera: Camera,
    domElement?: SculptSurface,
  ) {
    super();
    this.#mesh = mesh;
    mesh.syncResources();
    this.#native = new NativeSculptor(
      mesh.native as unknown as ConstructorParameters<typeof NativeSculptor>[0],
      camera.native,
    );
    this.#unsubs.push(
      this.#native.on("start", () => this.dispatchEvent({ type: "start" })),
      this.#native.on("change", () => this.dispatchEvent({ type: "change" })),
      this.#native.on("end", () => this.dispatchEvent({ type: "end" })),
    );
    if (domElement) this.connect(domElement);
  }

  get enabled(): boolean {
    return this.#native.enabled;
  }
  set enabled(value: boolean) {
    this.#native.enabled = value;
  }

  connect(domElement: SculptSurface): this {
    this.#native.connect(domElement);
    return this;
  }

  disconnect(): this {
    this.#native.disconnect();
    return this;
  }

  getTool(): SculptTool {
    return this.#native.tool;
  }
  setTool(tool: SculptTool): this {
    this.#native.tool = tool;
    return this;
  }

  getSize(): number {
    return this.#native.size;
  }
  setSize(size: number): this {
    this.#native.size = size;
    return this;
  }

  getStrength(): number {
    return this.#native.strength;
  }
  setStrength(strength: number): this {
    this.#native.strength = strength;
    return this;
  }

  getNegative(): boolean {
    return this.#native.negative;
  }
  setNegative(negative: boolean): this {
    this.#native.negative = negative;
    return this;
  }

  getDetail(): number {
    return this.#native.detail;
  }
  setDetail(detail: number): this {
    this.#native.detail = detail;
    return this;
  }

  isSculpting(): boolean {
    return this.#native.isSculpting;
  }

  hasHit(): boolean {
    return this.#native.hit !== null;
  }

  getHitPoint(target = new Vector3()): Vector3 | null {
    const hit = this.#native.hit;
    if (!hit) return null;
    return target.copy(hit.point);
  }

  getHitNormal(target = new Vector3()): Vector3 | null {
    const hit = this.#native.hit;
    if (!hit) return null;
    return target.copy(hit.normal);
  }

  getWorldRadius(): number {
    return this.#native.worldRadius;
  }

  getGeometry(): BufferGeometry {
    return new BufferGeometry(this.#native.getGeometry());
  }

  beginStroke(): this {
    this.#native.beginStroke();
    return this;
  }

  endStroke(): this {
    this.#native.endStroke();
    return this;
  }

  pickFromRay(ray: Ray, worldRadius = 0.25): boolean {
    return this.#native.pickFromRay(ray, worldRadius);
  }

  pickFromPointer(
    clientX: number,
    clientY: number,
    surface?: SculptSurface,
  ): boolean {
    if (!surface) return false;
    const rect = surface.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;
    const origin = new Vector3(ndcX, ndcY, 1);
    const dir = new Vector3(0, 0, -1);
    return this.#native.pickFromRay(new Ray(origin, dir), 0.25);
  }

  strokeFromRay(ray: Ray, worldRadius = 0.25): boolean {
    const applied = this.#native.strokeFromRay(ray, worldRadius);
    if (applied) {
      this.#mesh.geometry = this.getGeometry();
    }
    return applied;
  }

  dispose(): void {
    for (const unsub of this.#unsubs) unsub();
    this.#unsubs.length = 0;
    this.#native.dispose();
  }
}
