import { compareObjectAttributes } from "./shader-object-attributes.mjs";
import * as THREE from "three/webgpu";
import {
  bufferAttribute,
  dynamicBufferAttribute,
  instancedBufferAttribute,
  instancedDynamicBufferAttribute,
  positionGeometry,
  vertexColor,
  vec3,
  vec4,
  uniform,
} from "three/tsl";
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

window.attributePropertiesProbe = async (gpu, references = false) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const reference = new THREE.WebGPURenderer({ forceWebGL: !gpu });
  await reference.init();
  const target = new RenderTarget({ width: 64, height: 1 }),
    other = new THREE.RenderTarget(64, 1);
  const camera = new OrthographicCamera({
      left: -1,
      right: 1,
      bottom: -1,
      top: 1,
      near: 0.1,
      far: 10,
    }),
    refCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = refCamera.position.z = 2;
  const rows = [];
  const capture = async (scene, refScene, name, phase) => {
    resolveWorldTransforms(scene);
    renderer.render(
      scene,
      [createFullscreenViewport(camera)],
      undefined,
      target,
    );
    reference.setRenderTarget(other);
    reference.render(refScene, refCamera);
    const pixels = new Uint8Array(await renderer.readPixels(target)),
      ref = await reference.readRenderTargetPixelsAsync(other, 0, 0, 64, 1);
    for (const x of [12, 19, 44, 51])
      rows.push({
        name,
        phase,
        x,
        actual: [...pixels.slice(4 * x, 4 * x + 4)],
        expected: [...ref.slice(4 * x, 4 * x + 4)],
      });
  };
  try {
    if (references) {
      await compareObjectAttributes(capture, gpu);
      return rows;
    }
    const colorBuilder = new NodeMaterialBuilder(),
      mode = colorBuilder.uniform("colorSet", "float"),
      refMode = uniform(0);
    colorBuilder.output.color = mode
      .compare("==", 1)
      .choose(
        colorBuilder.vertexColor(1),
        mode
          .compare("==", 2)
          .choose(colorBuilder.vertexColor(2), colorBuilder.vertexColor()),
      );
    const material = colorBuilder.build(),
      refMaterial = new THREE.MeshBasicNodeMaterial();
    refMaterial.fragmentNode = refMode
      .equal(1)
      .select(
        new THREE.VertexColorNode(1),
        refMode.equal(2).select(vertexColor(2), vertexColor()),
      );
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
          refScene = new THREE.Scene(),
          geo = planeGeometry({ width: 2, height: 2 }),
          refGeo = new THREE.PlaneGeometry(2, 2);
        const primary = new Float32Array(geo.vertexCount * 4);
        for (let i = 0; i < geo.vertexCount; i++)
          primary.set([0.2, 0.36, 0.71, 0.8], 4 * i);
        if (phase) {
          geo.colors = primary;
          refGeo.setAttribute(
            "color",
            new THREE.BufferAttribute(primary.slice(), 4),
          );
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
          refGeo.setAttribute(
            "color1",
            new THREE.BufferAttribute(original.slice(), size, normalized),
          );
          const second = new Float32Array(geo.vertexCount * 4);
          for (let i = 0; i < geo.vertexCount; i++)
            second.set([0.72, 0.1, 0.5, 0.24], 4 * i);
          geo.setAttribute("color2", new BufferAttribute(second, 4));
          refGeo.setAttribute(
            "color2",
            new THREE.BufferAttribute(second.slice(), 4),
          );
        }
        scene.add(new Mesh(geo, material));
        refScene.add(new THREE.Mesh(refGeo, refMaterial));
        refMaterial.needsUpdate = true;
        try {
          for (let i = 0; i < 3; i++) {
            material.setUniform("colorSet", i);
            refMode.value = i;
            await capture(scene, refScene, "vertexColor" + i, phase);
          }
          if (size) {
            const channel = original instanceof Float32Array ? 171 / 255 : 171;
            original.fill(channel);
            field.markDirty();
            const attr = refGeo.getAttribute("color1");
            attr.array.fill(channel);
            attr.needsUpdate = true;
            material.setUniform("colorSet", 1);
            refMode.value = 1;
            await capture(scene, refScene, "editedColor", phase);
          }
        } finally {
          geo.dispose();
          refGeo.dispose();
        }
      }
    } finally {
      material.dispose();
      refMaterial.dispose();
    }
    for (const [name, factory, instanced] of [
      ["bufferAttribute", bufferAttribute, false],
      ["dynamicBufferAttribute", dynamicBufferAttribute, false],
      ["instancedBufferAttribute", instancedBufferAttribute, true],
      [
        "instancedDynamicBufferAttribute",
        instancedDynamicBufferAttribute,
        true,
      ],
    ]) {
      for (const shape of ["float", "vec3", "mat3", "mat4"]) {
        const scene = new Scene(),
          refScene = new THREE.Scene(),
          geometry = planeGeometry({ width: instanced ? 0.72 : 2, height: 2 });
        const base = new THREE.PlaneGeometry(instanced ? 0.72 : 2, 2);
        const refGeometry = instanced
          ? new THREE.InstancedBufferGeometry().copy(base)
          : base;
        if (instanced) refGeometry.instanceCount = 2;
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
        const referenceBuffer = instanced
          ? new THREE.InstancedInterleavedBuffer(array.slice(), stride)
          : new THREE.InterleavedBuffer(array.slice(), stride);
        const refField = matrix
          ? referenceBuffer
          : new THREE.InterleavedBufferAttribute(referenceBuffer, size, offset);
        const refInput =
          shape === "vec3"
            ? new THREE.BufferAttributeNode(refField, shape, stride, offset)
                .setUsage(
                  name.toLowerCase().includes("dynamic")
                    ? THREE.DynamicDrawUsage
                    : THREE.StaticDrawUsage,
                )
                .setInstanced(instanced)
            : factory(refField, shape, stride, offset);
        let referenceOffset;
        if (instanced) {
          const shifts = new Float32Array([-0.5, 0, 0, 0.5, 0, 0]),
            offsetField = new THREE.InstancedBufferAttribute(shifts.slice(), 3);
          const expr = bindShaderBufferAttribute(
            builder,
            geometry,
            "offset",
            new BufferAttribute(shifts, 3, false, "instance"),
          );
          builder.output.positionOffset = expr;
          referenceOffset = instancedBufferAttribute(offsetField, "vec3");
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
        const refEncoded = matrix
          ? refInput.mul(
              shape === "mat3"
                ? vec3(0.45, 0.21, 0.32)
                : vec4(0.3, 0.12, 0.2, 0.32),
            ).xyz
          : shape === "float"
            ? vec3(refInput)
            : refInput;
        builder.output.color = builder.vec4(encoded, 1);
        const nativeMaterial = builder.build(),
          upstreamMaterial = new THREE.MeshBasicNodeMaterial();
        upstreamMaterial.fragmentNode = vec4(refEncoded, 1);
        if (instanced)
          upstreamMaterial.positionNode = positionGeometry.add(referenceOffset);
        scene.add(new Mesh(geometry, nativeMaterial));
        refScene.add(new THREE.Mesh(refGeometry, upstreamMaterial));
        try {
          for (let phase = 0; phase < 2; phase++) {
            fill(phase);
            storage.markDirty();
            referenceBuffer.array.set(array);
            referenceBuffer.needsUpdate = true;
            await capture(scene, refScene, name + "-" + shape, phase);
          }
        } finally {
          geometry.dispose();
          base.dispose();
          if (instanced) refGeometry.dispose();
          nativeMaterial.dispose();
          upstreamMaterial.dispose();
        }
      }
    }
    return rows;
  } finally {
    target.dispose();
    other.dispose();
    renderer.dispose();
    reference.dispose();
  }
};
document.body.dataset.bufferAttributes = "ready";
