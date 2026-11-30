import { BufferGeometry, type MeshletLODs } from "@fourjs/geometry";
import type { Material } from "@fourjs/materials";
import { Mesh, type ComputeBinding } from "@fourjs/render";
import type { WebgpuRenderer, WgpuComputeBuffer } from "@fourjs/render-webgpu";
import type { Camera } from "@fourjs/scene";
import { MeshletView } from "./meshlet-view.js";

import type { WebgpuDepthPyramid } from "./webgpu-depth-pyramid.js";
const depthTest = (reversed: boolean) => `
@group(0) @binding(3) var<storage,read> pyramid:array<f32>;
// Project the enclosing cube. A bound crossing the near plane stays visible.
fn hidden(sphere:vec4f)->bool{
  var lo=vec2f(1.0);var hi=vec2f(-1.0);var nearest=${reversed ? "0.0" : "1.0"};
  for(var j=0u;j<8u;j++){
    let signs=vec3f(f32(j&1u),f32((j>>1u)&1u),f32((j>>2u)&1u))*2.0-1.0;
    let p=view.clip*vec4f(sphere.xyz+sphere.w*signs,1.0);
    if(p.w<=0.0 || ${reversed ? "p.z>=p.w" : "p.z<=-p.w"}){return false;}
    let ndc=p.xyz/p.w;lo=min(lo,ndc.xy);hi=max(hi,ndc.xy);nearest=${reversed ? "max(nearest,ndc.z)" : "min(nearest,ndc.z*0.5+0.5)"};
  }
  var size=vec2u(view.depth.xy);
  let extent=vec2f(size);
  // Widen rather than truncate the coverage rectangle at pixel boundaries.
  var a=vec2u(clamp(floor((vec2f(lo.x,-hi.y)*0.5+0.5)*extent-0.001),vec2f(0.0),extent-1.0));
  var b=vec2u(clamp(floor((vec2f(hi.x,-lo.y)*0.5+0.5)*extent+0.001),vec2f(0.0),extent-1.0));
  var stride=u32(view.depth.z);var offset=0u;
  while(any(b-a>vec2u(1u))){
    offset+=stride*size.y;size=(size+1u)/2u;stride=size.x;a=a/2u;b=b/2u;
  }
  let top=offset+a.y*stride;let bottom=offset+b.y*stride;
  let farthest=${reversed ? "min" : "max"}(${reversed ? "min" : "max"}(pyramid[top+a.x],pyramid[top+b.x]),${reversed ? "min" : "max"}(pyramid[bottom+a.x],pyramid[bottom+b.x]));
  return ${reversed ? "nearest<farthest-view.depth.w" : "nearest>farthest+view.depth.w"};
}`;
function visibilityShader(occlusion: boolean, reversed = false): string {
  return `
struct Cluster {
  sphere:vec4f, cone:vec4f, apex:vec4f,
  first:u32, count:u32, minError:f32, nextError:f32,
};
struct View { planes:array<vec4f,6>, eye:vec4f, direction:vec4f, flags:vec4f, clip:mat4x4f, depth:vec4f };
struct Draw { count:u32, instances:u32, first:u32, base:i32, firstInstance:u32 };
@group(0) @binding(0) var<storage,read> clusters:array<Cluster>;
@group(0) @binding(1) var<storage,read> view:View;
@group(0) @binding(2) var<storage,read_write> draws:array<Draw>;
${occlusion ? depthTest(reversed) : ""}
@compute @workgroup_size(64) fn computeMain(@builtin(global_invocation_id) id:vec3u,@builtin(num_workgroups) groups:vec3u) {
  let i=id.x+id.y*groups.x*64u;
  if(i>=arrayLength(&clusters)){return;}
  let c=clusters[i];let error=view.flags.x;
  var visible=(c.minError<0.0 || error>=c.minError) && (c.nextError<0.0 || error<c.nextError);
  if(visible && view.flags.y==0.0){
    for(var j=0u;j<6u;j++){
      let p=view.planes[j];
      let epsilon=1e-6*(1.0+dot(abs(p.xyz),abs(c.sphere.xyz))+abs(p.w)+c.sphere.w);
      if(dot(p.xyz,c.sphere.xyz)+p.w < -c.sphere.w-epsilon){visible=false;break;}
    }
  }
  if(visible && view.flags.z!=0.0 && c.cone.w>=0.0){
    let toEye=select(view.direction.xyz,view.eye.xyz-c.apex.xyz,view.flags.w!=0.0);
    visible=dot(toEye,c.cone.xyz)>=-c.cone.w*length(toEye)-1e-5;
  }
  ${occlusion ? "if(visible && view.flags.y==0.0){visible=!hidden(c.sphere);}" : ""}
  draws[i]=Draw(select(0u,c.count,visible),1u,c.first,0,0u);
}`;
}
const shader = visibilityShader(false),
  occlusionShader = visibilityShader(true),
  reversedOcclusionShader = visibilityShader(true, true);

