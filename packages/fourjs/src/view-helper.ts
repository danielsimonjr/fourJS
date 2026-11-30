import {
  cylinderGeometry,
  circleGeometry2D,
  planeGeometry,
} from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Matrix4, Quaternion, Vector3 } from "@fourjs/math";
import {
  Mesh,
  Texture,
  type Renderer,
  type RenderTarget,
} from "@fourjs/render";
import {
  Group,
  OrthographicCamera,
  resolveWorldTransform,
  resolveWorldTransforms,
  type Camera,
} from "@fourjs/scene";

const axes = {
  posX: new Vector3(1, 0, 0),
  posY: new Vector3(0, 1, 0),
  posZ: new Vector3(0, 0, 1),
  negX: new Vector3(-1, 0, 0),
  negY: new Vector3(0, -1, 0),
  negZ: new Vector3(0, 0, -1),
};
/** Axis endpoints exposed by the camera orientation widget. */
export type ViewDirection = keyof typeof axes;
type Surface = {
  getBoundingClientRect(): {
    left: number;
    top: number;
    width: number;
    height: number;
  };
};
const colors = {
  X: [1, 0.05780543, 0.13286832, 1],
  Y: [0.24620133, 1, 0.05780543, 1],
  Z: [0.05780543, 0.24620133, 1, 1],
} as const;
const up = axes.posY;
const size = 128;

interface LabelCanvas {
  width: number;
  height: number;
  getContext(kind: "2d"): {
    font: string;
    textAlign: string;
    fillStyle: unknown;
    fillText(text: string, x: number, y: number): void;
    getImageData(
      x: number,
      y: number,
      width: number,
      height: number,
    ): { data: Uint8ClampedArray };
  } | null;
}
function labelTexture(text: string, font: string, color: string): Texture {
  const host = globalThis as {
    OffscreenCanvas?: new (w: number, h: number) => LabelCanvas;
    document?: { createElement(tag: "canvas"): LabelCanvas };
  };
  const surface = host.OffscreenCanvas
    ? new host.OffscreenCanvas(64, 64)
    : host.document?.createElement("canvas");
  if (!surface) throw Error("View labels require a canvas.");
  surface.width = surface.height = 64;
  const ctx = surface.getContext("2d");
  if (!ctx) throw Error("View labels require a 2D canvas context.");
  ctx.font = font;
  ctx.textAlign = "center";
  ctx.fillStyle = color;
  ctx.fillText(text, 32, 41);
  const pixels = ctx.getImageData(0, 0, 64, 64).data,
    data = new Uint8Array(pixels.length);
  for (let y = 0; y < 64; y++)
    data.set(pixels.subarray(y * 256, (y + 1) * 256), (63 - y) * 256);
  return new Texture({ width: 64, height: 64, data, colorSpace: "srgb" });
}

