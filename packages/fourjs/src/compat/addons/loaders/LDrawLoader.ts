import {
  createLdrawLoader,
  textLoader,
  type AssetLoadOptions,
  type AssetManager,
} from "@fourjs/assets";
import { instantiateLdraw } from "../../../ldraw.js";
import { Color } from "../../basic.js";
import { reportLoadFailure } from "../../console.js";
import type { LoadingManager } from "../../loading-manager.js";
import type { Material } from "../../material.js";
import { Mesh } from "../../mesh.js";
import type { Group, Object3D } from "../../object3d.js";
import { LineBasicMaterial } from "../../primitive-materials.js";
import { MeshStandardMaterial } from "../../standard.js";
import { ModelLoader } from "./geometry-loader.js";
import { convertNativeScene, disposeCompatTree } from "./native-scene.js";

function lookupMethod(target: object, key: string): unknown {
  let current: object | null = target;
  while (current !== null) {
    if (Object.prototype.hasOwnProperty.call(current, key)) {
      const descriptor = Object.getOwnPropertyDescriptor(current, key);
      if (!descriptor) return undefined;
      if (typeof descriptor.get === "function") {
        const got: unknown = descriptor.get.call(target);
        return got;
      }
      const stored: unknown = descriptor.value;
      return stored;
    }
    const next: unknown = Object.getPrototypeOf(current);
    current = next !== null && typeof next === "object" ? next : null;
  }
  return undefined;
}

function stringifyUnknown(value: unknown): string {
  if (value === null) return "null";
  if (value === undefined) return "undefined";
  switch (typeof value) {
    case "string":
      return value;
    case "number":
    case "boolean":
    case "bigint":
    case "symbol":
      return String(value);
    case "function": {
      return Function.prototype.toString.call(value);
    }
    case "object": {
      const toString = lookupMethod(value, "toString");
      if (
        typeof toString === "function" &&
        toString !== Object.prototype.toString
      ) {
        const text: unknown = Function.prototype.call.call(toString, value);
        if (typeof text === "string") return text;
      }
      const valueOf = lookupMethod(value, "valueOf");
      if (
        typeof valueOf === "function" &&
        valueOf !== Object.prototype.valueOf
      ) {
        const primitive: unknown = Function.prototype.call.call(valueOf, value);
        if (
          primitive !== value &&
          (primitive === null || typeof primitive !== "object")
        ) {
          return stringifyUnknown(primitive);
        }
      }
      return Object.prototype.toString.call(value);
    }
    default:
      return "";
  }
}

const DEFAULT_LDRAW_COLORS = [
  "0 !COLOUR Main_Colour CODE 16 VALUE #7F7F7F EDGE #333333",
  "0 !COLOUR Edge_Colour CODE 24 VALUE #333333 EDGE #333333",
  "0 !COLOUR Black CODE 0 VALUE #05131D EDGE #595959",
  "0 !COLOUR Blue CODE 1 VALUE #0055BF EDGE #333333",
  "0 !COLOUR Green CODE 2 VALUE #237841 EDGE #333333",
  "0 !COLOUR Red CODE 4 VALUE #C91A09 EDGE #333333",
  "0 !COLOUR Yellow CODE 14 VALUE #F2CD37 EDGE #333333",
  "0 !COLOUR White CODE 15 VALUE #FFFFFF EDGE #333333",
];

/** Load LDraw `.ldr`/`.mpd`/`.dat` assemblies backed by native createLdrawLoader and instantiateLdraw. */
export class LDrawLoader extends ModelLoader<Group> {
  static readonly FILE_LOCATION_TRY_PARTS = 0;
  static readonly FILE_LOCATION_TRY_P = 1;
  static readonly FILE_LOCATION_TRY_MODELS = 2;
  static readonly FILE_LOCATION_AS_IS = 3;

  partsLibraryPath = "";
  fileMap: Record<string, string> = {};
  materials: Material[] = [];
  smoothNormals = true;
  separateObjects = false;

  readonly #materialsByCode = new Map<string, Material>();
  readonly #colorDirectives: string[] = [];
  #conditionalLineMaterial: LineBasicMaterial | null = null;

  constructor(manager?: LoadingManager) {
    super(manager);
    this.addDefaultMaterials();
  }

  protected override discard(model: Group): void {
    disposeCompatTree(model);
  }

  setPartsLibraryPath(path: string): this {
    this.partsLibraryPath = path;
    return this;
  }

  setFileMap(fileMap: Record<string, string>): this {
    this.fileMap = { ...fileMap };
    return this;
  }

  setConditionalLineMaterial(material: LineBasicMaterial): this {
    this.#conditionalLineMaterial = material;
    return this;
  }

  clearMaterials(): this {
    this.materials = [];
    this.#materialsByCode.clear();
    this.#colorDirectives.length = 0;
    return this;
  }

