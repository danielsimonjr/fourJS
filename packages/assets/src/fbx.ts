import { readBoundedBytes } from "./bounded-body.js";
import type { FbxTexture, FbxTextureSlot } from "./fbx-texture.js";
import type { FbxMorphChannel } from "./fbx-shape.js";
import {
  fbxLayerFields,
  FbxLayerBuilder,
  type FbxLayer,
  type FbxRenderGeometry,
} from "./fbx-layers.js";
import { FbxModelTable, type FbxModel } from "./fbx-model.js";
import { binaryFbxMeshes, isBinaryFbx } from "./fbx-binary.js";
import type { AssetLoader } from "./asset-manager.js";
import {
  meshLoaderSettings,
  type MeshLoaderOptions,
} from "./mesh-loader-support.js";
import { ModelBudget, modelError } from "./model-package.js";
import { splitMeshPolygon } from "./mesh-polygon.js";
import { quotedTextEnd } from "./quoted-text.js";

/** Indexed control-point geometry from an FBX mesh definition in object space. */
export interface FbxMesh {
  readonly id: string;
  readonly name: string;
  readonly mode: "triangles";
  readonly renderGeometry?: FbxRenderGeometry;
  readonly positions: Float32Array;
  readonly indices: Uint32Array;
}

/** Static mesh definitions and scene placements from an FBX 7 document. */
export interface FbxAsset {
  readonly animations?: readonly import("./fbx-animation.js").FbxAnimationStack[];
  readonly morphChannels?: ReadonlyMap<string, readonly FbxMorphChannel[]>;
  readonly meshes: readonly FbxMesh[];
  readonly textureBindings: ReadonlyMap<
    string,
    ReadonlyMap<FbxTextureSlot, FbxTexture>
  >;
  readonly skins?: ReadonlyMap<string, import("./fbx-skin.js").FbxSkin>;
  readonly bindPoses?: ReadonlyMap<string, Float64Array>;
  readonly models: readonly FbxModel[];
  readonly materials: ReadonlyMap<
    string,
    import("./fbx-material.js").FbxMaterial
  >;
}

/** One named FBX property list and its nested records. */
interface RecordNode {
  key: string;
  values: string[];
  children: RecordNode[];
}

/** Reports invalid FBX syntax and geometry before handing arrays to a renderer. */
function reject(message: string): never {
  return modelError("fbx", message);
}

