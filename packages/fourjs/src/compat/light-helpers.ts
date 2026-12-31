import { BufferGeometry as NativeGeometry } from "@fourjs/geometry";
import { hemisphereLines } from "../hemisphere-light-helper.js";
import { spotlightWireCone } from "../spot-light-helper.js";
import { type ColorRepresentation, MeshBasicMaterial } from "./basic.js";
import {
  BufferGeometry,
  BufferAttribute,
  OctahedronGeometry,
} from "./geometry.js";
import { CompoundHelper, copyPart, copyTint, follow } from "./helper-parts.js";
import type {
  DirectionalLight,
  HemisphereLight,
  PointLight,
  SpotLight,
} from "./lights.js";
import { Vector3 } from "./math.js";
import { Mesh } from "./mesh.js";
import { LineBasicMaterial } from "./primitive-materials.js";
import { Line, LineSegments } from "./primitives.js";

abstract class LightMarker<
  T extends DirectionalLight | SpotLight | HemisphereLight,
> extends CompoundHelper {
  constructor(
    public light: T,
    public color?: ColorRepresentation,
  ) {
    super();
  }
  override updateWorldMatrix(
    parents: boolean,
    children: boolean,
    force = false,
  ): void {
    follow(this, this.light);
    super.updateWorldMatrix(parents, children, force);
  }
  override copy(source: LightMarker<T>, recursive = true): this {
    this.light = source.light;
    this.color = copyTint(source.color);
    return super.copy(source, recursive);
  }
}

