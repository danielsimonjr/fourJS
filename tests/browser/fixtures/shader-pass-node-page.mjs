import { planeGeometry, sphereGeometry } from "@fourjs/geometry";
import {
  SHADER_VIEWPORT_DEPTH_SAMPLER,
  ShaderGraphBuilder,
  UnlitMaterial,
  createToonShaderMaterial,
  shaderScreenUv,
  shaderViewportLinearDepth,
} from "@fourjs/materials";
import {
  Mesh,
  PassNode,
  RenderTarget,
  ToonOutlinePassNode,
  depthPass,
  pass,
  passTexture,
  toonOutlinePass,
} from "@fourjs/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  PerspectiveCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { expectedViewportDepth } from "./shader-viewport-depth-expected.mjs";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shader-pass-node-page.json" with { type: "json" };

const recorded = recordedPage(recording);
let r187;

const SMALL = 8;
const TOON = 128;
const CLEAR = [0, 0, 0, 1];
const ANCHOR_TOL = 3;

function addNativeSubjects(scene, near, far, spread) {
  const geo = planeGeometry({ width: 1.4, height: 2.4 });
  const nearMat = new UnlitMaterial({ color: near, side: "double" });
  const farMat = new UnlitMaterial({ color: far, side: "double" });
  const nearMesh = new Mesh(geo, nearMat);
  const farMesh = new Mesh(geo, farMat);
  nearMesh.position.set(-spread, 0, -1.6);
  farMesh.position.set(spread, 0, -4);
  scene.add(nearMesh, farMesh);
  return { geo, nearMat, farMat };
}

function nativeToonSubject(scene, base) {
  const geo = sphereGeometry({
    radius: 0.5,
    widthSegments: 48,
    heightSegments: 32,
  });
  // White band inks keep the lit interior at the flat base colour, so the
  // silhouette rim is the only dark region the comparison reads.
  const material = createToonShaderMaterial({
    style: "bands",
    baseColor: base,
    lightDirection: [0, 0, 1],
    lightColor: [2, 2, 2],
    ambientColor: [0, 0, 0],
    lineColors: [
      [1, 1, 1],
      [1, 1, 1],
    ],
  });
  const mesh = new Mesh(geo, material);
  scene.add(mesh);
  return { geo, material };
}

function sampleGraph() {
  const b = new ShaderGraphBuilder("screen");
  b.output.color = b.sampler("passOutput", shaderScreenUv(b));
  return b.graph();
}

function depthGraph(nearPlane, farPlane) {
  const b = new ShaderGraphBuilder("screen");
  const d = b.sampler(SHADER_VIEWPORT_DEPTH_SAMPLER).swizzle("x");
  const lin = shaderViewportLinearDepth(
    b,
    d,
    b.constant(nearPlane),
    b.constant(farPlane),
  );
  b.output.color = b.vec4(lin, lin, lin, lin);
  return b.graph();
}

const rows = [
  {
    op: "pass",
    kind: "color",
    near: [1, 0.2, 0.2, 1],
    far: [0.2, 0.35, 1, 1],
    spread: 0.55,
    native: (scene, camera) =>
      pass(scene, camera, { width: SMALL, height: SMALL }),
  },
  {
    op: "PassNode",
    kind: "color",
    near: [0.1, 0.9, 0.3, 1],
    far: [0.85, 0.5, 0.15, 1],
    spread: 0.8,
    native: (scene, camera) =>
      new PassNode(PassNode.COLOR, scene, camera, {
        width: SMALL,
        height: SMALL,
      }),
  },
  {
    op: "depthPass",
    kind: "depth",
    near: [1, 0.2, 0.2, 1],
    far: [0.2, 0.35, 1, 1],
    spread: 0.55,
    nearPlane: 0.5,
    farPlane: 8,
    native: (scene, camera) =>
      depthPass(scene, camera, { width: SMALL, height: SMALL }),
  },
  {
    op: "passTexture",
    kind: "color",
    near: [0.9, 0.1, 0.6, 1],
    far: [0.2, 0.7, 0.4, 1],
    spread: 0.6,
    native: (scene, camera) =>
      pass(scene, camera, { width: SMALL, height: SMALL }),
  },
  {
    op: "ToonOutlinePassNode",
    kind: "toon",
    size: TOON,
    base: [1, 0.4, 0.1],
    ink: [0.02, 0.02, 0.02],
    thickness: 0.05,
    native: (scene, camera) =>
      new ToonOutlinePassNode(scene, camera, [0.02, 0.02, 0.02], 0.05, 1, {
        width: TOON,
        height: TOON,
      }),
  },
  {
    op: "toonOutlinePass",
    kind: "toon",
    size: TOON,
    base: [0.2, 0.75, 0.45],
    ink: [0.02, 0.02, 0.02],
    thickness: 0.1,
    native: (scene, camera) =>
      toonOutlinePass(scene, camera, [0.02, 0.02, 0.02], 0.1, 1, {
        width: TOON,
        height: TOON,
      }),
  },
];