/** Reads ASCII FBX records, including comma-continued arrays and quoted delimiters. */
function records(text: string, budget: ModelBudget): RecordNode[] {
  const roots: RecordNode[] = [];
  const stack = [roots];
  const pattern =
    /;[^\r\n]*|[ \t\uFEFF]+|\r\n|[\r\n]|[{}:,]|[^\s;{}:,"\uFEFF]+/gy;
  const delimiter = /[ \t]*:/y;
  let node: RecordNode | undefined;
  let continued = false;
  let offset = 0;
  while (offset < text.length) {
    let token: string;
    if (text.charCodeAt(offset) === 34) {
      // Embedded files are quoted strings of many megabytes.
      const end = quotedTextEnd(text, offset);
      if (end < 0) reject("Invalid FBX token.");
      token = text.slice(offset, end);
      pattern.lastIndex = end;
    } else token = pattern.exec(text)?.[0] ?? reject("Invalid FBX token.");
    offset = pattern.lastIndex;
    if (token.startsWith(";") || /^[ \t\uFEFF]/.test(token)) continue;
    if (token === "\n" || token === "\r" || token === "\r\n") {
      if (!continued) node = undefined;
    } else if (token === "}") {
      if (stack.length === 1) reject("Unmatched FBX closing brace.");
      stack.pop();
      node = undefined;
      continued = false;
    } else if (token === "{") {
      if (!node || stack.length > 128) reject("Invalid FBX nesting.");
      stack.push(node.children);
      node = undefined;
      continued = false;
    } else if (token === ",") {
      continued = true;
    } else if (!node) {
      delimiter.lastIndex = offset;
      if (!/^\w+$/.test(token) || !delimiter.test(text))
        reject("Expected FBX record name.");
      offset = delimiter.lastIndex;
      pattern.lastIndex = offset;
      budget.take(96);
      node = { key: token, values: [], children: [] };
      stack[stack.length - 1].push(node);
      continued = false;
    } else {
      if (token === ":") reject("Unexpected FBX colon.");
      budget.take(16 + token.length * 2);
      node.values.push(
        token.startsWith('"')
          ? token.slice(1, -1).replace(/\\(["\\])/g, "$1")
          : token,
      );
      continued = false;
    }
  }
  if (stack.length !== 1) reject("Unclosed FBX record.");
  return roots;
}

/** Checks an FBX counted array before converting its values to geometry. */
function array(node: RecordNode, key: string): string[] {
  const record = node.children.find((child) => child.key === key);
  const data = record?.children.find((child) => child.key === "a")?.values;
  if (!record || !data || record.values[0] !== "*" + String(data.length))
    reject("Invalid FBX " + key + " array count.");
  return data;
}

/** Triangulates the shared FBX control-point and polygon-index representation. */
function buildMesh(
  id: string,
  name: string,
  coords: readonly string[] | Float64Array,
  polygons: readonly string[] | Int32Array,
  budget: ModelBudget,
  layers: FbxLayer[],
): FbxMesh {
  if (coords.length % 3) reject("Invalid FBX vertex components.");
  budget.take(coords.length * 4);
  const positions = Float32Array.from(
    coords as ArrayLike<string | number>,
    (value) => {
      const number = Number(value);
      if (!Number.isFinite(Math.fround(number)) || value === "")
        reject("Invalid FBX coordinate.");
      return number;
    },
  );
  const indices: number[] = [];
  const face: number[] = [],
    drawFace: number[] = [];
  const attr = layers.length
    ? new FbxLayerBuilder(layers, positions, budget)
    : undefined;
  let poly = 0,
    corner = 0;
  for (const value of polygons) {
    const index = Number(value);
    const point = index < 0 ? -1 - index : index;
    if (
      value === "" ||
      !Number.isSafeInteger(point) ||
      point >= coords.length / 3
    )
      reject("Invalid FBX control point.");
    budget.take(8);
    face.push(point);
    if (attr) drawFace.push(attr.corner(point, poly, corner++));
    if (index >= 0) continue;
    if (face.length < 3) reject("Incomplete FBX polygon.");
    splitMeshPolygon(
      face,
      positions,
      (polygon) => {
        budget.take((polygon.length - 2) * 36);
        for (let i = 1; i + 1 < polygon.length; i++) {
          const a = polygon[0],
            b = polygon[i],
            c = polygon[i + 1];
          if (attr) {
            attr.triangle(a, b, c, poly);
            indices.push(
              attr.controlPoint(a),
              attr.controlPoint(b),
              attr.controlPoint(c),
            );
          } else indices.push(a, b, c);
        }
      },
      (n) => budget.take(n),
      reject,
      attr ? drawFace : face,
    );
    poly++;
    drawFace.length = 0;
    face.length = 0;
  }
  if (face.length) reject("Unterminated FBX polygon.");
  return {
    id,
    name,
    mode: "triangles",
    positions,
    indices: new Uint32Array(indices),
    renderGeometry: attr?.finish(),
  };
}

/** Loads mesh definitions, scene bindings and animation stacks from ASCII and binary FBX 7.x files. */
export function createFbxLoader(
  options: MeshLoaderOptions = {},
): AssetLoader<FbxAsset> {
  const settings = meshLoaderSettings(options, "FBX");
  return {
    name: "fbx",
    async load(response) {
      const bytes = await readBoundedBytes(
        response,
        settings.maximumBytes,
        () => reject("FBX exceeds maximumBytes."),
      );

      if (!settings.decode) reject("FBX requires a text decoder.");
      const budget = new ModelBudget(settings.maximumDecodedBytes, "FBX");
      const table = new FbxModelTable(budget);
      if (isBinaryFbx(bytes)) {
        const meshes = await binaryFbxMeshes(
          bytes,
          settings.decode,
          budget,
          buildMesh,
          table,
        );
        return {
          meshes,
          models: table.finish(meshes),
          animations: table.animations.finish(table.edges),
          skins: table.skins(meshes),
          bindPoses: table.deformations.poses,
          materials: table.materials,
          textureBindings: table.textures.finish(),
          morphChannels: table.shapes.resolve(meshes, table.edges),
        };
      }
      const roots = records(settings.decode(bytes), budget);
      const header = roots.find((node) => node.key === "FBXHeaderExtension");
      const version = Number(
        header?.children.find((node) => node.key === "FBXVersion")?.values[0],
      );
      if (!Number.isInteger(version) || version < 7000 || version >= 8000)
        reject("Expected ASCII FBX 7.x.");
      const objects =
        roots.find((node) => node.key === "Objects") ??
        reject("Missing FBX Objects.");
      const meshes: FbxMesh[] = [];
      for (const node of objects.children) {
        if (
          [
            "AnimationStack",
            "AnimationLayer",
            "AnimationCurveNode",
            "AnimationCurve",
          ].includes(node.key)
        ) {
          table.animations.resource(
            node.key,
            node.values,
            node.children.some((field) => field.key === "KeyTime")
              ? array(node, "KeyTime")
              : [],
            node.children.some((field) => field.key === "KeyValueFloat")
              ? array(node, "KeyValueFloat")
              : [],
          );
          continue;
        }
        if (node.key === "Pose" && node.values[2] === "BindPose") {
          for (const pose of node.children.filter(
            (n) => n.key === "PoseNode",
          )) {
            const id = pose.children.find((n) => n.key === "Node")?.values[0];
            if (!id) reject("Missing FBX bind pose node.");
            table.deformations.pose(id, array(pose, "Matrix"));
          }
        }
        if (
          node.key === "Deformer" &&
          ["Skin", "Cluster"].includes(node.values[2])
        ) {
          const fields = new Map<string, string[]>();
          // One pass per field name: resolving the array once for every child
          // record would rescan the whole deformer for each of them.
          for (const key of ["Indexes", "Weights", "TransformLink"])
            if (node.children.some((field) => field.key === key))
              fields.set(key, array(node, key));
          table.deformations.deformer(node.values[0], node.values[2], fields);
        }
        if (node.key === "Texture" || node.key === "Video") {
          const field = (key: string) =>
            node.children.find((n) => n.key === key)?.values[0];
          const props =
            node.children
              .find((n) => n.key === "Properties70")
              ?.children.filter((n) => n.key === "P")
              .map((n) => n.values) ?? [];
          table.textures.resource(
            node.key,
            node.values[0],
            field("RelativeFilename") ||
              field("FileName") ||
              field("Filename") ||
              "",
            props,
            field("Content"),
          );
        }
        if (node.key === "Model" || node.key === "Material") {
          const props =
            node.children
              .find((n) => n.key === "Properties70")
              ?.children.filter((n) => n.key === "P")
              .map((n) => n.values) ?? [];
          if (node.key === "Model") table.model(node.values, props);
          else
            table.material(
              node.values,
              node.children.find((n) => n.key === "ShadingModel")?.values[0] ??
                "phong",
              props,
            );
        }
        if (node.key === "Geometry" && node.values[2] === "Shape")
          table.shapes.shape(
            node.values[0],
            node.values[1].replace(/^Geometry::/, ""),
            array(node, "Indexes"),
            array(node, "Vertices"),
            node.children.some((c) => c.key === "Normals")
              ? array(node, "Normals")
              : undefined,
          );
        if (
          node.key === "Deformer" &&
          (node.values[2] === "BlendShape" ||
            node.values[2] === "BlendShapeChannel")
        )
          table.shapes.deformer(
            node.values,
            node.children.find((c) => c.key === "DeformPercent")?.values[0] ??
              0,
            node.children.some((c) => c.key === "FullWeights")
              ? array(node, "FullWeights")
              : [],
          );
        if (node.key !== "Geometry" || node.values[2] !== "Mesh") continue;
        const layers: FbxLayer[] = [];
        for (const l of node.children) {
          const fields = fbxLayerFields(l.key);
          if (!fields) continue;
          const text = (k: string) =>
            l.children.find((c) => c.key === k)?.values[0] ?? "";
          const index = fields
            .slice(1)
            .find((k) => l.children.some((c) => c.key === k));
          const mapping = text("MappingInformationType");
          layers.push({
            kind: l.key,
            number: Number(l.values[0]),
            name: text("Name"),
            mapping,
            reference: text("ReferenceInformationType"),
            data: mapping === "NoMappingInformation" ? [] : array(l, fields[0]),
            indices: index ? array(l, index) : undefined,
          });
        }
        meshes.push(
          buildMesh(
            node.values[0],
            node.values[1].replace(/^Geometry::/, ""),
            array(node, "Vertices"),
            array(node, "PolygonVertexIndex"),
            budget,
            layers,
          ),
        );
      }
      for (const c of roots.find((n) => n.key === "Connections")?.children ??
        [])
        if (c.key === "C") table.connection(c.values);
      return {
        meshes,
        models: table.finish(meshes),
        animations: table.animations.finish(table.edges),
        skins: table.skins(meshes),
        bindPoses: table.deformations.poses,
        materials: table.materials,
        textureBindings: table.textures.finish(),
        morphChannels: table.shapes.resolve(meshes, table.edges),
      };
    },
  };
}
