import {
  applyColladaTransformAnimation,
  sampleColladaMorph,
  sampleColladaSkinGeometry,
  type ColladaAnimationClip,
  type ColladaAnimationTrack,
  type ColladaMeshDraw,
  type ColladaScene,
  type ColladaSceneNode,
} from "@fourjs/assets";
import {
  AnimationClip,
  InterpolateDiscrete,
  InterpolateLinear,
  NumberKeyframeTrack,
  QuaternionKeyframeTrack,
  VectorKeyframeTrack,
} from "../../../animation.js";
import { Color, DoubleSide, FrontSide } from "../../../basic.js";
import { Camera } from "../../../cameras.js";
import { BufferGeometry } from "../../../geometry.js";
import { Light } from "../../../lights.js";
import { Matrix4, Quaternion, Vector3 } from "../../../math.js";
import { Mesh } from "../../../mesh.js";
import { Object3D, Scene } from "../../../object3d.js";
import { MeshStandardMaterial } from "../../../standard.js";
import type { Texture } from "../../../texture.js";
import {
  colladaColorBinding,
  colladaGeometryFor,
  colladaMaterialOptions,
} from "../../../../collada.js";
import { colladaCamera, colladaLight } from "../../../../collada-optics.js";
import { requireHierarchyDepth } from "../../../../hierarchy-limit.js";
import { applyImportedMatrix } from "../apply-imported-matrix.js";
import { parseId, type ParsedColladaDocument } from "./ColladaParser.js";

/** Result returned by {@link ColladaComposer.compose}. */
export interface ComposedColladaResult {
  /** Root Three.js-compatible {@link Scene}. */
  scene: Scene;
  /** Extracted {@link AnimationClip} entries. */
  animations: AnimationClip[];
  /** Native COLLADA kinematics payload, if authored. */
  kinematics: ColladaScene["kinematics"];
}

