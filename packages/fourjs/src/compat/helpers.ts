import {
  axesGeometry,
  BufferGeometry as NativeGeometry,
  gridGeometry,
  polarGridGeometry,
  setAxesColors,
} from "@fourjs/geometry";
import { placePlaneGuide, planeGuideGeometry } from "../plane-guide.js";
import { Color, type ColorRepresentation, MeshBasicMaterial } from "./basic.js";
import { BufferAttribute, BufferGeometry } from "./geometry.js";
import { Box3, Matrix4, Plane } from "./math.js";
import { Mesh } from "./mesh.js";
import { Object3D } from "./object3d.js";
import { LineBasicMaterial } from "./primitive-materials.js";
import { Line, LineSegments, Points } from "./primitives.js";

// Helpers own their generated buffers and materials, unlike ordinary lines
// whose inputs may be shared with the rest of the scene.
function copyPart(
  target: Line | Mesh,
  source: Line | Mesh,
  recursive: boolean,
) {
  Object3D.prototype.copy.call(target, source, recursive);
  target.geometry.copy(source.geometry);
  target.material.setValues(source.material);
  target.syncResources();
}

abstract class Outline extends LineSegments {
  constructor(geometry: BufferGeometry, material: LineBasicMaterial) {
    super(geometry, material);
    this.syncResources();
  }
  override copy(source: Outline, recursive = true): this {
    copyPart(this, source, recursive);
    return this;
  }
  override clone(recursive = true): this {
    const Constructor = this.constructor as new () => this;
    return new Constructor().copy(this, recursive);
  }
  override dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    super.dispose();
  }
}

function rgb(color: ColorRepresentation) {
  return new Color(color).native;
}

// Native vertex tint streams are RGBA. Keep the public RGB view editable and
// let BufferGeometry repack it for the renderer after a needsUpdate write.
function colored(source: NativeGeometry) {
  const values = new Float32Array(3 * source.vertexCount);
  const colors = source.colors!;
  for (let i = 0; i < source.vertexCount; i++) {
    values[3 * i] = colors[4 * i];
    values[3 * i + 1] = colors[4 * i + 1];
    values[3 * i + 2] = colors[4 * i + 2];
  }
  return new BufferGeometry(source).setAttribute(
    "color",
    new BufferAttribute(values, 3),
  );
}

/** Positive local axes with a separate gradient on each line. */
export class AxesHelper extends Outline {
  override type = "AxesHelper";
  constructor(size = 1) {
    super(
      colored(axesGeometry(size)),
      new LineBasicMaterial({ vertexColors: true }),
    );
  }
  /** Tint both ends of each axis without replacing the public color attribute. */
  setColors(
    x: ColorRepresentation,
    y: ColorRepresentation,
    z: ColorRepresentation,
  ): this {
    const source = setAxesColors(this.geometry.native, rgb(x), rgb(y), rgb(z));
    const color = this.geometry.getAttribute("color");
    for (let i = 0; i < 6; i++)
      color.array.set(source.colors!.subarray(4 * i, 4 * i + 3), 3 * i);
    color.needsUpdate = true;
    return this;
  }
}

/** Square XZ grid with distinct center lines for even subdivisions. */
export class GridHelper extends Outline {
  override type = "GridHelper";
  constructor(
    size = 10,
    divisions = 10,
    colorCenterLine: ColorRepresentation = 0x444444,
    colorGrid: ColorRepresentation = 0x888888,
  ) {
    super(
      colored(
        gridGeometry({
          size,
          divisions,
          centerColor: rgb(colorCenterLine),
          color: rgb(colorGrid),
        }),
      ),
      new LineBasicMaterial({ vertexColors: true }),
    );
  }
}

/** Concentric circles and optional radial spokes on the local XZ plane. */
export class PolarGridHelper extends Outline {
  override type = "PolarGridHelper";
  constructor(
    radius = 10,
    sectors = 16,
    rings = 8,
    divisions = 64,
    color1: ColorRepresentation = 0x444444,
    color2: ColorRepresentation = 0x888888,
  ) {
    const source = polarGridGeometry({
      radius,
      spokes: sectors,
      rings,
      segments: divisions,
      color: rgb(color2),
      alternateColor: rgb(color1),
    });
    // Native rings run from the inside out and begin on +X. Preserve the
    // public outside-in order and +Z starting point for vertex edits and picks.
    const p = source.positions,
      c = source.colors!;
    for (let i = 0; i < p.length; i += 3) {
      const x = p[i];
      p[i] = p[i + 2];
      p[i + 2] = x;
    }
    const width = divisions * 2;
    for (let ring = 0; ring < Math.floor(rings / 2); ring++) {
      const first = sectors * 2 + ring * width;
      const last = sectors * 2 + (rings - 1 - ring) * width;
      swapBlocks(p, 3 * first, 3 * last, 3 * width);
      swapBlocks(c, 4 * first, 4 * last, 4 * width);
    }
    super(colored(source), new LineBasicMaterial({ vertexColors: true }));
  }
}

