import { planeGeometry } from "@fourjs/geometry";
import {
  NodeMaterialBuilder,
  ShaderStorageBuffer,
  ShaderStructType,
  shaderArrayElementNode,
  shaderConvertNode,
  shaderFlipNode,
  shaderJoinNode,
  shaderMemberNode,
  shaderSetNode,
  shaderSplitNode,
  shaderStorageElementNode,
} from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shader-structural-page.json" with { type: "json" };

/** Individual r187 structural class exercised by each named comparison row. */
const caseRows = [
  {
    name: "ArrayElementNode",
    expected: [0.45, 0.55, 0.65, 1],
    native: (b) =>
      shaderArrayElementNode(
        b,
        [
          b.vec4(0.1, 0.2, 0.3, 1),
          b.vec4(0.45, 0.55, 0.65, 1),
          b.vec4(0.8, 0.7, 0.6, 1),
        ],
        b.constant(1),
      ),
  },
  {
    name: "ConvertNode",
    expected: [0.3, 0.6, 0.9, 0.5],
    native: (b) => {
      const source = b.vec4(0.3, 0.6, 0.9, 0.5);
      return b.vec4(
        shaderConvertNode(b, source, "vec3|color"),
        b.constant(0.5),
      );
    },
  },
  {
    name: "FlipNode",
    expected: [0.2, 0.4, 0.4, 1],
    native: (b) => b.vec4(shaderFlipNode(b, b.vec3(0.2, 0.4, 0.6), "zx"), 1),
  },
  {
    name: "JoinNode",
    expected: [0.25, 0.4, 0.75, 1],
    native: (b) => b.vec4(shaderJoinNode(b, [0.25, b.vec2(0.4, 0.75)]), 1),
  },
  {
    name: "MemberNode",
    expected: [0.2, 0.5, 0.8, 1],
    native: (b) => {
      const type = new ShaderStructType({ extent: "vec2", weight: "float" });
      const record = type.create(b, {
        extent: b.vec2(0.2, 0.5),
        weight: b.constant(0.8),
      });
      return b.vec4(
        shaderMemberNode(record, "extent"),
        shaderMemberNode(record, "weight"),
        1,
      );
    },
  },
  {
    name: "SetNode",
    expected: [0.7, 0.9, 0.3, 0.4],
    native: (b) =>
      shaderSetNode(b, b.vec4(0.1, 0.2, 0.3, 0.4), "xy", b.vec2(0.7, 0.9)),
  },
  {
    name: "SplitNode",
    expected: [0.15, 0.35, 0.95, 0.625],
    native: (b) =>
      b.vec4(shaderSplitNode(b, b.vec4(0.05, 0.15, 0.35, 0.95), "yzw"), 0.625),
  },
];

function storageNativeMaterial() {
  const b = new NodeMaterialBuilder();
  const index = b.uv().swizzle("x").multiply(3).floor();
  b.output.color = b.vec4(
    shaderStorageElementNode(b, "words", "float", 3, index),
    0,
    0,
    1,
  );
  return b.build();
}

const STORAGE_ELEMENT_COUNT = 3;

/** WebGL2 pre-fill so a skipped storage draw leaves non-zero sentinel pixels. */
const STORAGE_SENTINEL = [0.37, 0.41, 0.43, 1];

function storageSentinelMatches(actual, width) {
  for (let cell = 0; cell < width; cell++) {
    for (let lane = 0; lane < 4; lane++) {
      const a = actual[cell * 4 + lane] / 255;
      if (Math.abs(a - STORAGE_SENTINEL[lane]) > 2 / 255) return false;
    }
  }
  return true;
}

function renderStorageSentinel(native, scene, camera, geometry, target) {
  const builder = new NodeMaterialBuilder();
  builder.output.color = builder.vec4(
    STORAGE_SENTINEL[0],
    STORAGE_SENTINEL[1],
    STORAGE_SENTINEL[2],
    STORAGE_SENTINEL[3],
  );
  const material = builder.build();
  const mesh = new Mesh(geometry, material);
  scene.add(mesh);
  resolveWorldTransforms(scene);
  native.render(scene, [createFullscreenViewport(camera)], undefined, target);
  scene.remove(mesh);
  material.dispose();
}

