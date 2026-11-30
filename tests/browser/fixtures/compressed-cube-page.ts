import * as T from "three";
import { registerExtendedTextureFormats } from "@fourjs/core";
import { planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder } from "@fourjs/materials";
import { Mesh, RenderTarget, Texture } from "@fourjs/render";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
} from "@fourjs/scene";

const directions = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
] as const;
const palette = [0xf800, 0x07e0, 0x001f, 0xffe0, 0xf81f, 0x07ff];

/** Samples twelve authored BC1 images using the native backend and the pinned Three.js cube sampler. */
async function probe(gpu: boolean) {
  registerExtendedTextureFormats();
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const three = new T.WebGLRenderer();
  try {
    if (
      !renderer.capabilities.compressedTextureFormats?.includes(
        "bc1-rgba-unorm",
      ) ||
      !three.extensions.has("WEBGL_compressed_texture_s3tc")
    )
      return null;
    const faces = directions.map((_, face) => ({
      width: 8,
      height: 8,
      mipmaps: [8, 4].map((edge, mip) => {
        const data = new Uint8Array((edge * edge) / 2);
        for (let offset = 0; offset < data.length; offset += 8)
          new DataView(data.buffer).setUint16(
            offset,
            palette[(face + mip) % 6],
            true,
          );
        return { width: edge, height: edge, data };
      }),
    }));
    const levels = [0, 1].map((mip) => {
      const stride = faces[0].mipmaps[mip].data.length,
        bytes = new Uint8Array(stride * 6);
      faces.forEach((face, i) => bytes.set(face.mipmaps[mip].data, i * stride));
      return bytes;
    });
    const native = new Texture({
      dimension: "cube",
      width: 8,
      height: 8,
      format: "bc1-rgba-unorm",
      levels,
      filter: "nearest",
      minFilter: "nearest-mipmap-nearest",
    });
    const cube = new T.CompressedCubeTexture(faces, T.RGBA_S3TC_DXT1_Format);
    cube.magFilter = T.NearestFilter;
    cube.minFilter = T.NearestMipmapNearestFilter;
    cube.needsUpdate = true;
    const uniforms = {
      map: { value: cube },
      direction: { value: new T.Vector3() },
      mip: { value: 0 },
    };
    const referenceMaterial = new T.ShaderMaterial({
      glslVersion: T.GLSL3,
      uniforms,
      vertexShader: "void main(){gl_Position=vec4(position.xy,0.0,1.0);}",
      fragmentShader:
        "uniform samplerCube map;uniform vec3 direction;uniform float mip;out vec4 color;void main(){color=textureLod(map,direction,mip);}",
    });
    const shape = new T.PlaneGeometry(2, 2),
      referenceScene = new T.Scene().add(new T.Mesh(shape, referenceMaterial)),
      referenceCamera = new T.Camera(),
      referenceTarget = new T.WebGLRenderTarget(2, 2);
    const target = new RenderTarget({ width: 2, height: 2 }),
      geometry = planeGeometry({ width: 2, height: 2 }),
      camera = new OrthographicCamera({
        left: -1,
        right: 1,
        top: 1,
        bottom: -1,
        near: 0.1,
        far: 10,
      });
    camera.position.z = 2;
    const viewport = createFullscreenViewport(camera);
    three.setRenderTarget(referenceTarget);
    const values = [];
    try {
      for (const mip of [0, 1])
        for (const direction of directions) {
          uniforms.mip.value = mip;
          uniforms.direction.value.fromArray(direction);
          three.render(referenceScene, referenceCamera);
          const expected = new Uint8Array(16);
          three.readRenderTargetPixels(referenceTarget, 0, 0, 2, 2, expected);
          const graph = new NodeMaterialBuilder();
          graph.output.color = graph
            .texture(native, graph.vec3(...direction))
            .level(mip);
          const material = graph.build(),
            mesh = new Mesh(geometry, material),
            scene = new Scene().add(mesh);
          try {
            renderer.render(scene, [viewport], undefined, target);
            const actual = new Uint8Array(await renderer.readPixels(target));
            values.push({
              reference: [...expected.subarray(0, 4)],
              native: [...actual.subarray(0, 4)],
            });
          } finally {
            mesh.dispose();
            material.dispose();
          }
        }
      return values;
    } finally {
      target.dispose();
      geometry.dispose();
      native.dispose();
      cube.dispose();
      referenceMaterial.dispose();
      shape.dispose();
      referenceTarget.dispose();
    }
  } finally {
    renderer.dispose();
    three.dispose();
  }
}
declare global {
  interface Window {
    compressedCubeProbe: typeof probe;
  }
}
window.compressedCubeProbe = probe;
document.body.dataset["compressedCube"] = "ready";
