import type { Md2Asset } from "fourJS/assets";
import {
  BufferGeometry,
  MAX_MORPH_TARGETS,
  type MorphTargetStreams,
} from "fourJS/geometry";
import { StandardMaterial } from "fourJS/materials";
import { Mesh, type Texture } from "fourJS/render";
import { MorphWeights, type Node } from "fourJS/scene";
import type { ClipRange, Keyframe } from "./types.js";

const MD2_FPS = 6;
const CLIP_GAP_SECONDS = 0.001;

function md2ClipPrefix(frameName: string): string {
  const trimmed = frameName.trim();
  const base = trimmed.replace(/\d+$/, "").replace(/[_\-\s]+$/, "");
  return base || trimmed || "Animation";
}

function uniqueClipName(base: string, ranges: readonly ClipRange[]): string {
  const clean = base.trim().slice(0, 128).trimEnd() || "Animation";
  let name = clean;
  for (let i = 2; ranges.some((range) => range.name === name); i++) {
    const suffix = ` (${i})`;
    name = clean.slice(0, 128 - suffix.length).trimEnd() + suffix;
  }
  return name;
}

interface FrameGroup {
  readonly name: string;
  readonly indices: number[];
}

function groupMd2Frames(frameNames: readonly string[]): FrameGroup[] {
  const groups: FrameGroup[] = [];
  for (let i = 0; i < frameNames.length; i++) {
    const prefix = md2ClipPrefix(frameNames[i]);
    const previous = groups.at(-1);
    if (previous && previous.name === prefix) previous.indices.push(i);
    else groups.push({ name: prefix, indices: [i] });
  }
  return groups;
}

function weightsForFrame(frameIndex: number, targetCount: number): number[] {
  const weights = new Array<number>(targetCount).fill(0);
  if (frameIndex > 0 && frameIndex <= targetCount) weights[frameIndex - 1] = 1;
  return weights;
}

/**
 * Instantiate an MD2 asset for the scene editor.
 * When the model has 2..5 frames (base pose + up to 4 morph targets), each
 * additional frame becomes a named morph target and consecutive frame-name
 * prefixes become editable morph-weight keyframes and named clip ranges at 6 fps.
 */
export function buildMd2Import(
  asset: Md2Asset,
  ranges: ClipRange[],
  skinTexture?: Texture | null,
): {
  scene: Mesh<StandardMaterial>;
  frames?: Map<Node, Keyframe[]>;
  dispose(): void;
} {
  const targetCount = asset.frameNames.length - 1;
  const animated = targetCount >= 1 && targetCount <= MAX_MORPH_TARGETS;
  const targets: MorphTargetStreams[] = [];
  if (animated) {
    const vertexFloats = asset.positions.length;
    for (let f = 1; f < asset.frameNames.length; f++) {
      const positions = new Float32Array(vertexFloats);
      const normals = new Float32Array(vertexFloats);
      asset.sample(f, f, 0, positions, normals);
      targets.push({ positions, normals });
    }
  }
  const geometry = new BufferGeometry({
    mode: asset.mode,
    indices: asset.indices,
    positions: asset.positions,
    normals: asset.normals,
    uvs: asset.uvs,
    ...(targets.length > 0 && {
      positions1: targets[0].positions,
      normals1: targets[0].normals,
      extraMorphTargets: targets.length > 1 ? targets.slice(1) : undefined,
    }),
  });
  const material = new StandardMaterial({
    baseColor: [1, 1, 1, 1],
    ...(skinTexture ? { colorMap: skinTexture } : {}),
    metalness: 0,
    roughness: 0.6,
    side: "double",
  });
  const scene = new Mesh(geometry, material);
  let frames: Map<Node, Keyframe[]> | undefined;
  if (animated) {
    const targetNames = asset.frameNames
      .slice(1)
      .map((name, idx) => name.trim() || `Frame ${idx + 2}`);
    scene.addComponent(
      new MorphWeights(new Array<number>(targetCount).fill(0), targetNames),
    );
    const groups = groupMd2Frames(asset.frameNames);
    const keyframes: Keyframe[] = [];
    let cursor = ranges.length
      ? Math.max(...ranges.map((r) => r.end)) + CLIP_GAP_SECONDS
      : 0;
    for (const group of groups) {
      if (ranges.length >= 64)
        throw new Error("A project may have up to 64 animation clips.");
      const start = cursor;
      const stepCount = Math.max(1, group.indices.length - 1);
      const duration = stepCount / MD2_FPS;
      const end = start + duration;
      if (end > 3600) throw new Error("The combined clips exceed one hour.");
      ranges.push({
        name: uniqueClipName(group.name, ranges),
        start,
        end,
      });
      for (let i = 0; i < group.indices.length; i++) {
        const time = start + i / MD2_FPS;
        keyframes.push({
          time,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          weights: weightsForFrame(group.indices[i], targetCount),
        });
      }
      if (group.indices.length === 1) {
        keyframes.push({
          time: end,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          weights: weightsForFrame(group.indices[0], targetCount),
        });
      }
      cursor = end + CLIP_GAP_SECONDS;
    }
    if (keyframes.length) frames = new Map([[scene, keyframes]]);
  }
  return {
    scene,
    frames,
    dispose() {
      scene.dispose();
      geometry.dispose();
      material.dispose();
      skinTexture?.dispose();
    },
  };
}
