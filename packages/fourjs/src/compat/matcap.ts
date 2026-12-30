import { createMatcapMaterial } from "@fourjs/materials";
import { Color, type ColorRepresentation } from "./basic.js";
import {
  NormalMappedMaterial,
  TextureBinding,
  surfaceScalar,
  flag,
  alphaThreshold,
  type MeshNormalMaterialParameters,
} from "./surface-materials.js";
import type { Texture } from "./texture.js";

/** Captured lighting and optional albedo, vertex tint and coverage maps. */
export interface MeshMatcapMaterialParameters extends MeshNormalMaterialParameters {
  color?: ColorRepresentation;
  matcap?: Texture | null;
  map?: Texture | null;
  alphaMap?: Texture | null;
  alphaTest?: number;
  alphaHash?: boolean;
  vertexColors?: boolean;
}

/** Shade from a camera-space normal lookup or a grey gradient without scene lights. */
export class MeshMatcapMaterial extends NormalMappedMaterial {
  override readonly type = "MeshMatcapMaterial";
  readonly isMeshMatcapMaterial = true;
  readonly color = new Color(0xffffff);
  readonly #tint: [number, number, number, number] = [1, 1, 1, 1];
  readonly #capture = new TextureBinding("matcap");
  readonly #albedo = new TextureBinding("map");
  readonly #alpha = new TextureBinding("alphaMap");
  #test = 0;
  #hash = false;
  #vertices = false;

  constructor(options: MeshMatcapMaterialParameters = {}) {
    super();
    this.maps.push(this.#capture, this.#albedo, this.#alpha);
    this.setValues(options);
  }
  get matcap() {
    return this.#capture.value;
  }
  set matcap(value: Texture | null) {
    this.#capture.value = value;
  }
  get map() {
    return this.#albedo.value;
  }
  set map(value: Texture | null) {
    this.#albedo.value = value;
  }
  get alphaMap() {
    return this.#alpha.value;
  }
  set alphaMap(value: Texture | null) {
    this.#alpha.value = value;
  }
  get alphaTest() {
    return this.#test;
  }
  set alphaTest(value: number) {
    const next = alphaThreshold(value);
    this.rebuild ||= this.#test !== next;
    this.#test = next;
  }
  get alphaHash() {
    return this.#hash;
  }
  set alphaHash(value: boolean) {
    const next = flag(value);
    this.rebuild ||= this.#hash !== next;
    this.#hash = next;
  }
  get vertexColors() {
    return this.#vertices;
  }
  set vertexColors(value: boolean) {
    const next = flag(value);
    this.rebuild ||= this.#vertices !== next;
    this.#vertices = next;
  }
  override setValues(options: MeshMatcapMaterialParameters) {
    super.setValues(options);
    if (options.color !== undefined) this.color.set(options.color);
    if (options.matcap !== undefined) this.matcap = options.matcap;
    if (options.map !== undefined) this.map = options.map;
    if (options.alphaMap !== undefined) this.alphaMap = options.alphaMap;
    if (options.alphaTest !== undefined) this.alphaTest = options.alphaTest;
    if (options.alphaHash !== undefined) this.alphaHash = options.alphaHash;
    if (options.vertexColors !== undefined)
      this.vertexColors = options.vertexColors;
  }
  protected override build() {
    return createMatcapMaterial({
      ...this.graphOptions(),
      ...this.normalInputs(),
      vertexColors: this.#vertices,
      color: this.#tint,
      matcap: this.#capture.native,
      map: this.#albedo.native,
      mapTransform: this.#albedo.transform,
      alphaMap: this.#alpha.native,
      alphaMapTransform: this.#alpha.transform,
      alphaCutoff: this.#test,
      alphaHash: this.#hash,
    });
  }
  override get native() {
    this.#tint[0] = surfaceScalar(this.color.r);
    this.#tint[1] = surfaceScalar(this.color.g);
    this.#tint[2] = surfaceScalar(this.color.b);
    const graph = super.native;
    graph.setUniform("tint", this.#tint);
    return graph;
  }
  override clone() {
    return new MeshMatcapMaterial(this);
  }
  override toJSON(meta?: unknown): Record<string, unknown> {
    return {
      ...super.toJSON(meta),
      color: this.color.getHex(),
      vertexColors: this.#vertices,
      alphaTest: this.#test,
      alphaHash: this.#hash,
    };
  }
}