/** WebGPU camera-specific static meshlet draw. A compute pass writes indirect commands without CPU visibility readback. */
export class WebgpuMeshletDraw<M extends Material> {
  readonly mesh: Mesh<M>;
  readonly #view = new MeshletView();
  readonly #parameters = new Float32Array(56);
  readonly #resources: WgpuComputeBuffer[] = [];
  #disposed = false;
  readonly #count: number;
  readonly #geometry: BufferGeometry;
  constructor(
    readonly renderer: WebgpuRenderer,
    readonly data: MeshletLODs,
    material: M,
  ) {
    const g = data.geometry;
    const count = data.levels.reduce((n, l) => n + l.clusters.length, 0);
    this.#count = count;
    const draws = data.levels.reduce((n, l) => n + l.indices.length, 0);
    const indices =
      g.vertexCount <= 65535 ? new Uint16Array(draws) : new Uint32Array(draws);
    const records = new Float32Array(count * 16),
      words = new Uint32Array(records.buffer);
    let offset = 0,
      i = 0;
    for (const [levelIndex, level] of data.levels.entries()) {
      indices.set(level.indices, offset);
      for (const cluster of level.clusters) {
        const start = 16 * i++,
          { sphere, cone } = cluster;
        records.set(
          [sphere.center.x, sphere.center.y, sphere.center.z, sphere.radius],
          start,
        );
        if (cone) {
          records.set(
            [
              cone.axis.x,
              cone.axis.y,
              cone.axis.z,
              cone.cutoff,
              cone.apex.x,
              cone.apex.y,
              cone.apex.z,
            ],
            start + 4,
          );
        } else records[start + 7] = -1;
        words[start + 12] = offset + cluster.start;
        words[start + 13] = cluster.count;
        records[start + 14] = levelIndex === 0 ? -1 : level.error;
        records[start + 15] = data.levels[levelIndex + 1]?.error ?? -1;
      }
      offset += level.indices.length;
    }
    this.#geometry = new BufferGeometry({
      positions: g.positions,
      normals: g.normals,
      uvs: g.uvs,
      uvs1: g.uvs1,
      colors: g.colors,
      tangents: g.tangents,
      indices,
    });
    this.mesh = new Mesh(this.#geometry, material);
    if (count)
      try {
        this.#resources.push(renderer.createComputeBuffer({ data: records }));
        this.#resources.push(
          renderer.createComputeBuffer({ size: this.#parameters.byteLength }),
        );
        this.#resources.push(
          renderer.createComputeBuffer({ size: 20 * count, indirect: true }),
        );
        renderer.setIndirectDraw(this.#geometry, this.#resources[2], 0, count);
      } catch (error) {
        for (const buffer of this.#resources) buffer.dispose();
        this.mesh.dispose();
        this.#geometry.dispose();
        throw error;
      }
  }
  /** Encodes this selection with vertex pulling. Its indexed commands use zero base vertex and first instance, so their first four words also describe a vertex-pulling draw. */
  drawVisibleTriangles(
    pass: import("@fourjs/render-webgpu").GpuRenderPassEncoder,
  ): void {
    if (this.#disposed) throw new RangeError("Meshlet draw is disposed.");
    for (let i = 0; i < this.#count; i++)
      pass.drawIndirect(this.#resources[2].buffer, 20 * i);
  }
  /** Dispatches frustum, LOD and optional backface visibility before drawing the mesh with this camera. */
  update(
    camera: Camera,
    viewportHeight: number,
    options: {
      maxPixelError?: number;
      cullBackfaces?: boolean;
      occlusion?: WebgpuDepthPyramid;
      depthBias?: number;
    } = {},
  ): void {
    if (this.#geometry.disposed)
      throw new RangeError("Meshlet draw is disposed.");
    const view = this.#view;
    view.prepare(this.data, this.mesh, camera, viewportHeight, {
      ...options,
      depthRange: this.renderer.reversedDepthBuffer
        ? "reversed-zero-to-one"
        : "negative-one-to-one",
    });
    if (!this.#count) return;
    const params = this.#parameters;
    params.set(view.frustum.planes);
    params.set([view.eye.x, view.eye.y, view.eye.z], 24);
    params.set([view.direction.x, view.direction.y, view.direction.z], 28);
    params.set(
      [
        view.maxLocalError,
        Number(view.singular),
        Number(view.back),
        Number(view.perspective),
      ],
      32,
    );
    const [bounds, uniforms, commands] = this.#resources,
      total = Math.ceil(this.#count / 64),
      width = Math.min(65535, total);
    const pyramid = options.occlusion,
      bias = options.depthBias ?? 1e-5;
    if (pyramid && pyramid.renderer !== this.renderer)
      throw new RangeError("Occlusion depth must belong to this renderer.");
    if (!Number.isFinite(bias) || bias < 0)
      throw new RangeError(
        "Occlusion depth bias must be finite and nonnegative.",
      );
    const useDepth = pyramid?.matches(camera) === true;
    if (useDepth) {
      params.set(view.clipMatrix.elements, 36);
      params.set([pyramid.width, pyramid.height, pyramid.stride, bias], 52);
    }
    const bindings: ComputeBinding[] = [
      { buffer: bounds, access: "read-only" },
      { buffer: uniforms, access: "read-only" },
      { buffer: commands },
    ];
    if (useDepth)
      bindings.push({ buffer: pyramid.storage, access: "read-only" });
    this.renderer.writeComputeBuffer(uniforms, params);
    this.renderer.compute({
      shader: useDepth
        ? this.renderer.reversedDepthBuffer
          ? reversedOcclusionShader
          : occlusionShader
        : shader,
      workgroups: [width, Math.ceil(total / width), 1],
      bindings,
    });
  }
  /** Releases owned GPU command and attribute storage. The caller owns the material and input LODs. */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    if (this.#count && !this.renderer.disposed && !this.renderer.deviceLost)
      this.renderer.setIndirectDraw(this.#geometry, null);
    for (const buffer of this.#resources) buffer.dispose();
    this.mesh.dispose();
    this.#geometry.dispose();
  }
}
