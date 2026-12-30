import { reportLoadFailure } from "../../console.js";
import {
  createObjLoader,
  DEFAULT_MAXIMUM_BYTES,
  type AssetManager,
  type AssetLoadOptions,
  type ObjAsset,
} from "@fourjs/assets";
import { BufferGeometry as NativeGeometry } from "@fourjs/geometry";
import { Loader } from "../../file-loader.js";
import { Group } from "../../object3d.js";
import { Mesh } from "../../mesh.js";
import { LineSegments, Points } from "../../primitives.js";
import {
  LineBasicMaterial,
  PointsMaterial,
} from "../../primitive-materials.js";
import { MeshStandardMaterial } from "../../standard.js";
import { geometryWithRgb } from "./geometry-loader.js";
import type { MTLLoader } from "./MTLLoader.js";

type Library = ReturnType<MTLLoader["parse"]>;

class WavefrontGroup extends Group {
  materialLibraries: string[] = [];
}

// Keep separate native draws for each contiguous object, material and smoothing range.
function group(asset: ObjAsset, library: Library | null) {
  const root = new WavefrontGroup();
  root.materialLibraries = [...asset.materialLibraries];
  const count =
    asset.ranges.length +
    (asset.lines?.ranges.length ?? 0) +
    (asset.points?.ranges.length ?? 0);
  if (count > 10000) throw new RangeError("OBJ exceeds 10000 draw ranges.");
  const owned = new Set<{ dispose(): void }>();
  try {
    for (const data of [asset, asset.lines, asset.points]) {
      if (!data) continue;
      const mode = "mode" in data ? data.mode : "triangles";
      for (const range of data.ranges) {
        const start = range.firstVertex,
          end = start + range.vertexCount;
        const geometry = geometryWithRgb(
          new NativeGeometry({
            mode,
            positions: data.positions.subarray(start * 3, end * 3),
            normals:
              "normals" in data
                ? data.normals.subarray(start * 3, end * 3)
                : undefined,
            uvs:
              "uvs" in data
                ? data.uvs?.subarray(start * 2, end * 2)
                : undefined,
            colors: data.colors?.subarray(start * 4, end * 4),
          }),
        );
        owned.add(geometry);
        const name = range.material;
        const source =
          library && library.getIndex(name) !== undefined
            ? library.create(name)
            : undefined;
        const attributes = {
          name,
          color: source?.color,
          opacity: source?.opacity,
          transparent: source?.transparent,
          vertexColors: !!data.colors,
        };
        let child:
          LineSegments | Points | Mesh<typeof geometry, MeshStandardMaterial>;
        if (mode === "points") {
          const material = new PointsMaterial({
            ...attributes,
            size: 1,
            sizeAttenuation: false,
          });
          owned.add(material);
          child = new Points(geometry, material);
        } else if (mode === "lines") {
          const material = new LineBasicMaterial(attributes);
          owned.add(material);
          child = new LineSegments(geometry, material);
        } else {
          const material =
            source?.clone() ?? new MeshStandardMaterial({ name });
          owned.add(material);
          material.flatShading =
            range.smoothing === "off" || range.smoothing === "0";
          material.vertexColors = !!data.colors;
          child = new Mesh(geometry, material);
        }
        owned.add(child);
        child.name = range.objectName || range.groups[0] || "";
        child.userData = {
          groups: range.groups,
          smoothing: range.smoothing,
        };
        root.add(child);
      }
    }
    return root;
  } catch (error) {
    for (const resource of owned) resource.dispose();
    throw error;
  }
}

/** Load Wavefront triangles, connected line segments and points. Supply the MTL library explicitly. */
export class OBJLoader extends Loader<WavefrontGroup> {
  materials: Library | null = null;
  /** Dispose generated draws if the request is canceled just before delivery. */
  override load(
    url: string,
    onLoad?: (model: WavefrontGroup) => void,
    onProgress?: Parameters<Loader<WavefrontGroup>["load"]>[2],
    onError?: (error: unknown) => void,
  ): void {
    void this.request(
      url,
      onLoad,
      onProgress,
      onError ?? reportLoadFailure,
      undefined,
      (model) => {
        for (const child of model.children) {
          if (
            child instanceof Mesh ||
            child instanceof LineSegments ||
            child instanceof Points
          ) {
            const draw = child as Mesh | LineSegments | Points;
            draw.geometry.dispose();
            draw.material.dispose();
            child.dispose();
          }
        }
      },
    );
  }
  setMaterials(library: Library | null) {
    this.materials = library;
    return this;
  }
  parse(text: string) {
    if (text.length > DEFAULT_MAXIMUM_BYTES)
      throw new RangeError("OBJ exceeds input limit.");
    const data = createObjLoader().parse(new TextEncoder().encode(text).buffer);
    return group(data, this.materials);
  }
  protected override async fetchAndParse(
    url: string,
    assets: AssetManager<AbortSignal>,
    options: AssetLoadOptions,
  ) {
    const materials = this.materials;
    return group(await assets.load(url, createObjLoader(), options), materials);
  }
}