  addMaterial(material: Material): this {
    const rawCode: unknown = material.userData.code ?? this.materials.length;
    const code =
      typeof rawCode === "string"
        ? rawCode
        : typeof rawCode === "number" ||
            typeof rawCode === "boolean" ||
            typeof rawCode === "bigint"
          ? String(rawCode)
          : rawCode === null || rawCode === undefined
            ? String(this.materials.length)
            : stringifyUnknown(rawCode);
    if (!this.#materialsByCode.has(code)) {
      this.materials.push(material);
    }
    this.#materialsByCode.set(code, material);
    return this;
  }

  addMaterials(materials: readonly Material[]): this {
    for (const material of materials) this.addMaterial(material);
    return this;
  }

  setMaterials(materials: readonly Material[]): this {
    this.clearMaterials();
    return this.addMaterials(materials);
  }

  addDefaultMaterials(): this {
    for (const line of DEFAULT_LDRAW_COLORS) {
      this.parseColorMetaDirective(line);
    }
    return this;
  }

  getMaterial(colorCode: string | number): Material | null {
    return this.#materialsByCode.get(String(colorCode)) ?? null;
  }

  getMainMaterial(): Material {
    return (
      this.getMaterial("16") ??
      new MeshStandardMaterial({ color: new Color(0.5, 0.5, 0.5) })
    );
  }

  getMainEdgeMaterial(): Material {
    return (
      this.#conditionalLineMaterial ??
      this.getMaterial("24") ??
      new LineBasicMaterial({ color: new Color(0.2, 0.2, 0.2) })
    );
  }

  parseColorMetaDirective(line: string): Material | null {
    const trimmed = line.trim();
    const match =
      /^0\s+!COLOUR\s+(\S+)\s+CODE\s+(\S+)\s+VALUE\s+#([0-9a-fA-F]{6})(?:\s+EDGE\s+#?([0-9a-fA-F]{6}|\d+))?(?:.*\bALPHA\s+(\d+))?/i.exec(
        trimmed,
      );
    if (!match) return null;
    const [, name, code, hexValue, , alphaStr] = match;
    const alpha = alphaStr
      ? Math.max(0, Math.min(255, Number(alphaStr))) / 255
      : 1;
    const material = new MeshStandardMaterial({
      color: new Color(Number.parseInt(hexValue, 16)),
      opacity: alpha,
      transparent: alpha < 1,
      roughness: 0.4,
      metalness: /\bCHROME\b/i.test(trimmed)
        ? 1
        : /\bMETAL\b/i.test(trimmed)
          ? 0.85
          : 0,
    });
    material.name = name;
    material.userData.code = code;
    this.#colorDirectives.push(trimmed);
    this.addMaterial(material);
    return material;
  }

  async preloadMaterials(url: string): Promise<void> {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Failed to preload LDraw materials from ${url}.`);
    }
    const text = await response.text();
    for (const line of text.split(/\r?\n/)) {
      if (/^0\s+!COLOUR\b/i.test(line.trim())) {
        this.parseColorMetaDirective(line);
      }
    }
  }

  applyMaterialsToMesh(
    group: Object3D,
    parentColorCode: string | number,
    materialHierarchy?: Map<string, Material>,
  ): void {
    const fallback =
      materialHierarchy?.get(String(parentColorCode)) ??
      this.getMaterial(parentColorCode) ??
      this.getMainMaterial();
    group.traverse((child) => {
      if (child instanceof Mesh && !child.material) {
        child.material = fallback;
      }
    });
  }

  computeBuildingSteps(model: Object3D): void {
    let maxStep = 0;
    model.traverse((child) => {
      const step =
        typeof child.userData.buildingStep === "number"
          ? child.userData.buildingStep
          : 0;
      if (step > maxStep) maxStep = step;
    });
    model.userData.numBuildingSteps = maxStep + 1;
  }

  async parseAsync(text: string, url = "model.mpd"): Promise<Group> {
    const colors =
      this.#colorDirectives.length > 0
        ? this.#colorDirectives.join("\n")
        : undefined;
    const loader = createLdrawLoader({ colors });
    const asset = await loader.load(new Response(text), url);
    const instance = instantiateLdraw(asset);
    try {
      const group = convertNativeScene(instance.scene);
      group.userData.files = [...asset.files];
      this.computeBuildingSteps(group);
      return group;
    } finally {
      instance.dispose();
    }
  }

  parse(
    text: string,
    onLoad?: (group: Group) => void,
    onError: (error: unknown) => void = reportLoadFailure,
  ): void {
    void this.parseAsync(text).then((group) => {
      if (onLoad) onLoad(group);
      else disposeCompatTree(group);
    }, onError);
  }

  protected override async fetchAndParse(
    url: string,
    assets: AssetManager<AbortSignal>,
    options: AssetLoadOptions,
  ): Promise<Group> {
    const text = await assets.load(url, textLoader, options);
    return this.parseAsync(text, url);
  }
}
