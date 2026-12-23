import { Application } from "fourJS";
import { planeGeometry } from "@fourjs/geometry";
import { MaterialUniformGroup, NodeMaterialBuilder } from "@fourjs/materials";
import {
  Mesh,
  RenderTarget,
  ShaderUniformGroup,
  setShaderDrawHooks,
  withShaderFrame,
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
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/scheduled-uniform-groups-page.json" with { type: "json" };

const recorded = recordedPage(recording);
let r187;

async function compare(app, native, channel) {
  const manual = channel >= 0;
  const names = ["first", "second", "third"];
  const sources = names.map((name) =>
    new MaterialUniformGroup().add(name, "float", 0),
  );
  const groups = manual
    ? [
        new ShaderUniformGroup(sources[0]),
        new ShaderUniformGroup(sources[1], "manual", true),
        new ShaderUniformGroup(sources[2], "render", false),
      ]
    : [
        new ShaderUniformGroup(sources[0], "object"),
        new ShaderUniformGroup(sources[1], "render"),
        new ShaderUniformGroup(sources[2], "frame"),
      ];
  const b = new NodeMaterialBuilder();
  b.useUniformBlock();
  const expressions = names.map((name) => b.uniform(name, "float"));
  b.output.color = b.vec4(...expressions, 1);
  const material = b.build();
  const scene = new Scene(),
    geometry = planeGeometry({ width: 0.9, height: 1.8 });
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  const view = createFullscreenViewport(camera);
  const targets = [0, 1].map(() => new RenderTarget({ width: 2, height: 1 }));
  let base = 0;
  const indices = new Map();
  setShaderDrawHooks(material, {
    object(context) {
      const value = (base + indices.get(context.objectId)) / 16;
      for (const [index, group] of groups.entries()) {
        sources[index].set(names[index], value);
        group.update(context);
      }
    },
  });
  for (const index of [1, 2]) {
    const mesh = new Mesh(geometry, material, { renderOrder: index });
    indices.set(mesh.id, index);
    mesh.position.x = index - 1.5;
    scene.add(mesh);
  }
  const rows = [];
  try {
    resolveWorldTransforms(scene);
    for (const frame of [0, 1]) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      if (frame === 1 && manual) {
        for (const i of [0, 1]) {
          groups[i].invalidate();
        }
      }
      const draw = () => {
        for (const pass of [0, 1]) {
          base = frame * 4 + pass * 2;
          native.render(scene, [view], undefined, targets[pass]);
        }
      };
      if (frame === 0) {
        const release = app.on("render", draw);
        try {
          app.step(1 / 60);
        } finally {
          release();
        }
      } else withShaderFrame(native, draw);
      for (const pass of [0, 1]) {
        const actual = new Uint8Array(await native.readPixels(targets[pass]));
        rows.push({
          manual,
          channel,
          frame,
          pass,
          actual: [...actual],
          expected: r187("expected"),
        });
      }
    }
    return rows;
  } finally {
    setShaderDrawHooks(material, null);
    for (const resource of [material, geometry, ...sources, ...targets])
      resource.dispose();
  }
}

window.scheduledUniformGroupsProbe = async (gpu) => {
  r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer(),
    app = new Application({
      renderer: native,
      canvas: document.createElement("canvas"),
    });
  try {
    await app.initialize();
    app.start();
    const rows = [];
    for (const channel of [-1, 0, 1, 2])
      rows.push(...(await compare(app, native, channel)));
    return rows;
  } finally {
    app.dispose();
    native.dispose();
  }
};
document.body.dataset.scheduledUniforms = "ready";