function buildClip(
  scene: ColladaScene,
  clip: ColladaAnimationClip,
  index: number,
  nodes: ReadonlyMap<string, { source: ColladaSceneNode; object: Object3D }>,
): AnimationClip {
  const byNode = new Map<string, ColladaAnimationTrack[]>();
  for (const channel of clip.tracks) {
    const separator = channel.target.indexOf("/");
    if (separator < 1) continue;
    const id = channel.target.slice(0, separator);
    const list = byNode.get(id);
    if (list) list.push(channel);
    else byNode.set(id, [channel]);
  }
  const tracks: (
    VectorKeyframeTrack | QuaternionKeyframeTrack | NumberKeyframeTrack
  )[] = [];
  const position = new Vector3();
  const rotation = new Quaternion();
  const scale = new Vector3();
  const matrix = new Matrix4();
  for (const [id, channels] of byNode) {
    const target = nodes.get(id);
    if (!target) continue;
    const authoredTimes = new Set([clip.start, clip.end]);
    const discontinuities = new Set<number>();
    for (const channel of channels) {
      for (const [key, time] of channel.times.entries()) {
        if (time > clip.start && time < clip.end) authoredTimes.add(time);
        if (
          time > clip.start &&
          time <= clip.end &&
          key > 0 &&
          channel.interpolation[key - 1] === "STEP"
        ) {
          discontinuities.add(time);
        }
      }
    }
    const knots = [...authoredTimes].sort((a, b) => a - b);
    const sampledTimes: number[] = [];
    const curved = channels.some((channel) =>
      channel.interpolation.includes("BEZIER"),
    );
    for (const [i, time] of knots.entries()) {
      sampledTimes.push(time);
      if (curved && i + 1 < knots.length) {
        const quarter = (knots[i + 1] - time) / 4;
        for (let step = 1; step < 4; step++)
          sampledTimes.push(time + step * quarter);
      }
    }
    const times: number[] = [];
    const positions: number[] = [];
    const rotations: number[] = [];
    const scales: number[] = [];
    const matrixSamples = target.object.matrixAutoUpdate
      ? undefined
      : Array.from({ length: 16 }, () => [] as number[]);
    const source = {
      ...target.source,
      matrix: target.source.matrix.slice(),
      children: [],
    };
    const sampleScene = { ...scene, nodes: [source] };
    const sampleClip = { ...clip, tracks: channels };
    const discrete = channels.every((channel) =>
      channel.interpolation.every((value) => value === "STEP"),
    );
    const appendSample = (time: number, key: number): boolean => {
      if (!applyColladaTransformAnimation(sampleScene, sampleClip, time))
        return false;
      times.push(key);
      if (matrixSamples) {
        source.matrix.forEach((value, axis) => matrixSamples[axis].push(value));
      } else {
        matrix.fromArray(source.matrix).decompose(position, rotation, scale);
        positions.push(position.x, position.y, position.z);
        rotations.push(rotation.x, rotation.y, rotation.z, rotation.w);
        scales.push(scale.x, scale.y, scale.z);
      }
      return true;
    };
    const keyBits = new Uint32Array(1);
    const keyValue = new Float32Array(keyBits.buffer);
    for (const time of sampledTimes) {
      const key = Math.fround(time - clip.start);
      const previous = times.at(-1) ?? -1;
      if (!discrete && discontinuities.has(time) && key > 0) {
        // Place the left limit at the nearest preceding representable track time.
        keyValue[0] = key;
        keyBits[0]--;
        if (keyValue[0] > previous) {
          const left =
            time - Math.max(Math.abs(time) * Number.EPSILON, Number.MIN_VALUE);
          if (!appendSample(left, keyValue[0])) break;
        }
      }
      if (!appendSample(time, key)) break;
    }
    if (times.length === 0) continue;
    const mode = discrete ? InterpolateDiscrete : InterpolateLinear;
    const targetName = target.object.uuid;
    if (matrixSamples) {
      for (const [axis, values] of matrixSamples.entries()) {
        if (
          values.some((value) => value !== target.object.matrix.elements[axis])
        ) {
          tracks.push(
            new NumberKeyframeTrack(
              targetName + ".matrix[" + String(axis) + "]",
              times,
              values,
              mode,
            ),
          );
        }
      }
      continue;
    }
    tracks.push(
      new VectorKeyframeTrack(targetName + ".position", times, positions, mode),
      new QuaternionKeyframeTrack(
        targetName + ".quaternion",
        times,
        rotations,
        mode,
      ),
      new VectorKeyframeTrack(targetName + ".scale", times, scales, mode),
    );
  }
  return new AnimationClip(
    clip.name || "clip_" + index,
    clip.end - clip.start,
    tracks,
  );
}

/** Composes parsed COLLADA documents into Three.js-compatible scenes and animations. */
export class ColladaComposer {
  /** Strips a leading `#` from a COLLADA reference id. */
  parseId(value: string): string {
    return parseId(value);
  }

  /** Returns `true` when `object` has no own enumerable keys. */
  isEmpty(object: Record<string, unknown>): boolean {
    return Object.keys(object).length === 0;
  }

  /** Linearly interpolates between `a` and `b` by factor `t`. */
  interpolate(a: number, b: number, t: number): number {
    return a + (b - a) * t;
  }