window.shaderStructuralProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const r187 = recordedPage(recording).inOrder(gpu ? "webgpu" : "webgl");
  const geometry = planeGeometry({ width: 2, height: 2 });
  const scene = new Scene();
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  scene.add(camera);
  const rows = [];
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    for (const [index, row] of caseRows.entries()) {
      const target = new RenderTarget({ width: 1, height: 1, format: "rgba8" });
      try {
        const builder = new NodeMaterialBuilder();
        builder.output.color = row.native(builder);
        const material = builder.build();
        const mesh = new Mesh(geometry, material);
        scene.add(mesh);
        resolveWorldTransforms(scene);
        native.render(
          scene,
          [createFullscreenViewport(camera)],
          undefined,
          target,
        );
        const actual = Array.from(
          new Uint8Array(await native.readPixels(target)),
        );
        const referenceBytes = r187(row.name);
        let max = 0;
        let cpu = 0;
        for (let i = 0; i < 4; i++) {
          max = Math.max(max, Math.abs(actual[i] - referenceBytes[i]) / 255);
          cpu = Math.max(cpu, Math.abs(actual[i] / 255 - row.expected[i]));
          cpu = Math.max(
            cpu,
            Math.abs(referenceBytes[i] / 255 - row.expected[i]),
          );
        }
        rows.push({
          name: row.name,
          max,
          cpu,
          actual,
          reference: referenceBytes,
        });
        material.dispose();
        scene.remove(mesh);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(`structural row "${row.name}": ${message}`);
      } finally {
        target.dispose();
      }
    }

    const words = new ShaderStorageBuffer("float", STORAGE_ELEMENT_COUNT);
    words.data.set([0.2, 0.5, 0.9]);
    const width = STORAGE_ELEMENT_COUNT;
    const target = new RenderTarget({
      width,
      height: 1,
      format: "rgba8",
    });
    let storage;
    let sentinelPrimed = true;
    try {
      if (!gpu) {
        renderStorageSentinel(native, scene, camera, geometry, target);
        const primed = Array.from(
          new Uint8Array(await native.readPixels(target)),
        );
        sentinelPrimed = storageSentinelMatches(primed, width);
        if (!sentinelPrimed) {
          throw new Error(
            "WebGL2 storage sentinel pre-fill did not reach the target.",
          );
        }
      }
      const material = storageNativeMaterial();
      material.setStorage("words", words);
      const mesh = new Mesh(geometry, material);
      scene.add(mesh);
      resolveWorldTransforms(scene);
      try {
        native.render(
          scene,
          [createFullscreenViewport(camera)],
          undefined,
          target,
        );
        const actual = Array.from(
          new Uint8Array(await native.readPixels(target)),
        );
        const referenceBytes = r187("StorageArrayElementNode");
        let max = 0;
        let cpu = 0;
        let referenceMatchesWords = true;
        const lanes = [0.2, 0.5, 0.9];
        for (let cell = 0; cell < width; cell++) {
          for (let lane = 0; lane < 4; lane++) {
            const expected = lane === 0 ? lanes[cell] : lane === 3 ? 1 : 0;
            const a = actual[cell * 4 + lane] / 255;
            const r = referenceBytes[cell * 4 + lane] / 255;
            if (Math.abs(r - expected) > 2 / 255) referenceMatchesWords = false;
            max = Math.max(
              max,
              Math.abs(
                actual[cell * 4 + lane] - referenceBytes[cell * 4 + lane],
              ) / 255,
            );
            cpu = Math.max(cpu, Math.abs(a - expected), Math.abs(r - expected));
          }
        }
        const nativeRefused = !gpu && storageSentinelMatches(actual, width);
        storage = gpu
          ? { rejected: false, max, cpu, actual, reference: referenceBytes }
          : {
              rejected: true,
              nativeRefused,
              sentinelPrimed,
              referenceMatchesWords,
              actual,
              reference: referenceBytes,
            };
      } finally {
        material.dispose();
        scene.remove(mesh);
      }
    } catch (error) {
      storage = {
        rejected: true,
        nativeRefused: false,
        sentinelPrimed: false,
        referenceMatchesWords: false,
        message: error instanceof Error ? error.message : String(error),
      };
    } finally {
      target.dispose();
      words.dispose();
    }
    return { rows, storage };
  } finally {
    geometry.dispose();
    native.dispose();
  }
};

document.body.dataset.shaderStructural = "ready";
