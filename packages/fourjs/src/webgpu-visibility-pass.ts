import {
  standardVisibilityShade,
  writeVisibilityStandard,
} from "./visibility-standard.js";
import type { BufferGeometry } from "@fourjs/geometry";
import { Matrix3, Matrix4, type ColorRGBA } from "@fourjs/math";
import {
  LitMaterial,
  StandardMaterial,
  type UnlitMaterial,
} from "@fourjs/materials";
import {
  Mesh,
  collectSceneLights,
  createSceneLights,
  type SceneLights,
  type RenderTarget,
} from "@fourjs/render";
import {
  LIGHT_UNIFORM_STRIDE_FLOATS,
  depthCompareFor,
  depthBiasFor,
  writeLightUniforms,
  LIGHT_UNIFORM_WGSL,
  HEMISPHERE_IRRADIANCE_WGSL,
  PUNCTUAL_LIGHT_WGSL,
  GPU_BUFFER_USAGE,
  GPU_SHADER_STAGE,
  GPU_TEXTURE_USAGE,
  type GpuBindGroup,
  type GpuBindGroupEntry,
  type GpuBindGroupLayoutEntry,
  type GpuBindGroupLayout,
  type GpuBuffer,
  type GpuDevice,
  type GpuRenderPipeline,
  type GpuTexture,
  type WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  copyCameraProjection,
  resolveWorldTransform,
  type Camera,
  type Node,
} from "@fourjs/scene";
import { WebgpuMeshletDraw } from "./webgpu-meshlet-draw.js";
import {
  visibilityIdShader,
  visibilityResolveShader,
} from "./visibility-shader.js";

/** One opaque static mesh and its optional WGSL material evaluation on the reconstructed surface. */
export interface VisibilityDraw {
  readonly source:
    | Mesh<UnlitMaterial | LitMaterial | StandardMaterial>
    | WebgpuMeshletDraw<UnlitMaterial | LitMaterial | StandardMaterial>;
  /** WGSL defining fn shade(s: Surface) -> vec4f. Surface exposes world position/normal, UV, color, barycentrics and primitive/object IDs. */
  readonly shade?: string;
  /** Meshlet visibility options for this view, including an optional opaque depth pyramid. */
  readonly meshletOptions?: Parameters<
    WebgpuMeshletDraw<UnlitMaterial | LitMaterial | StandardMaterial>["update"]
  >[2];
}
interface Streams {
  vertices: GpuBuffer;
  indices: GpuBuffer;
  version: number;
}
interface DrawState {
  uniform: GpuBuffer;
  group: GpuBindGroup;
  streams: Streams;
}
type Context = ReturnType<WebgpuRenderer["visibilityPassContext"]>;
const lambert = [
  LIGHT_UNIFORM_WGSL,
  PUNCTUAL_LIGHT_WGSL,
  HEMISPHERE_IRRADIANCE_WGSL,
  `
fn shade(s:Surface)->vec4f{
  let n=s.normal;
  var irradiance=lights.ambientColor.xyz+hemisphereAmbient(length(n),n)+lights.lightColor.xyz*max(dot(n,-lights.lightDirection.xyz),0.0);
  for(var i=0;i<i32(lights.counts.x);i++){let light=punctualLight(i,s.position);irradiance+=light.irradiance*max(dot(n,light.direction),0.0);}
  return vec4f(s.color.rgb*irradiance,s.color.a);
}`,
].join("\n");
const flat = "fn shade(s:Surface)->vec4f{return s.color;}";
function buffer(
  device: GpuDevice,
  data: ArrayBufferView,
  usage: number,
): GpuBuffer {
  const b = device.createBuffer({
    size: data.byteLength,
    usage: usage | GPU_BUFFER_USAGE.COPY_DST,
  });
  device.queue.writeBuffer(b, 0, data);
  return b;
}

/** Hardware primitive-ID rasterization and perspective-correct material resolve for opaque static triangles. */
export class WebgpuVisibilityPass {
  readonly #streams = new Map<BufferGeometry, Streams>();
  readonly #draws = new Map<
    Mesh<UnlitMaterial | LitMaterial | StandardMaterial>,
    DrawState
  >();
  readonly #pipelines = new Map<string, GpuRenderPipeline>();
  readonly #viewProjection = new Matrix4();
  readonly #matrix = new Matrix4();
  readonly #normal = new Matrix3();
  readonly #params = new Float32Array(236);
  #device?: GpuDevice;
  readonly #physicalLayouts = new Map<number, GpuBindGroupLayout>();
  #geometryLayout?: GpuBindGroupLayout;
  #idLayout?: GpuBindGroupLayout;
  #ids?: GpuTexture;
  #idGroup?: GpuBindGroup;
  readonly #sceneLights = createSceneLights();
  readonly #lightValues = new Float32Array(LIGHT_UNIFORM_STRIDE_FLOATS);
  #lights?: GpuBuffer;
  #width = 0;
  #height = 0;
  #disposed = false;
  constructor(readonly renderer: WebgpuRenderer) {}

