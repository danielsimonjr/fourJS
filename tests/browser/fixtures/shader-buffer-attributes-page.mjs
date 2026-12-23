import { compareObjectAttributes } from "./shader-object-attributes.mjs";
import {
  BufferAttribute,
  InterleavedStream,
  planeGeometry,
} from "@fourjs/geometry";
import { NodeMaterialBuilder } from "@fourjs/materials";
import { Mesh, RenderTarget, bindShaderBufferAttribute } from "@fourjs/render";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shader-buffer-attributes-page.json" with { type: "json" };

const recorded = recordedPage(recording);

window.attributePropertiesProbe = async (gpu, references = false) => {
  const r187 = recorded.inOrder(
    `${gpu ? "webgpu" : "webgl"} ${references ? "references" : "streams"}`,
  );
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const target = new RenderTarget({ width: 64, height: 1 });
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  const rows = [];
  const capture = async (scene, name, phase) => {
    resolveWorldTransforms(scene);
    renderer.render(
      scene,
      [createFullscreenViewport(camera)],
      undefined,
      target,
    );
    const columns = [12, 19, 44, 51];
    const samples = r187("samples");
    const pixels = new Uint8Array(await renderer.readPixels(target));
    for (const [i, x] of columns.entries())
      rows.push({
        name,
        phase,
        x,
        actual: [...pixels.slice(4 * x, 4 * x + 4)],
        expected: samples[i],
      });
  };
  try {
    if (references) {
      await compareObjectAttributes(capture);
      return rows;
    }
    const colorBuilder = new NodeMaterialBuilder(),
      mode = colorBuilder.uniform("colorSet", "float");
    colorBuilder.output.color = mode
      .compare("==", 1)
      .choose(
        colorBuilder.vertexColor(1),
        mode
          .compare("==", 2)
          .choose(colorBuilder.vertexColor(2), colorBuilder.vertexColor()),
      );
    const material = colorBuilder.build();
    try {
      for (const [phase, size] of [
        [0, 0],
        [1, 3],
        [2, 4],
        [3, 2],
        [4, 1],
        [5, 0],
      ]) {
        const scene = new Scene(),
          geo = planeGeometry({ width: 2, height: 2 });
        const primary = new Float32Array(geo.vertexCount * 4);
        for (let i = 0; i < geo.vertexCount; i++)
          primary.set([0.2, 0.36, 0.71, 0.8], 4 * i);
        if (phase) {
          geo.colors = primary;
        }
        let field, original;
        if (size) {
          const normalized = size === 2 || size === 4;
          original = normalized
            ? Uint8Array.from(
                { length: geo.vertexCount * size },
                (_, i) => 32 + (i % size) * 52,
              )
            : Float32Array.from(
                { length: geo.vertexCount * size },
                (_, i) => (32 + (i % size) * 52) / 255,
              );
          field = new BufferAttribute(original, size, normalized);
          geo.setAttribute("color1", field);
          const second = new Float32Array(geo.vertexCount * 4);
          for (let i = 0; i < geo.vertexCount; i++)
            second.set([0.72, 0.1, 0.5, 0.24], 4 * i);
          geo.setAttribute("color2", new BufferAttribute(second, 4));
        }
        scene.add(new Mesh(geo, material));
        try {
          for (let i = 0; i < 3; i++) {
            material.setUniform("colorSet", i);
            await capture(scene, "vertexColor" + i, phase);
          }
          if (size) {
            const channel = original instanceof Float32Array ? 171 / 255 : 171;
            original.fill(channel);
            field.markDirty();
            material.setUniform("colorSet", 1);
            await capture(scene, "editedColor", phase);
          }
        } finally {
          geo.dispose();
        }
      }
    } finally {
      material.dispose();
    }
    for (const [name, instanced] of [
      ["bufferAttribute", false],
      ["dynamicBufferAttribute", false],
      ["instancedBufferAttribute", true],
      ["instancedDynamicBufferAttribute", true],
    ]) {
      for (const shape of ["float", "vec3", "mat3", "mat4"]) {
        const scene = new Scene(),
          geometry = planeGeometry({ width: instanced ? 0.72 : 2, height: 2 });
        const count = instanced ? 2 : geometry.vertexCount,
          size = { float: 1, vec3: 3, mat3: 9, mat4: 16 }[shape];
        const matrix = shape.startsWith("mat");
        const stride = matrix ? size : size + 2,
          offset = matrix ? 0 : 1;
        const array = new Float32Array(count * stride);
        const fill = (phase) => {
          for (let i = 0; i < count; i++)
            for (let j = 0; j < size; j++)
              array[i * stride + offset + j] =
                (instanced ? i * 0.23 : 0.03) +
                0.04 +
                ((phase + j) % 5) * 0.065;
        };
        fill(0);
        const builder = new NodeMaterialBuilder(),
          storage = new InterleavedStream(
            array,
            stride,
            instanced ? "instance" : "vertex",
          );
        const input = bindShaderBufferAttribute(
          builder,
          geometry,
          "tint",
          storage,
          shape,
          offset,
        );
        if (instanced) {
          const shifts = new Float32Array([-0.5, 0, 0, 0.5, 0, 0]);
          const expr = bindShaderBufferAttribute(
            builder,
            geometry,
            "offset",
            new BufferAttribute(shifts, 3, false, "instance"),
          );
          builder.output.positionOffset = expr;
        }
        const encoded = matrix
          ? input
              .multiply(
                shape === "mat3" ? [0.45, 0.21, 0.32] : [0.3, 0.12, 0.2, 0.32],
              )
              .swizzle("xyz")
          : shape === "float"
            ? builder.vec3(input, input, input)
            : input;
        builder.output.color = builder.vec4(encoded, 1);
        const nativeMaterial = builder.build();
        scene.add(new Mesh(geometry, nativeMaterial));
        try {
          for (let phase = 0; phase < 2; phase++) {
            fill(phase);
            storage.markDirty();
            await capture(scene, name + "-" + shape, phase);
          }
        } finally {
          geometry.dispose();
          nativeMaterial.dispose();
        }
      }
    }
    return rows;
  } finally {
    target.dispose();
    renderer.dispose();
  }
};
document.body.dataset.bufferAttributes = "ready";