function swapBlocks(array: Float32Array, a: number, b: number, count: number) {
  for (let i = 0; i < count; i++) {
    const value = array[a + i];
    array[a + i] = array[b + i];
    array[b + i] = value;
  }
}

// Trace the two XY rectangles, then join corresponding corners. A shared
// eight-vertex layout keeps edits and line indices stable across updates.
function boxOutline() {
  const front = [1, 1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1];
  const back = front.map((v, i) => (i % 3 === 2 ? -1 : v));
  const first = [0, 1, 1, 2, 2, 3, 3, 0];
  const second = first.map((i) => i + 4);
  const joins = [0, 4, 1, 5, 2, 6, 3, 7];
  const geometry = new BufferGeometry(
    new NativeGeometry({
      mode: "lines",
      positions: Float32Array.of(...front, ...back),
      indices: Uint16Array.of(...first, ...second, ...joins),
    }),
  );
  geometry.computeBoundingSphere();
  return geometry;
}

/** A unit outline translated and scaled to follow a mutable local box. */
export class Box3Helper extends Outline {
  override type = "Box3Helper";
  constructor(
    public box = new Box3(),
    color: ColorRepresentation = 0xffff00,
  ) {
    super(boxOutline(), new LineBasicMaterial({ color }));
    this.updateMatrix();
  }
  override updateMatrix(): void {
    const empty = this.box.isEmpty();
    this.geometry.setDrawRange(0, empty ? 0 : Infinity);
    if (!empty) {
      this.box.getCenter(this.position);
      this.box.getSize(this.scale).multiplyScalar(0.5);
    }
    super.updateMatrix();
  }
  override copy(source: Box3Helper, recursive = true): this {
    this.box = source.box;
    return super.copy(source, recursive);
  }
}

/** Outline the world bounds of an object and its descendants. Place outside the target subtree. */
export class BoxHelper extends Outline {
  override type = "BoxHelper";
  readonly #bounds = new Box3();
  constructor(
    public object?: Object3D,
    color: ColorRepresentation = 0xffff00,
  ) {
    super(boxOutline(), new LineBasicMaterial({ color }));
    this.matrixAutoUpdate = false;
    this.update();
  }
  /** Refresh after replacing buffers, editing transforms or changing the target hierarchy. */
  update(): void {
    const box = this.#bounds.makeEmpty();
    if (this.object) {
      this.object.updateWorldMatrix(true, true);
      this.object.traverse((node) => {
        if (
          node instanceof Mesh ||
          node instanceof Line ||
          node instanceof Points
        )
          node.syncResources();
      });
      box.setFromObject(this.object);
    }
    const empty = box.isEmpty();
    this.geometry.setDrawRange(0, empty ? 0 : Infinity);
    if (!empty) {
      const { min, max } = box;
      const position = this.geometry.getAttribute("position");
      for (let i = 0; i < 8; i++) {
        const corner = i % 4;
        position.setXYZ(
          i,
          corner === 1 || corner === 2 ? min.x : max.x,
          corner < 2 ? max.y : min.y,
          i < 4 ? max.z : min.z,
        );
      }
      position.needsUpdate = true;
      this.geometry.computeBoundingSphere();
    }
    this.syncResources();
  }
  /** Switch the live target and immediately rebuild the outline. */
  setFromObject(object: Object3D): this {
    this.object = object;
    this.update();
    return this;
  }
  override copy(source: BoxHelper, recursive = true): this {
    this.object = source.object;
    return super.copy(source, recursive);
  }
}

/** A mutable plane's local outline and translucent square face. */
export class PlaneHelper extends Line {
  override type = "PlaneHelper";
  readonly #basis = new Matrix4();
  readonly #face: Mesh;
  constructor(
    public plane = new Plane(),
    public size = 1,
    color: ColorRepresentation = 0xffff00,
  ) {
    super(
      new BufferGeometry(planeGuideGeometry("outline", true)),
      new LineBasicMaterial({ color }),
    );
    this.geometry.computeBoundingSphere();
    this.#face = new Mesh(
      new BufferGeometry(planeGuideGeometry("face", true)),
      new MeshBasicMaterial({
        color,
        opacity: 0.2,
        transparent: true,
        depthWrite: false,
      }),
    );
    this.#face.geometry.computeBoundingSphere();
    this.add(this.#face);
    this.updateMatrix();
    this.syncResources();
  }
  override updateMatrix(): void {
    placePlaneGuide(this.native, this.plane, this.size, this.#basis);
    super.updateMatrix();
  }
  override copy(source: PlaneHelper, recursive = true): this {
    // The built-in face is always present, even for a shallow clone.
    copyPart(this, source, false);
    this.plane = source.plane;
    this.size = source.size;
    copyPart(this.#face, source.#face, recursive);
    if (recursive)
      for (const child of source.children)
        if (child !== source.#face) this.add(child.clone());
    return this;
  }
  override clone(recursive = true): this {
    return new PlaneHelper().copy(this, recursive) as this;
  }
  override dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.#face.geometry.dispose();
    this.#face.material.dispose();
    this.#face.native.dispose();
    super.dispose();
  }
}