  #prepare(context: Context): void {
    const {
      device,
      attachment: { width, height },
    } = context;
    if (device !== this.#device) {
      this.#release();
      this.#device = device;
      const visibility = GPU_SHADER_STAGE.VERTEX | GPU_SHADER_STAGE.FRAGMENT;
      this.#geometryLayout = device.createBindGroupLayout({
        entries: [
          { binding: 0, visibility, buffer: { type: "uniform" } },
          { binding: 1, visibility, buffer: { type: "read-only-storage" } },
          { binding: 2, visibility, buffer: { type: "read-only-storage" } },
        ],
      });
      this.#lights = buffer(
        device,
        this.#lightValues,
        GPU_BUFFER_USAGE.UNIFORM,
      );
      this.#idLayout = device.createBindGroupLayout({
        entries: [
          {
            binding: 1,
            visibility: GPU_SHADER_STAGE.FRAGMENT,
            texture: { sampleType: "uint", viewDimension: "2d" },
          },
          {
            binding: 0,
            visibility: GPU_SHADER_STAGE.FRAGMENT,
            buffer: { type: "uniform" },
          },
        ],
      });
    }
    if (width === this.#width && height === this.#height) return;
    this.#ids?.destroy?.();
    this.#ids = device.createTexture({
      size: [width, height],
      format: "rg32uint",
      usage:
        GPU_TEXTURE_USAGE.RENDER_ATTACHMENT | GPU_TEXTURE_USAGE.TEXTURE_BINDING,
    });
    this.#idGroup = device.createBindGroup({
      layout: this.#idLayout!,
      entries: [
        { binding: 1, resource: this.#ids.createView() },
        { binding: 0, resource: { buffer: this.#lights! } },
      ],
    });
    this.#width = width;
    this.#height = height;
  }
  #physicalLayout(device: GpuDevice, mask: number): GpuBindGroupLayout {
    let layout = this.#physicalLayouts.get(mask);
    if (!layout) {
      const entries: GpuBindGroupLayoutEntry[] = [];
      for (let i = 0; i < 12; i++)
        if (mask & (1 << i)) {
          entries.push(
            {
              binding: 2 * i,
              visibility: GPU_SHADER_STAGE.FRAGMENT,
              texture: { sampleType: "float", viewDimension: "2d" },
            },
            {
              binding: 2 * i + 1,
              visibility: GPU_SHADER_STAGE.FRAGMENT,
              sampler: { type: "filtering" },
            },
          );
        }
      layout = device.createBindGroupLayout({ entries });
      this.#physicalLayouts.set(mask, layout);
    }
    return layout;
  }
  #pipeline(
    ctx: Context,
    phase: "id" | "resolve",
    mapped = false,
    shade = flat,
    maps = 0,
    depthCompare = "less-equal",
    bias?: ReturnType<typeof depthBiasFor>,
  ): GpuRenderPipeline {
    const { device, attachment } = ctx,
      id = phase === "id",
      format = id ? "rg32uint" : attachment.colorFormat;
    const key = JSON.stringify([
      phase,
      depthCompare,
      bias?.depthBias ?? 0,
      bias?.depthBiasSlopeScale ?? 0,
      id ? attachment.depthFormat : format,
      mapped,
      maps,
      shade,
    ]);
    let pipeline = this.#pipelines.get(key);
    if (!pipeline) {
      const code = id
        ? visibilityIdShader(mapped, this.renderer.reversedDepthBuffer)
        : visibilityResolveShader(mapped, shade, maps);
      const module = device.createShaderModule({ code });
      const layouts = [this.#geometryLayout!];
      if (!id) layouts.push(this.#idLayout!);
      if (mapped) layouts.push(ctx.textureLayout);
      if (maps) layouts.push(this.#physicalLayout(device, maps));
      pipeline = device.createRenderPipeline({
        layout: device.createPipelineLayout({ bindGroupLayouts: layouts }),
        vertex: { module, entryPoint: "vs", buffers: [] },
        fragment: {
          module,
          entryPoint: "fs",
          targets: [{ format, writeMask: 15 }],
        },
        primitive: { topology: "triangle-list", cullMode: "none" },
        ...(id
          ? {
              depthStencil: {
                format: attachment.depthFormat!,
                ...bias,
                depthWriteEnabled: true,
                depthCompare,
              },
            }
          : {}),
      });
      this.#pipelines.set(key, pipeline);
    }
    return pipeline;
  }
  #stream(ctx: Context, g: BufferGeometry): Streams {
    let record = this.#streams.get(g);
    if (record?.version === g.version) return record;
    const v = new Float32Array(g.vertexCount * 20);
    for (let i = 0; i < g.vertexCount; i++) {
      const j = i * 20;
      v.set(g.positions.subarray(i * 3, i * 3 + 3), j);
      v[j + 3] = 1;
      if (g.normals) v.set(g.normals.subarray(i * 3, i * 3 + 3), j + 4);
      if (g.colors) v.set(g.colors.subarray(i * 4, i * 4 + 4), j + 8);
      else v.fill(1, j + 8, j + 12);
      if (g.uvs) v.set(g.uvs.subarray(i * 2, i * 2 + 2), j + 12);
      if (g.tangents) v.set(g.tangents.subarray(i * 4, i * 4 + 4), j + 16);
      if (g.uvs1) v.set(g.uvs1.subarray(i * 2, i * 2 + 2), j + 14);
    }
    const vertices = buffer(ctx.device, v, GPU_BUFFER_USAGE.STORAGE);
    let indices: GpuBuffer;
    try {
      indices = buffer(
        ctx.device,
        g.indices
          ? Uint32Array.from(g.indices)
          : Uint32Array.from({ length: g.vertexCount }, (_, i) => i),
        GPU_BUFFER_USAGE.STORAGE,
      );
    } catch (error) {
      vertices.destroy();
      throw error;
    }
    record?.vertices.destroy();
    record?.indices.destroy();
    record = { version: g.version, vertices, indices };
    this.#streams.set(g, record);
    return record;
  }
  #state(
    ctx: Context,
    mesh: Mesh<UnlitMaterial | LitMaterial | StandardMaterial>,
    id: number,
    opacity: number,
  ): DrawState {
    const streams = this.#stream(ctx, mesh.geometry),
      world = resolveWorldTransform(mesh);
    const p = this.#params;
    p.set(this.#matrix.multiplyMatrices(this.#viewProjection, world).elements);
    p.set(world.elements, 16);
    const normals = this.#normal.getNormalMatrix(world).elements;
    for (let i = 0; i < 3; i++)
      p.set(normals.subarray(i * 3, i * 3 + 3), 32 + i * 4);
    const material = mesh.material;
    p.fill(0, 52);
    p[54] = -1;
    p.set(
      material instanceof StandardMaterial
        ? material.baseColor
        : material.color,
      44,
    );
    if (material instanceof StandardMaterial)
      writeVisibilityStandard(p, material);
    p[47] *= opacity * mesh.material.opacity;
    p[48] = this.#width;
    p[49] = this.#height;
    const flags = new Uint32Array(p.buffer);
    flags[50] = id;
    flags[51] = Number(
      "vertexColors" in mesh.material && mesh.material.vertexColors,
    );
    let draw = this.#draws.get(mesh);
    if (draw?.streams !== streams) {
      const uniform =
        draw?.uniform ??
        ctx.device.createBuffer({
          size: p.byteLength,
          usage: GPU_BUFFER_USAGE.UNIFORM | GPU_BUFFER_USAGE.COPY_DST,
        });
      const group = ctx.device.createBindGroup({
        layout: this.#geometryLayout!,
        entries: [
          { binding: 0, resource: { buffer: uniform } },
          { binding: 1, resource: { buffer: streams.vertices } },
          { binding: 2, resource: { buffer: streams.indices } },
        ],
      });
      draw = { uniform, group, streams };
      this.#draws.set(mesh, draw);
    }
    ctx.device.queue.writeBuffer(draw.uniform, 0, p);
    return draw;
  }
  // Project all eight local box corners. A box crossing the eye plane can fill the viewport.
  #scissor(g: BufferGeometry): [number, number, number, number] {
    const { min, max } = g.bounds,
      m = this.#matrix.elements;
    let x0 = this.#width,
      y0 = this.#height,
      x1 = 0,
      y1 = 0;
    for (let i = 0; i < 8; i++) {
      const x = i & 1 ? max.x : min.x,
        y = i & 2 ? max.y : min.y,
        z = i & 4 ? max.z : min.z;
      const w = m[3] * x + m[7] * y + m[11] * z + m[15];
      if (w <= 0) return [0, 0, this.#width, this.#height];
      const sx =
        (0.5 + (0.5 * (m[0] * x + m[4] * y + m[8] * z + m[12])) / w) *
        this.#width;
      const sy =
        (0.5 - (0.5 * (m[1] * x + m[5] * y + m[9] * z + m[13])) / w) *
        this.#height;
      x0 = Math.min(x0, sx);
      x1 = Math.max(x1, sx);
      y0 = Math.min(y0, sy);
      y1 = Math.max(y1, sy);
    }
    const left = Math.max(0, Math.floor(x0 - 1)),
      top = Math.max(0, Math.floor(y0 - 1));
    return [
      left,
      top,
      Math.max(0, Math.min(this.#width, Math.ceil(x1 + 1)) - left),
      Math.max(0, Math.min(this.#height, Math.ceil(y1 + 1)) - top),
    ];
  }
  /** Clears the target, rasterizes nearest opaque primitive IDs and depth, and resolves the winners' material colors. Object IDs start at one in input order. */
  render(
    target: RenderTarget,
    camera: Camera,
    draws: readonly VisibilityDraw[],
    options: { clear?: Readonly<ColorRGBA>; lights?: SceneLights } = {},
  ): void {
    if (this.#disposed) throw new Error("Visibility pass is disposed.");
    const context = this.renderer.visibilityPassContext(target),
      { device, attachment } = context;
    this.#prepare(context);
    camera.updateViewMatrix();
    const reversed = this.renderer.reversedDepthBuffer;
    target.reversedDepthBuffer = reversed;
    copyCameraProjection(
      camera,
      this.#viewProjection,
      reversed ? "reversed-zero-to-one" : "negative-one-to-one",
    ).multiply(camera.viewMatrix);
    const active = new Set<
        Mesh<UnlitMaterial | LitMaterial | StandardMaterial>
      >(),
      geometries = new Set<BufferGeometry>();
    const items = [];
    let litReady = false;
    for (const [index, item] of draws.entries()) {
      const clusters =
        item.source instanceof WebgpuMeshletDraw ? item.source : undefined;
      const mesh = item.source instanceof Mesh ? item.source : item.source.mesh;
      const g = mesh.geometry,
        m = mesh.material;
      if (m.visible === false || m.disposed || g.disposed || !g.drawCount)
        continue;
      if (
        g.mode !== "triangles" ||
        m.transparent ||
        !m.depthTest ||
        !m.depthWrite ||
        !m.colorWrite
      )
        throw new RangeError(
          "Visibility shading requires opaque depth-tested, depth-writing triangle meshes.",
        );
      if (
        m instanceof StandardMaterial &&
        (m.toon ||
          m.transmission > 0 ||
          m.diffuseTransmission > 0 ||
          m.anisotropy > 0 ||
          m.iridescence > 0)
      )
        throw new RangeError(
          "Toon shading, transmission, anisotropy and iridescence require the forward renderer.",
        );
      if (m instanceof LitMaterial && m.shadowOnly)
        throw new RangeError("Shadow-only materials require a shadow pass.");
      if (
        (m instanceof LitMaterial || m instanceof StandardMaterial) &&
        !litReady
      ) {
        let root: Node = mesh;
        while (root.parent) root = root.parent;
        const eye = resolveWorldTransform(camera).elements;
        writeLightUniforms(
          this.#lightValues,
          0,
          options.lights ?? collectSceneLights(root, this.#sceneLights),
          eye[12],
          eye[13],
          eye[14],
        );
        device.queue.writeBuffer(this.#lights!, 0, this.#lightValues);
        litReady = true;
      }
      if (active.has(mesh))
        throw new RangeError(
          "A visibility draw list must contain each mesh only once.",
        );
      let opacity = 1;
      for (let node: Node | null = mesh; node; node = node.parent) {
        if (!node.visible || !node.enabled) {
          opacity = 0;
          break;
        }
        opacity *= node.opacity;
      }
      if (opacity <= 0) continue;
      const map = m.map ? context.texture(m.map) : null;
      if (m.map && !map) continue;
      let maps = 0,
        unavailable = false;
      const entries: GpuBindGroupEntry[] = [];
      if (m instanceof StandardMaterial) {
        const sources = [
          m.metalRoughnessMap,
          m.emissiveMap,
          m.normalMap,
          m.occlusionMap,
          m.specularIntensityMap,
          m.specularColorMap,
          m.clearcoatMap,
          m.clearcoatRoughnessMap,
          m.clearcoatNormalMap,
          m.sheenColorMap,
          m.sheenRoughnessMap,
          m.diffuseRoughnessMap,
        ];
        for (const [i, source] of sources.entries()) {
          if (!source) continue;
          const sample = context.sample(source);
          if (!sample) {
            unavailable = true;
            break;
          }
          maps |= 1 << i;
          entries.push(
            { binding: 2 * i, resource: sample.view },
            { binding: 2 * i + 1, resource: sample.sampler },
          );
        }
      }
      if (unavailable) continue;
      const physical = maps
        ? device.createBindGroup({
            layout: this.#physicalLayout(device, maps),
            entries,
          })
        : null;
      const maskMap =
        m instanceof StandardMaterial && m.alphaCutoff !== null ? map : null;
      if (clusters) {
        if (clusters.renderer !== this.renderer)
          throw new RangeError("Meshlet draw belongs to another renderer.");
        clusters.update(camera, this.#height, item.meshletOptions);
      }
      active.add(mesh);
      geometries.add(g);
      items.push({
        group: this.#state(context, mesh, index + 1, opacity).group,
        scissor: this.#scissor(g),
        clusters,
        physical,
        maskMap,
        idPipeline: this.#pipeline(
          context,
          "id",
          !!maskMap,
          flat,
          0,
          depthCompareFor(m.depthFunc, reversed),
          depthBiasFor(m.polygonOffset, reversed),
        ),
        count: g.drawCount,
        map,
        pipeline: this.#pipeline(
          context,
          "resolve",
          !!map,
          item.shade ??
            (m instanceof LitMaterial
              ? lambert
              : m instanceof StandardMaterial && !m.unlit
                ? standardVisibilityShade
                : flat),
          maps,
        ),
      });
    }
    for (const [mesh, state] of this.#draws)
      if (!active.has(mesh)) {
        state.uniform.destroy();
        this.#draws.delete(mesh);
      }
    for (const [g, streams] of this.#streams)
      if (!geometries.has(g)) {
        streams.vertices.destroy();
        streams.indices.destroy();
        this.#streams.delete(g);
      }
    const encoder = device.createCommandEncoder();
    const ids = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: this.#ids!.createView(),
          loadOp: "clear",
          storeOp: "store",
          clearValue: [0, 0, 0, 0],
        },
      ],
      depthStencilAttachment: {
        view: attachment.depthView!,
        depthLoadOp: "clear",
        depthClearValue: reversed ? 0 : 1,
        depthStoreOp: "store",
      },
    });

    for (const item of items) {
      ids.setPipeline(item.idPipeline);
      ids.setBindGroup(0, item.group);
      if (item.maskMap) ids.setBindGroup(1, item.maskMap);
      if (item.clusters) item.clusters.drawVisibleTriangles(ids);
      else ids.draw(item.count);
    }
    ids.end();
    const resolve = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: attachment.colorView,
          loadOp: "clear",
          storeOp: "store",
          clearValue: options.clear ?? [0, 0, 0, 1],
        },
      ],
    });
    for (const item of items) {
      resolve.setScissorRect(...item.scissor);
      resolve.setPipeline(item.pipeline);
      resolve.setBindGroup(0, item.group);
      resolve.setBindGroup(1, this.#idGroup!);
      if (item.map) resolve.setBindGroup(2, item.map);
      if (item.physical) resolve.setBindGroup(item.map ? 3 : 2, item.physical);
      resolve.draw(3);
    }
    resolve.end();
    device.queue.submit([encoder.finish()]);
  }
  #release(): void {
    for (const s of this.#streams.values()) {
      s.vertices.destroy();
      s.indices.destroy();
    }
    for (const s of this.#draws.values()) s.uniform.destroy();
    this.#lights?.destroy();
    this.#streams.clear();
    this.#draws.clear();
    this.#pipelines.clear();
    this.#physicalLayouts.clear();
    this.#ids?.destroy?.();
    this.#width = this.#height = 0;
  }
  /** Releases owned buffers, cached pipelines and primitive-ID attachment. */
  dispose(): void {
    if (!this.#disposed) {
      this.#release();
      this.#disposed = true;
    }
  }
}
