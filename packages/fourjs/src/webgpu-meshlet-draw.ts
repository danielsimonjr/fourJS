import { BufferGeometry, type MeshletLODs } from "@fourjs/geometry";
import type { Material } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import type { WebgpuRenderer, WgpuComputeBuffer } from "@fourjs/render-webgpu";
import type { Camera } from "@fourjs/scene";
import { MeshletView } from "./meshlet-view.js";

const shader = `
struct Cluster {
  sphere:vec4f, cone:vec4f, apex:vec4f,
  first:u32, count:u32, minError:f32, nextError:f32,
};
struct View { planes:array<vec4f,6>, eye:vec4f, direction:vec4f, flags:vec4f };
struct Draw { count:u32, instances:u32, first:u32, base:i32, firstInstance:u32 };
@group(0) @binding(0) var<storage,read> clusters:array<Cluster>;
@group(0) @binding(1) var<storage,read> view:View;
@group(0) @binding(2) var<storage,read_write> draws:array<Draw>;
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
  draws[i]=Draw(select(0u,c.count,visible),1u,c.first,0,0u);
}`;

/** WebGPU camera-specific static meshlet draw. A compute pass writes indirect commands without CPU visibility readback. */
export class WebgpuMeshletDraw<M extends Material> {
  readonly mesh: Mesh<M>;
  readonly #view = new MeshletView();
  readonly #parameters = new Float32Array(36);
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
  /** Dispatches frustum, LOD and optional backface visibility before drawing the mesh with this camera. */
  update(
    camera: Camera,
    viewportHeight: number,
    options: { maxPixelError?: number; cullBackfaces?: boolean } = {},
  ): void {
    if (this.#geometry.disposed)
      throw new RangeError("Meshlet draw is disposed.");
    const view = this.#view;
    view.prepare(this.data, this.mesh, camera, viewportHeight, {
      ...options,
      depthRange: "negative-one-to-one",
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
    this.renderer.writeComputeBuffer(uniforms, params);
    this.renderer.compute({
      shader,
      workgroups: [width, Math.ceil(total / width), 1],
      bindings: [
        { buffer: bounds, access: "read-only" },
        { buffer: uniforms, access: "read-only" },
        commands,
      ],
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
