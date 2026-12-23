import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  WebglDepthCube,
  WebglRenderer,
  WebglColorAttachmentPass,
} from "@fourjs/render-webgl";
import {
  WebgpuDepthCube,
  WebgpuRenderer,
  WebgpuColorAttachmentPass,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/depth-cube-page.json" with { type: "json" };

const recorded = recordedPage(recording);

const axes = ["1,0,0", "-1,0,0", "0,1,0", "0,-1,0", "0,0,1", "0,0,-1"];
const fs =
  "uniform highp samplerCube depths;out vec4 color;void main(){vec3 d[6]=vec3[6](" +
  axes.map((v) => "vec3(" + v + ")").join(",") +
  ");color=vec4(vec3(texture(depths,d[int(gl_FragCoord.x)]).r),1.);}";
const shader = {
  glsl: "#version 300 es\nprecision highp float;\n" + fs,
  wgsl:
    "@group(0) @binding(0) var depths:texture_depth_cube; @group(0) @binding(1) var s:sampler;@fragment fn fs(@builtin(position) p:vec4f)->@location(0) vec4f{let d=array<vec3f,6>(" +
    axes.map((v) => "vec3f(" + v + ")").join(",") +
    ");return vec4f(vec3f(textureSample(depths,s,d[u32(p.x)])),1.);}",
};

/** Renders independently positioned planes into six face attachments, then samples all axial directions on the GPU. */
async function probe(gpu: boolean, reversedDepthBuffer = false) {
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({
    canvas: document.createElement("canvas"),
    reversedDepthBuffer,
  });
  const cube =
    renderer instanceof WebgpuRenderer
      ? new WebgpuDepthCube(renderer, 8)
      : new WebglDepthCube(renderer, 8);
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 1,
    far: 9,
  });
  const geom = planeGeometry({ width: 2, height: 2 }),
    mat = new UnlitMaterial(),
    mesh = new Mesh(geom, mat),
    scene = new Scene().add(mesh);
  const target = new RenderTarget({ width: 6, height: 1 }),
    glPass = new WebglColorAttachmentPass(shader),
    gpuPass = new WebgpuColorAttachmentPass(shader);
  try {
    for (let face = 0; face < 6; face++) {
      mesh.position.set(0, 0, -2 - face);
      resolveWorldTransforms(scene);
      cube.renderFace(face, scene, [createFullscreenViewport(camera)]);
    }
    if (renderer instanceof WebgpuRenderer && cube instanceof WebgpuDepthCube) {
      const d = renderer.nativeDevice!;
      const layout = d.createBindGroupLayout({
        entries: [
          {
            binding: 0,
            visibility: 2,
            texture: { sampleType: "depth", viewDimension: "cube" },
          },
          { binding: 1, visibility: 2, sampler: { type: "non-filtering" } },
        ],
      });
      const group = d.createBindGroup({
        layout,
        entries: [
          { binding: 0, resource: cube.view },
          {
            binding: 1,
            resource: d.createSampler({
              addressModeU: "clamp-to-edge",
              addressModeV: "clamp-to-edge",
              magFilter: "nearest",
              minFilter: "nearest",
              mipmapFilter: "nearest",
            }),
          },
        ],
      });
      gpuPass.render(renderer, [target], undefined, { layout, group });
    } else if (
      renderer instanceof WebglRenderer &&
      cube instanceof WebglDepthCube
    ) {
      glPass.render(renderer, [target], undefined, (gl, p) => {
        gl.activeTexture(0x84c0);
        gl.bindTexture(0x8513, cube.texture);
        gl.uniform1i(gl.getUniformLocation(p, "depths")!, 0);
        gl.drawArrays(4, 0, 3);
        gl.bindTexture(0x8513, null);
      });
    }
    const actual = new Uint8Array(await renderer.readPixels(target));
    const expected: number[] = recorded("samples");
    return {
      reversed: renderer.reversedDepthBuffer,
      actual: [...actual.filter((_, i) => i % 4 === 0)],
      expected,
    };
  } finally {
    cube.dispose();
    target.dispose();
    glPass.dispose();
    gpuPass.dispose();
    geom.dispose();
    mat.dispose();
    renderer.dispose();
  }
}
declare global {
  interface Window {
    depthCubeProbe: typeof probe;
  }
}
window.depthCubeProbe = probe;
document.body.dataset["depthCube"] = "ready";