/** A six-direction orientation overlay with click picking and animated world-space pivot orbits. */
export class ViewHelper {
  readonly center = new Vector3();
  readonly location: {
    top: number | null;
    left: number | null;
    right: number;
    bottom: number;
  } = { top: null, left: null, right: 0, bottom: 0 };
  readonly #root = new Group();
  readonly #eye = new OrthographicCamera({
    left: -2,
    right: 2,
    top: 2,
    bottom: -2,
    near: 0,
    far: 4,
  });
  readonly #disk = circleGeometry2D({ radius: 14 / 64 });
  readonly #quad = planeGeometry();
  readonly #shaft = cylinderGeometry({
    radius: 0.04,
    height: 0.8,
    radialSegments: 5,
  });
  readonly #handles: {
    direction: ViewDirection;
    disk: Mesh<UnlitMaterial>;
    bar?: Mesh<UnlitMaterial>;
    label?: Mesh<UnlitMaterial>;
    texture?: Texture;
  }[] = [];
  readonly #matrix = new Matrix4();
  readonly #rotation = new Quaternion();
  readonly #parentRotation = new Quaternion();
  readonly #orbit = new Quaternion();
  readonly #destination = new Quaternion();
  readonly #targetRotation = new Quaternion();
  readonly #point = new Vector3();
  readonly #scale = new Vector3();
  #font = "24px Arial";
  #labelColor = "#000000";
  #labelRadius = 14;
  #labels: readonly string[] = [];
  #radius = 0;
  #animating = false;
  #disposed = false;
  constructor(
    public camera: Camera,
    private readonly surface: Surface,
  ) {
    this.#eye.position.z = 2;
    for (const direction of Object.keys(axes) as ViewDirection[]) {
      const positive = direction.startsWith("pos"),
        axis = direction.slice(-1) as keyof typeof colors;
      const material = new UnlitMaterial({
        color: positive ? colors[axis] : [0, 0, 0, 0.2],
        transparent: true,
        depthTest: false,
        depthWrite: false,
      });
      const disk = new Mesh(this.#disk, material);
      const bar = positive ? new Mesh(this.#shaft, material) : undefined;
      this.#root.add(disk);
      if (bar) this.#root.add(bar);
      this.#handles.push({ direction, disk, bar });
    }
  }
  /** True while the camera is travelling to the selected view. */
  get animating(): boolean {
    return this.#animating;
  }
  /** Set optional text for the positive X, Y and Z endpoints. Empty text clears a label. */
  setLabels(x = "", y = "", z = ""): void {
    this.#labels = [x, y, z];
    this.#refreshLabels();
  }
  /** Set the CSS font and color and the positive endpoint radius in 64-pixel sprite units. */
  setLabelStyle(font = "24px Arial", color = "#000000", radius = 14): void {
    if (!Number.isFinite(radius) || radius < 0)
      throw RangeError("Label radius must be finite and nonnegative.");
    this.#font = font;
    this.#labelColor = color;
    this.#labelRadius = radius;
    this.#refreshLabels();
  }
  #refreshLabels(): void {
    for (const [i, h] of this.#handles.entries()) {
      if (!h.bar) continue;
      h.disk.scale.setScalar(this.#labelRadius / 14);
      const text = this.#labels[i];
      const texture = text
        ? labelTexture(text, this.#font, this.#labelColor)
        : undefined;
      h.texture?.dispose();
      h.texture = texture;
      if (texture) {
        if (!h.label) {
          h.label = new Mesh(
            this.#quad,
            new UnlitMaterial({
              transparent: true,
              depthTest: false,
              depthWrite: false,
            }),
          );
          this.#root.add(h.label);
        }
        h.label.material.map = texture;
      } else if (h.label) {
        this.#root.remove(h.label);
        h.label.material.dispose();
        h.label = undefined;
      }
    }
  }
  #layout() {
    const bounds = this.surface.getBoundingClientRect(),
      l = this.location;
    return {
      bounds,
      x: l.left ?? bounds.width - size - l.right,
      top: l.top ?? bounds.height - size - l.bottom,
    };
  }
  #orient() {
    this.camera
      .getViewWorldMatrix(this.#matrix)
      .decompose(this.#point, this.#rotation, this.#scale);
    this.#rotation.invert();
    for (const { direction, disk, bar, label } of this.#handles) {
      disk.position.copy(axes[direction]).applyQuaternion(this.#rotation);
      disk.renderOrder = 2 + disk.position.z;
      if (label) {
        label.position.copy(disk.position);
        label.renderOrder = disk.renderOrder + 1e-6;
      }
      if (bar) {
        bar.position.copy(disk.position).scale(0.4);
        bar.rotation.setFromUnitVectors(up, disk.position);
      }
    }
  }
  /** Draw over the existing scene color using a 128-CSS-pixel viewport. */
  render(
    renderer: Pick<Renderer, "render">,
    target: RenderTarget | null = null,
  ): void {
    if (this.#disposed) return;
    const { bounds, x, top } = this.#layout();
    if (bounds.width <= 0 || bounds.height <= 0) return;
    this.#orient();
    resolveWorldTransforms(this.#root);
    renderer.render(
      this.#root,
      [
        {
          id: "view-helper",
          camera: this.#eye,
          x: x / bounds.width,
          y: (bounds.height - top - size) / bounds.height,
          width: size / bounds.width,
          height: size / bounds.height,
          normalized: true,
        },
      ],
      undefined,
      target,
    );
  }
  /** Pick the nearest visible endpoint from client coordinates, starting an orbit on a hit. */
  handleClick(event: { clientX: number; clientY: number }): boolean {
    if (this.#disposed || this.#animating) return false;
    const { bounds, x, top } = this.#layout();
    if (bounds.width <= 0 || bounds.height <= 0) return false;
    const u = (event.clientX - bounds.left - x) / size,
      v = (event.clientY - bounds.top - top) / size;
    if (u < 0 || u > 1 || v < 0 || v > 1) return false;
    this.#orient();
    let selected: ViewDirection | undefined,
      nearest = -Infinity;
    for (const { direction, disk } of this.#handles) {
      const p = disk.position;
      // r187 raycasts the full camera-facing sprite quad, including its transparent rim.
      if (
        Math.abs((u - 0.5) * 4 - p.x) <= 0.5 &&
        Math.abs((0.5 - v) * 4 - p.y) <= 0.5 &&
        p.z > nearest
      ) {
        nearest = p.z;
        selected = direction;
      }
    }
    return selected !== undefined && this.orientTo(selected);
  }
  /** Start an orbit to an axis endpoint, preserving the distance to the current center. */
  orientTo(direction: ViewDirection): boolean {
    if (this.#disposed || this.#animating) return false;
    const axis = axes[direction],
      p = this.#point.setFromMatrixPosition(resolveWorldTransform(this.camera));
    this.#radius = p.distanceTo(this.center);
    this.#orbit.setFromRotationMatrix(this.#matrix.lookAt(p, this.center, up));
    this.#point.copy(axis).scale(this.#radius).add(this.center);
    this.#destination.setFromRotationMatrix(
      this.#matrix.lookAt(this.#point, this.center, up),
    );
    if (axis.y)
      this.#targetRotation.setFromAxisAngle(axes.posX, (-axis.y * Math.PI) / 2);
    else this.#targetRotation.setFromAxisAngle(up, Math.atan2(axis.x, axis.z));
    this.#animating = true;
    return true;
  }
  /** Advance the orbit by elapsed seconds at one full turn per second. */
  update(delta: number): void {
    if (!this.#animating) return;
    if (!Number.isFinite(delta) || delta < 0)
      throw RangeError("Elapsed seconds must be finite and nonnegative.");
    const step = delta * 2 * Math.PI;
    this.#orbit.rotateTowards(this.#destination, step);
    this.camera
      .getViewWorldMatrix(this.#matrix)
      .decompose(this.#point, this.#rotation, this.#scale);
    this.#rotation.rotateTowards(this.#targetRotation, step);
    this.#animating =
      this.#orbit.angleTo(this.#destination) > 1e-7 ||
      this.#rotation.angleTo(this.#targetRotation) > 1e-7;
    this.#point
      .copy(axes.posZ)
      .applyQuaternion(this.#orbit)
      .scale(this.#radius)
      .add(this.center);
    const parent = this.camera.parent;
    if (parent) {
      const world = resolveWorldTransform(parent);
      this.#point.applyMatrix4(this.#matrix.copy(world).invert());
      const parentRotation = this.#parentRotation.setFromRotationMatrix(
        this.#matrix.extractRotation(world),
      );
      this.#rotation.premultiply(parentRotation.invert());
    }
    this.camera.position.copy(this.#point);
    this.camera.rotation.copy(this.#rotation);
  }
  /** Release all widget-owned materials and geometry and end any active orbit. */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#animating = false;
    for (const h of this.#handles) {
      h.disk.material.dispose();
      h.texture?.dispose();
      h.label?.material.dispose();
    }
    this.#quad.dispose();
    this.#disk.dispose();
    this.#shaft.dispose();
    this.#root.remove(...this.#root.children);
    this.#handles.length = 0;
  }
}
