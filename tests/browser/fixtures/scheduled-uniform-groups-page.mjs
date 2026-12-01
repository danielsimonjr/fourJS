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
import * as T from "three/webgpu";
import {
  frameGroup,
  objectGroup,
  renderGroup,
  sharedUniformGroup,
  uniform,
  uniformGroup,
  vec4,
} from "three/tsl";

async function compare(app, native, reference, channel) {
  const manual = channel >= 0;
  // Each custom reference graph leaves WebGPU binding slots for the camera and object.
  const channels = manual ? [channel] : [0, 1, 2];
  const rgb = manual ? [channel, channel, channel] : channels;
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
  const refGroups = manual
    ? [
        uniformGroup("localManual"),
        sharedUniformGroup("sharedManual"),
        new T.UniformGroupNode("localRender", false, 1, "render"),
      ]
    : [objectGroup, renderGroup, frameGroup];
  const uniforms = refGroups.map((group) => uniform(0).setGroup(group));
  const b = new NodeMaterialBuilder();
  b.useUniformBlock();
  const expressions = names.map((name) => b.uniform(name, "float"));
  b.output.color = b.vec4(...expressions, 1);
  const material = b.build(),
    refMaterial = new T.MeshBasicNodeMaterial();
  refMaterial.fragmentNode = vec4(...rgb.map((i) => uniforms[i]), 1);
  const scene = new Scene(),
    refScene = new T.Scene(),
    geometry = planeGeometry({ width: 0.9, height: 1.8 }),
    refGeometry = new T.PlaneGeometry(0.9, 1.8);
  const camera = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 10,
    }),
    refCamera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = refCamera.position.z = 2;
  const view = createFullscreenViewport(camera);
  const targets = [0, 1].map(() => new RenderTarget({ width: 2, height: 1 }));
  const references = [0, 1].map(() => new T.RenderTarget(2, 1));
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
    const mesh = new Mesh(geometry, material, { renderOrder: index }),
      referenceMesh = new T.Mesh(refGeometry, refMaterial);
    indices.set(mesh.id, index);
    referenceMesh.renderOrder = index;
    referenceMesh.position.x = mesh.position.x = index - 1.5;
    referenceMesh.onBeforeRender = () => {
      for (const u of uniforms) u.value = (base + index) / 16;
    };
    scene.add(mesh);
    refScene.add(referenceMesh);
  }
  const rows = [];
  try {
    resolveWorldTransforms(scene);
    for (const frame of [0, 1]) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      if (frame === 1 && manual) {
        for (const i of [0, 1]) {
          groups[i].invalidate();
          refGroups[i].needsUpdate = true;
        }
      }
      const draw = () => {
        for (const pass of [0, 1]) {
          base = frame * 4 + pass * 2;
          reference.setRenderTarget(references[pass]);
          reference.render(refScene, refCamera);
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
        const expected = await reference.readRenderTargetPixelsAsync(
          references[pass],
          0,
          0,
          2,
          1,
        );
        rows.push({
          manual,
          channel,
          frame,
          pass,
          actual: [...actual],
          expected: [...expected].slice(0, 8),
        });
      }
    }
    return rows;
  } finally {
    setShaderDrawHooks(material, null);
    for (const resource of [
      material,
      refMaterial,
      geometry,
      refGeometry,
      ...sources,
      ...targets,
      ...references,
    ])
      resource.dispose();
  }
}

window.scheduledUniformGroupsProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer(),
    reference = new T.WebGPURenderer({ forceWebGL: !gpu }),
    app = new Application({
      renderer: native,
      canvas: document.createElement("canvas"),
    });
  try {
    await app.initialize();
    app.start();
    await reference.init();
    const rows = [];
    for (const channel of [-1, 0, 1, 2])
      rows.push(...(await compare(app, native, reference, channel)));
    return rows;
  } finally {
    app.dispose();
    native.dispose();
    await reference.dispose();
  }
};
document.body.dataset.scheduledUniforms = "ready";