  /** Composes a COLLADA scene using caller-supplied textures keyed by image URI. */
  compose(
    input: ParsedColladaDocument | ColladaScene,
    textures: ReadonlyMap<string, Texture> = new Map(),
  ): ComposedColladaResult {
    const nativeScene: ColladaScene = "draws" in input ? input : input.scene;
    const drawsByGeometry = new Map<string, ColladaMeshDraw[]>();
    for (const draw of nativeScene.draws) {
      const bucket = drawsByGeometry.get(draw.geometry) ?? [];
      bucket.push(draw);
      drawsByGeometry.set(draw.geometry, bucket);
    }

    const root = new Scene();
    root.name = nativeScene.scene || "ColladaScene";
    const units = nativeScene.metersPerUnit;
    root.scale.setScalar(units);
    if (nativeScene.upAxis === "Z_UP")
      root.quaternion.setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2);
    if (nativeScene.upAxis === "X_UP")
      root.quaternion.setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2);
    const nodes = new Map<
      string,
      { source: ColladaSceneNode; object: Object3D }
    >();
    const visit = (
      node: ColladaSceneNode,
      parent: Object3D,
      depth: number,
    ): void => {
      requireHierarchyDepth(depth, "COLLADA node");
      const group = new Object3D();
      group.name = node.name ?? node.id ?? "";
      if (node.matrix && node.matrix.length === 16) {
        applyImportedMatrix(
          group,
          new Matrix4().fromArray(node.matrix),
          2 ** -23,
        );
      }
      if (node.id) nodes.set(node.id, { source: node, object: group });
      for (const definition of node.cameras) {
        const native = colladaCamera(definition, units);
        const camera = new Camera(native);
        camera.name = native.name;
        group.add(camera);
      }
      for (const definition of node.lights) {
        const native = colladaLight(definition, units);
        const color =
          "color" in native
            ? new Color().setRGB(
                native.color[0],
                native.color[1],
                native.color[2],
              )
            : new Color();
        const light = new Light(color, native.intensity, native);
        light.name = native.name;
        group.add(light);
      }
      for (const inst of node.geometries) {
        for (const draw of drawsByGeometry.get(inst.geometry) ?? []) {
          const positions = draw.attributes.get("POSITION");
          if (!positions?.array.length) continue;
          const symbol = draw.material ?? "";
          const authored = nativeScene.materials.get(
            inst.materials.get(symbol) ?? symbol,
          );
          const binding = colladaColorBinding(authored);
          const texcoord = binding?.texcoord;
          const uvSet = texcoord
            ? (inst.textureCoordinates.get(symbol)?.get(texcoord) ?? 0)
            : 0;
          const map = binding ? textures.get(binding.uri) : undefined;
          const pose = inst.skin
            ? sampleColladaSkinGeometry(
                nativeScene,
                inst.skin,
                draw,
                inst.skin.skin.morph?.weights,
              )
            : undefined;
          const morphed =
            inst.morph && !inst.skin
              ? sampleColladaMorph(inst.morph, draw)
              : undefined;
          const geometryData = colladaGeometryFor(draw, uvSet);
          if (pose || morphed) {
            geometryData.positions = pose?.positions ?? morphed!;
            if (pose?.normals) geometryData.normals = pose.normals;
            else if (draw.mode === "triangles")
              geometryData.computeVertexNormals();
          }
          if (map && !geometryData.uvs)
            geometryData.uvs = new Float32Array(
              (positions.array.length / 3) * 2,
            );
          const params = colladaMaterialOptions(authored, () => map?.native);
          const material = new MeshStandardMaterial({
            color: new Color().setRGB(
              params.baseColor[0],
              params.baseColor[1],
              params.baseColor[2],
            ),
            roughness: params.roughness,
            metalness: params.metalness,
            side: params.side === "double" ? DoubleSide : FrontSide,
            map,
            emissive: new Color().setRGB(
              params.emissive[0],
              params.emissive[1],
              params.emissive[2],
            ),
            opacity: params.baseColor[3],
            transparent: params.transparent,
            vertexColors: params.vertexColors,
          });
          material.native.unlit = params.unlit;
          const geometry = new BufferGeometry(geometryData);
          const mesh = new Mesh(geometry, material);
          mesh.name = draw.geometry;
          (inst.skin ? root : group).add(mesh);
        }
      }
      parent.add(group);
      for (const child of node.children) visit(child, group, depth + 1);
    };

    for (const node of nativeScene.nodes) visit(node, root, 1);

    const animations = nativeScene.animations.map((clip, index) =>
      buildClip(nativeScene, clip, index, nodes),
    );

    return {
      scene: root,
      animations,
      kinematics: nativeScene.kinematics,
    };
  }
}
