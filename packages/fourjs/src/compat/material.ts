import {
  UnlitMaterial,
  type Material as NativeMaterial,
} from "@fourjs/materials";
import { EventDispatcher } from "./events.js";
import { materialResourceUuid } from "./material-id.js";

/** Numeric face selections accepted by the compatibility material. */
export const FrontSide = 0;
export const BackSide = 1;
export const DoubleSide = 2;
const sides = ["front", "back", "double"] as const;
type Side = typeof FrontSide | typeof BackSide | typeof DoubleSide;
const depths = [
  "never",
  "always",
  "less",
  "lequal",
  "equal",
  "gequal",
  "greater",
  "notequal",
] as const;

function face(index: Side) {
  if (!Number.isInteger(index) || !sides[index])
    throw new RangeError("Invalid material side.");
  return sides[index];
}

/** Render state shared by native surfaces and deferred node graphs. */
export type MaterialState = Pick<
  NativeMaterial,
  | "opacity"
  | "side"
  | "shadowSide"
  | "depthFunc"
  | "transparent"
  | "depthTest"
  | "depthWrite"
  | "colorWrite"
  | "visible"
  | "forceSinglePass"
  | "allowOverride"
  | "alphaToCoverage"
  | "polygonOffset"
>;

/** Editable draw options supported by the native renderer. */
export interface MaterialParameters extends Partial<
  Omit<MaterialState, "side" | "shadowSide" | "depthFunc" | "polygonOffset">
> {
  side?: Side;
  shadowSide?: Side | null;
  depthFunc?: number;
  wireframe?: boolean;
  polygonOffset?: boolean;
  polygonOffsetFactor?: number;
  polygonOffsetUnits?: number;
  name?: string;
  userData?: Record<string, unknown>;
}

let nextId = 0;

/** Shared material identity, native render state and disposal notifications. */
export class Material extends EventDispatcher {
  readonly isMaterial = true;
  readonly type: string = "Material";
  readonly id = nextId++;
  uuid = materialResourceUuid();
  name = "";
  userData: Record<string, unknown> = {};
  /** The compatibility mesh supplies wireframe geometry for this mode. */
  wireframe = false;
  version = 0;
  #factor = 0;
  #units = 0;
  protected nativeMaterial?: NativeMaterial;