function countAnchor(pixels, color, tol) {
  let count = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (
      Math.abs(pixels[i] - Math.round(color[0] * 255)) <= tol &&
      Math.abs(pixels[i + 1] - Math.round(color[1] * 255)) <= tol &&
      Math.abs(pixels[i + 2] - Math.round(color[2] * 255)) <= tol
    )
      count++;
  }
  return count;
}

async function compareRow(native, row, gpu) {
  const size = row.size ?? SMALL;
  const perspective = row.kind !== "toon";
  native.resize(size, size);

  const nativeScene = new Scene();
  const nativeCamera = perspective
    ? new PerspectiveCamera({
        fieldOfView: Math.PI / 2,
        aspect: 1,
        near: row.nearPlane ?? 0.5,
        far: row.farPlane ?? 8,
      })
    : new OrthographicCamera({
        left: -1,
        right: 1,
        top: 1,
        bottom: -1,
        near: 0.1,
        far: 10,
      });
  if (!perspective) nativeCamera.position.set(0, 0, 2.5);
  const cleanup = perspective
    ? addNativeSubjects(nativeScene, row.near, row.far, row.spread)
    : nativeToonSubject(nativeScene, row.base);
  nativeScene.add(nativeCamera);
  resolveWorldTransforms(nativeScene);

  const scenePass = row.native(nativeScene, nativeCamera);
  scenePass.render(native);

  const output = new RenderTarget({ width: size, height: size, depth: false });
  if (row.kind === "depth") {
    native.renderEffect({
      kind: "effect",
      source: scenePass.getTexture(),
      target: output,
      effect: {
        kind: "graph",
        graph: depthGraph(row.nearPlane, row.farPlane),
        sourceDepth: true,
      },
    });
  } else {
    const selected =
      row.op === "passTexture"
        ? passTexture(scenePass, scenePass.getTexture())
        : null;
    native.renderEffect({
      kind: "effect",
      source: scenePass.getTexture(),
      target: output,
      effect: {
        kind: "graph",
        graph: sampleGraph(),
        textures: {
          passOutput: selected ? selected.texture : scenePass.getTexture(),
        },
      },
    });
  }
  const raw = new Uint8Array(await native.readPixels(output));
  const ordered = new Uint8Array(raw.length);
  if (gpu) ordered.set(raw);
  else {
    const stride = size * 4;
    for (let y = 0; y < size; y++)
      ordered.set(
        raw.subarray((size - 1 - y) * stride, (size - y) * stride),
        y * stride,
      );
  }

  const expected = r187("pixels");

  let mismatches = 0;
  let min = 255;
  let max = 0;
  if (row.kind === "toon") {
    for (let i = 0; i < ordered.length; i += 4) {
      for (let k = 0; k < 3; k++) {
        const v = ordered[i + k];
        if (v < min) min = v;
        if (v > max) max = v;
      }
    }
  } else {
    for (let i = 0; i < ordered.length; i++) {
      if (Math.abs(ordered[i] - expected[i]) > 6) mismatches++;
      if (i % 4 === 0) {
        if (ordered[i] < min) min = ordered[i];
        if (ordered[i] > max) max = ordered[i];
      }
    }
  }

  const result = {
    op: row.op,
    kind: row.kind,
    mismatches,
    span: max - min,
  };

  if (row.kind === "color") {
    const palette = [
      [row.near[0], row.near[1], row.near[2]],
      [row.far[0], row.far[1], row.far[2]],
      [0, 0, 0],
    ];
    const matchesPalette = (r, g, b) =>
      palette.some(
        ([pr, pg, pb]) =>
          Math.abs(r - Math.round(pr * 255)) <= ANCHOR_TOL &&
          Math.abs(g - Math.round(pg * 255)) <= ANCHOR_TOL &&
          Math.abs(b - Math.round(pb * 255)) <= ANCHOR_TOL,
      );
    let offPalette = 0;
    for (let i = 0; i < ordered.length; i += 4) {
      if (!matchesPalette(ordered[i], ordered[i + 1], ordered[i + 2]))
        offPalette++;
    }
    result.offPalette = offPalette;
    result.anchors = {
      near: countAnchor(ordered, row.near, ANCHOR_TOL),
      far: countAnchor(ordered, row.far, ANCHOR_TOL),
      clear: countAnchor(ordered, [0, 0, 0], ANCHOR_TOL),
    };
  } else if (row.kind === "depth") {
    // Closed form through the shared r187 depth conversions: view Z to
    // perspective depth in the pass target, back to view Z, then to linear
    // orthographic depth — exactly the arithmetic r187 depthPass runs. Every
    // texel must be one of the three values.
    const nearPlane = row.nearPlane;
    const farPlane = row.farPlane;
    const linear = (viewZ) =>
      expectedViewportDepth(
        "viewZToOrthographicDepth",
        nearPlane,
        farPlane,
        expectedViewportDepth(
          "perspectiveDepthToViewZ",
          nearPlane,
          farPlane,
          0,
          expectedViewportDepth(
            "viewZToPerspectiveDepth",
            nearPlane,
            farPlane,
            viewZ,
            0,
            false,
            false,
          ),
          false,
          false,
        ),
        0,
        false,
        false,
      );
    const values = [linear(-1.6), linear(-4), 1].map((v) => v * 255);
    let unmatched = 0;
    for (let i = 0; i < ordered.length; i += 4) {
      const v = ordered[i];
      if (!values.some((e) => Math.abs(v - e) <= ANCHOR_TOL + 1)) unmatched++;
    }
    result.unmatched = unmatched;
  } else {
    const baseBytes = row.base.map((c) => Math.round(c * 255));
    const at = (x, y) => (y * size + x) * 4;
    const cx = size >> 1;
    const cy = size >> 1;
    const center = at(cx, cy);
    let centerDelta = 0;
    for (let k = 0; k < 3; k++)
      centerDelta = Math.max(
        centerDelta,
        Math.abs(ordered[center + k] - expected[center + k]),
      );
    result.baseNative = countAnchor(ordered, row.base, ANCHOR_TOL);
    result.baseRef = countAnchor(expected, row.base, ANCHOR_TOL);
    result.rimNative = countAnchor(ordered, row.ink, ANCHOR_TOL);
    result.rimRef = countAnchor(expected, row.ink, ANCHOR_TOL);
    result.clearNative = countAnchor(ordered, [0, 0, 0], ANCHOR_TOL);
    result.clearRef = countAnchor(expected, [0, 0, 0], ANCHOR_TOL);
    const texels = size * size;
    result.leftoverNative =
      texels - result.baseNative - result.rimNative - result.clearNative;
    result.leftoverRef =
      texels - result.baseRef - result.rimRef - result.clearRef;
    result.centerDelta = centerDelta;
    result.centerMatchesBase =
      Math.abs(ordered[center] - baseBytes[0]) <= ANCHOR_TOL &&
      Math.abs(ordered[center + 1] - baseBytes[1]) <= ANCHOR_TOL &&
      Math.abs(ordered[center + 2] - baseBytes[2]) <= ANCHOR_TOL;
    result.centerRefMatchesBase =
      Math.abs(expected[center] - baseBytes[0]) <= ANCHOR_TOL &&
      Math.abs(expected[center + 1] - baseBytes[1]) <= ANCHOR_TOL &&
      Math.abs(expected[center + 2] - baseBytes[2]) <= ANCHOR_TOL;
  }

  output.dispose();
  scenePass.dispose();
  if (perspective) {
    cleanup.geo.dispose();
    cleanup.nearMat.dispose();
    cleanup.farMat.dispose();
  } else {
    cleanup.geo.dispose();
    cleanup.material.dispose();
  }
  return result;
}

window.passNodeProbe = async (gpu) => {
  r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({
    canvas: document.createElement("canvas"),
    reversedDepthBuffer: false,
  });
  const rows_out = [];
  try {
    for (const row of rows) rows_out.push(await compareRow(native, row, gpu));
    return rows_out;
  } finally {
    native.dispose();
  }
};

document.body.dataset.passNode = "ready";