/** A square directional emitter and an axis ending at the light's current target. */
export class DirectionalLightHelper extends LightMarker<DirectionalLight> {
  override type = "DirectionalLightHelper";
  readonly lightPlane: Line;
  readonly targetLine: Line;
  readonly #target = new Vector3();
  readonly #origin = new Vector3();
  constructor(light: DirectionalLight, size = 1, color?: ColorRepresentation) {
    if (!Number.isFinite(size) || size < 0)
      throw new RangeError(
        "Directional helper size must be finite and nonnegative.",
      );
    super(light, color);
    const material = new LineBasicMaterial();
    this.lightPlane = this.own(
      new Line(
        new BufferGeometry().setFromPoints([
          new Vector3(-size, size, 0),
          new Vector3(size, size, 0),
          new Vector3(size, -size, 0),
          new Vector3(-size, -size, 0),
          new Vector3(-size, size, 0),
        ]),
        material,
      ),
    );
    this.targetLine = this.own(
      new Line(
        new BufferGeometry().setFromPoints([
          new Vector3(),
          new Vector3(0, 0, 1),
        ]),
        material,
      ),
    );
    this.update();
  }
  /** Refresh direction, target distance and emitter tint after a light edit. */
  update(): void {
    follow(this, this.light);
    this.light.target.getWorldPosition(this.#target);
    this.light.getWorldPosition(this.#origin);
    this.targetLine.lookAt(this.#target);
    this.lightPlane.quaternion.copy(this.targetLine.quaternion);
    this.targetLine.scale.z = this.#origin.distanceTo(this.#target);
    this.lightPlane.material.color.set(this.color ?? this.light.color);
    this.targetLine.material.color.copy(this.lightPlane.material.color);
  }
  override clone(recursive = true): this {
    return new DirectionalLightHelper(this.light).copy(this, recursive) as this;
  }
}

/** A spotlight's cone, including the axis, four cardinal rays and a 32-segment rim. */
export class SpotLightHelper extends LightMarker<SpotLight> {
  override type = "SpotLightHelper";
  readonly cone: LineSegments;
  readonly #target = new Vector3();
  constructor(light: SpotLight, color?: ColorRepresentation) {
    super(light, color);
    const cone = spotlightWireCone();
    this.cone = this.own(
      new LineSegments(new BufferGeometry(cone.toNonIndexed())),
    );
    cone.dispose();
    this.update();
  }
  /** Refit the wire cone after changing target, angle, range or color. */
  update(): void {
    follow(this, this.light);
    const length = this.light.distance || 1000;
    const radius = length * Math.tan(this.light.angle);
    this.cone.scale.set(radius, radius, length);
    this.cone.lookAt(this.light.target.getWorldPosition(this.#target));
    this.cone.material.color.set(this.color ?? this.light.color);
  }
  override clone(recursive = true): this {
    return new SpotLightHelper(this.light).copy(this, recursive) as this;
  }
}

/** A fixed-radius wireframe point emitter that inherits the light's full world transform. */
export class PointLightHelper extends Mesh {
  override type = "PointLightHelper";
  constructor(
    public light: PointLight,
    sphereSize = 1,
    public color?: ColorRepresentation,
  ) {
    super(
      new OctahedronGeometry(sphereSize),
      new MeshBasicMaterial({ wireframe: true }),
    );
    this.update();
    this.syncResources();
  }
  /** Refresh world pose and tint. The marker size is independent of light range. */
  update(): void {
    follow(this, this.light);
    this.material.color.set(this.color ?? this.light.color);
  }
  override updateWorldMatrix(
    parents: boolean,
    children: boolean,
    force = false,
  ): void {
    follow(this, this.light);
    super.updateWorldMatrix(parents, children, force);
  }
  override copy(source: PointLightHelper, recursive = true): this {
    this.light = source.light;
    this.color = copyTint(source.color);
    copyPart(this, source, recursive);
    return this;
  }
  override clone(recursive = true): this {
    return new PointLightHelper(this.light).copy(this, recursive) as this;
  }
  override dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.native.dispose();
    super.dispose();
  }
}

// Welding a triangle wireframe would discard the different sky and ground
// colors at the equator. The native marker retains both copies of those edges.
class HemisphereSurface extends BufferGeometry {
  readonly #lines: NativeGeometry;
  #version = -1;
  constructor(size = 1) {
    const lines = hemisphereLines(size);
    super(new NativeGeometry({ positions: lines.positions }));
    this.#lines = lines;
    this.setAttribute(
      "color",
      new BufferAttribute(new Float32Array(lines.positions.length), 3),
    );
  }
  override wireframe() {
    const source = this.native;
    if (
      this.#version !== source.version ||
      this.#lines.positions !== source.positions
    ) {
      this.#lines.positions = source.positions;
      this.#lines.colors = source.colors;
      this.#lines.markDirty();
      this.#version = source.version;
    }
    return this.#lines;
  }
  override dispose(): void {
    this.#lines.dispose();
    super.dispose();
  }
}

/** Two-color octahedral marker oriented toward the world origin. */
export class HemisphereLightHelper extends LightMarker<HemisphereLight> {
  override type = "HemisphereLightHelper";
  readonly #marker: Mesh;
  readonly #origin = new Vector3();
  constructor(light: HemisphereLight, size = 1, color?: ColorRepresentation) {
    super(light, color);
    this.#marker = this.own(
      new Mesh(
        new HemisphereSurface(size),
        new MeshBasicMaterial({ wireframe: true }),
      ),
    );
    this.update();
  }
  /** Refresh the sky and ground palette, or replace both halves with a fixed color. */
  update(): void {
    follow(this, this.light);
    const marker = this.#marker;
    const color = marker.geometry.getAttribute("color");
    for (let i = 0; i < color.count; i++) {
      const tint =
        i < color.count / 2 ? this.light.color : this.light.groundColor;
      color.array.set(tint.native, 3 * i);
    }
    color.needsUpdate = true;
    marker.material.vertexColors = this.color === undefined;
    marker.material.color.set(this.color ?? 0xffffff);
    marker.lookAt(this.#origin);
    marker.syncResources();
  }
  override clone(recursive = true): this {
    return new HemisphereLightHelper(this.light).copy(this, recursive) as this;
  }
}