  constructor(options?: MaterialParameters) {
    super();
    if (new.target === Material)
      this.nativeMaterial = new UnlitMaterial({ blendMode: "source-over" });
    if (options) {
      try {
        this.#apply(options, true);
      } catch (error) {
        this.nativeMaterial?.dispose();
        throw error;
      }
    }
  }
  /** A bare material supplies a white unlit surface. Derived materials bind their own pipelines. */
  get native(): NativeMaterial {
    return (this.nativeMaterial ??= new UnlitMaterial({
      blendMode: "source-over",
    }));
  }
  /** Node materials keep draw state independently until a graph is compiled. */
  protected get renderState(): MaterialState {
    return this.nativeMaterial ?? this.native;
  }
  /** Force invalidation of both the public revision and native caches. */
  set needsUpdate(value: boolean) {
    if (value === true) {
      this.version++;
      this.nativeMaterial?.markDirty();
    }
  }
  get opacity() {
    return this.renderState.opacity;
  }
  set opacity(value: number) {
    if (!Number.isFinite(value))
      throw new RangeError("Material opacity must be finite.");
    this.renderState.opacity = value;
  }
  get transparent() {
    return this.renderState.transparent;
  }
  set transparent(value: boolean) {
    this.renderState.transparent = value;
  }
  get depthTest() {
    return this.renderState.depthTest;
  }
  set depthTest(value: boolean) {
    this.renderState.depthTest = value;
  }
  get depthWrite() {
    return this.renderState.depthWrite;
  }
  set depthWrite(value: boolean) {
    this.renderState.depthWrite = value;
  }
  get colorWrite() {
    return this.renderState.colorWrite;
  }
  set colorWrite(value: boolean) {
    this.renderState.colorWrite = value;
  }
  get visible() {
    return this.renderState.visible;
  }
  set visible(value: boolean) {
    this.renderState.visible = value;
  }
  get forceSinglePass() {
    return this.renderState.forceSinglePass;
  }
  set forceSinglePass(value: boolean) {
    this.renderState.forceSinglePass = value;
  }
  get allowOverride() {
    return this.renderState.allowOverride;
  }
  set allowOverride(value: boolean) {
    this.renderState.allowOverride = value;
  }
  get alphaToCoverage() {
    return this.renderState.alphaToCoverage;
  }
  set alphaToCoverage(value: boolean) {
    this.renderState.alphaToCoverage = value;
  }
  get side(): Side {
    return sides.indexOf(this.renderState.side) as Side;
  }
  set side(value: Side) {
    this.renderState.side = face(value);
  }
  get shadowSide(): Side | null {
    const value = this.renderState.shadowSide;
    return value === null ? null : (sides.indexOf(value) as Side);
  }
  set shadowSide(value: Side | null) {
    this.renderState.shadowSide = value === null ? null : face(value);
  }
  get depthFunc(): number {
    return depths.indexOf(this.renderState.depthFunc);
  }
  set depthFunc(value: number) {
    if (!Number.isInteger(value) || !depths[value])
      throw new RangeError("Invalid material depth comparison.");
    this.renderState.depthFunc = depths[value];
  }
  get polygonOffset() {
    return this.renderState.polygonOffset !== undefined;
  }
  set polygonOffset(enabled: boolean) {
    this.renderState.polygonOffset = enabled
      ? { factor: this.#factor, units: this.#units }
      : undefined;
  }
  get polygonOffsetFactor() {
    return this.#factor;
  }
  set polygonOffsetFactor(value: number) {
    if (!Number.isFinite(value) || !Number.isFinite(Math.fround(value)))
      throw new RangeError("Expected a finite polygon offset factor.");
    this.#factor = value;
    if (this.polygonOffset) this.polygonOffset = true;
  }
  get polygonOffsetUnits() {
    return this.#units;
  }
  set polygonOffsetUnits(value: number) {
    if ((value | 0) !== value)
      throw new RangeError("Expected signed 32-bit polygon offset units.");
    this.#units = value;
    if (this.polygonOffset) this.polygonOffset = true;
  }
  #apply(options: MaterialParameters, copyUserData: boolean) {
    if (options.opacity !== undefined) this.opacity = options.opacity;
    if (options.side !== undefined) this.side = options.side;
    if (options.shadowSide !== undefined) this.shadowSide = options.shadowSide;
    if (options.depthFunc !== undefined) this.depthFunc = options.depthFunc;
    if (options.polygonOffsetFactor !== undefined)
      this.polygonOffsetFactor = options.polygonOffsetFactor;
    if (options.polygonOffsetUnits !== undefined)
      this.polygonOffsetUnits = options.polygonOffsetUnits;
    if (options.name !== undefined) {
      if (typeof options.name !== "string")
        throw new TypeError("Expected a material name.");
      this.name = options.name;
    }
    if (copyUserData && options.userData !== undefined) {
      if (
        !options.userData ||
        typeof options.userData !== "object" ||
        Array.isArray(options.userData)
      )
        throw new TypeError("Expected a material user data object.");
      this.userData = structuredClone(options.userData);
    }
    for (const field of [
      "transparent",
      "wireframe",
      "depthTest",
      "depthWrite",
      "colorWrite",
      "visible",
      "forceSinglePass",
      "allowOverride",
      "alphaToCoverage",
      "polygonOffset",
    ] as const) {
      const value = options[field];
      if (value === undefined) continue;
      if (typeof value !== "boolean")
        throw new TypeError("Expected a boolean for " + field);
      this[field] = value;
    }
  }
  /** Apply only recognized draw settings. Resource identity and methods cannot be overwritten. */
  setValues(options: MaterialParameters, copyUserData = true): void {
    this.#apply(options, copyUserData);
  }
  /** Copy authored state without copying listeners, UUIDs or native resources. */
  copy(source: Material): this {
    this.setValues(source);
    return this;
  }
  /** Construct an independent view and native surface. */
  clone(): Material {
    const Constructor = this.constructor as new () => Material;
    const copy = new Constructor();
    try {
      return copy.copy(this);
    } catch (error) {
      copy.dispose();
      throw error;
    }
  }
  /** Serialize render state. Subclasses append their native surface options. */
  toJSON(_meta?: unknown): Record<string, unknown> {
    return {
      metadata: {
        version: 4.7,
        type: "Material",
        generator: "Material.toJSON",
      },
      uuid: this.uuid,
      type: this.type,
      name: this.name,
      opacity: this.opacity,
      side: this.side,
      shadowSide: this.shadowSide,
      transparent: this.transparent,
      depthWrite: this.depthWrite,
      depthTest: this.depthTest,
      depthFunc: this.depthFunc,
      colorWrite: this.colorWrite,
      visible: this.visible,
      ...(this.wireframe && { wireframe: true }),
      forceSinglePass: this.forceSinglePass,
      allowOverride: this.allowOverride,
      alphaToCoverage: this.alphaToCoverage,
      polygonOffset: this.polygonOffset,
      polygonOffsetFactor: this.polygonOffsetFactor,
      polygonOffsetUnits: this.polygonOffsetUnits,
      ...(Object.keys(this.userData).length && { userData: this.userData }),
      // Emit fixed state for r187 options without a mutable facade setting.
      blending: 1,
      blendSrc: 204,
      blendDst: 205,
      blendEquation: 100,
      blendSrcAlpha: null,
      blendDstAlpha: null,
      blendEquationAlpha: null,
      blendColor: 0,
      blendAlpha: 0,
      clipIntersection: false,
      clipShadows: false,
      stencilWriteMask: 255,
      stencilFunc: 519,
      stencilRef: 0,
      stencilFuncMask: 255,
      stencilFail: 7680,
      stencilZFail: 7680,
      stencilZPass: 7680,
      stencilWrite: false,
      dithering: false,
      vertexColors: false,
      alphaTest: 0,
      alphaHash: false,
      premultipliedAlpha: false,
      toneMapped: true,
    };
  }
  /** Release the owned native material. Referenced textures retain their original owner. */
  dispose(): void {
    this.nativeMaterial?.dispose();
    this.dispatchEvent({ type: "dispose" });
  }
}
