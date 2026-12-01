import { planeGeometry } from "@fourjs/geometry";
import {
  integerSampleType,
  NodeMaterialBuilder,
  type MaterialTexture,
  type NodeMaterial,
} from "@fourjs/materials";
import {
  Mesh,
  OUTPUT_TRANSFORM_EFFECT,
  RenderTarget,
  ShaderRenderTexture,
  type GraphEffect,
  type RenderTargetTexture,
  type Renderer,
  type ScreenEffectRenderer,
} from "@fourjs/render";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import type { ParameterElement } from "./inspector-parameters.js";

import {
  TextureInspectorDisplay,
  type PreviewHost,
  type PreviewContext,
  type TextureInspectorMode,
  type TextureInspectorViewport,
} from "./inspector-texture-display.js";
export type {
  TextureInspectorMode,
  TextureInspectorViewport,
} from "./inspector-texture-display.js";

/** Renderer used by the scene owning the previewed textures. */
export interface TexturePreviewRenderer
  extends Pick<Renderer, "render">, ScreenEffectRenderer {
  readPixels(target: RenderTarget): Promise<ArrayBuffer>;
}
interface GraphPreview {
  pass: ShaderRenderTexture;
  source: RenderTargetTexture;
}

/** Browses native textures, renderer-owned color attachments and live screen shader outputs. */
export class TextureInspector {
  readonly #select: ParameterElement;
  readonly #status: ParameterElement;
  readonly #root: ParameterElement;
  readonly #context: PreviewContext;
  readonly #display?: TextureInspectorDisplay;
  readonly #entries = new Map<
    string,
    { texture: MaterialTexture; option: ParameterElement; graph?: GraphPreview }
  >();
  readonly #scene = new Scene();
  readonly #camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  readonly #mesh;
  readonly #colorMaterial: NodeMaterial;
  readonly #integerMaterials = new Map<string, NodeMaterial>();
  readonly #linear: RenderTarget;
  readonly #output: RenderTarget;
  #selected: string | null = null;
  #revision = 0;
  #pending?: { revision: number; done: Promise<void> };
  #disposed = false;
  constructor(
    host: PreviewHost,
    private readonly renderer: TexturePreviewRenderer,
    readonly width = 160,
    readonly height = 160,
    viewport?: TextureInspectorViewport,
  ) {
    if (![width, height].every((n) => Number.isSafeInteger(n) && n > 0))
      throw new RangeError(
        "Texture inspector dimensions must be positive integers.",
      );
    const doc = host.ownerDocument;
    const canvas = doc.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Texture inspector requires a 2D canvas.");
    this.#context = context;
    canvas.setAttribute("width", String(width));
    canvas.setAttribute("height", String(height));
    canvas.setAttribute("aria-label", "Texture preview");
    this.#root = doc.createElement("div");
    this.#select = doc.createElement("select");
    this.#select.setAttribute("aria-label", "Texture");
    this.#status = doc.createElement("output");
    this.#status.setAttribute("aria-live", "polite");
    this.#root.append(this.#select, canvas, this.#status);
    if (viewport)
      this.#display = new TextureInspectorDisplay(viewport, this.#root, () => {
        this.#revision++;
        void this.refresh().catch(() => {});
      });
    host.append(this.#root);
    this.#select.addEventListener("change", this.#choose);
    this.#linear = new RenderTarget({
      width,
      height,
      depth: false,
      format: "rgba16float",
    });
    this.#output = new RenderTarget({
      width,
      height,
      depth: false,
      colorSpace: "srgb",
    });
    const graph = new NodeMaterialBuilder();
    graph.output.color = graph.vec4(
      graph.sampler("preview", graph.uv()).swizzle("xyz"),
      1,
    );
    this.#colorMaterial = graph.build();
    this.#mesh = new Mesh(
      planeGeometry({ width: 2, height: 2 }),
      this.#colorMaterial,
    );
    this.#camera.position.z = 2;
    this.#scene.add(this.#mesh, this.#camera);
  }
  #bindPreview(texture: MaterialTexture | null) {
    const previous = this.#mesh.material;
    previous.setTexture(previous.reflection.textures[0]!.name, null);
    if (!texture) return;

    let material = this.#colorMaterial;
    const format = texture.format;
    if (format && integerSampleType(format)) {
      let integer = this.#integerMaterials.get(format);
      if (!integer) {
        const graph = new NodeMaterialBuilder();
        const pixel = graph.uv().multiply(graph.uniform("sourceSize", "vec2"));
        const texel = graph.integerTexel(texture, pixel);
        const rgb = texel.swizzle(format === "r32uint" ? "xxx" : "xyz");
        graph.output.color = graph.vec4(rgb, 1);
        integer = graph.build();
        this.#integerMaterials.set(format, integer);
      }
      integer.setUniform("sourceSize", [texture.width, texture.height]);
      material = integer;
    }
    material.setTexture(material.reflection.textures[0]!.name, texture);
    this.#mesh.material = material;
  }

  #choose = () => {
    void this.select(this.#select.value ?? "").catch(() => {});
  };
  /** Changes between the thumbnail, a movable split and the full scene viewport. */
  setDisplay(mode: TextureInspectorMode): Promise<void> {
    if (this.#disposed || (!this.#display && mode !== "preview"))
      return Promise.reject(
        new Error("Texture display requires a live inspector viewport."),
      );
    this.#display?.setMode(mode);
    return this.refresh();
  }
  /** Selected entry name, or null when empty. */
  get selected(): string | null {
    return this.#selected;
  }
  /** Registers a named source. Registering the same name replaces its live texture. */
  add(name: string, texture: MaterialTexture): void {
    if (
      this.#disposed ||
      !name ||
      texture.disposed ||
      (texture.dimension ?? "2d") !== "2d"
    )
      throw new RangeError(
        "Texture inspector requires a named live 2D color texture.",
      );
    this.#register(name, texture);
  }

  /** Previews a screen graph at its source attachment's resolution. Uniforms and source contents are read on each refresh. */
  addGraph(
    name: string,
    effect: GraphEffect,
    source: RenderTargetTexture,
  ): void {
    if (this.#disposed || !name || source.disposed)
      throw new RangeError(
        "Texture inspector requires a named graph with a live source.",
      );
    const pass = new ShaderRenderTexture(effect);
    this.#register(name, pass.target.colorTexture, { pass, source });
  }

  #releaseGraph(graph?: GraphPreview) {
    if (!graph) return;
    if (this.#pending) {
      const release = () => graph.pass.dispose();
      void this.#pending.done.then(release, release);
    } else graph.pass.dispose();
  }

  #register(name: string, texture: MaterialTexture, graph?: GraphPreview) {
    let entry = this.#entries.get(name);
    if (entry) {
      this.#releaseGraph(entry.graph);
      entry.texture = texture;
      entry.graph = graph;
    } else {
      const option = this.#root.ownerDocument.createElement("option");
      option.textContent = name;
      option.value = name;
      entry = { texture, option, graph };
      this.#entries.set(name, entry);
      this.#select.append(option);
    }
    if (this.#selected === null || this.#selected === name)
      void this.select(name).catch(() => {});
  }
  /** Removes the registration while preserving the source texture. */
  remove(name: string): void {
    const entry = this.#entries.get(name);
    if (!entry) return;
    this.#entries.delete(name);
    this.#releaseGraph(entry.graph);
    entry.option.remove();
    if (this.#selected === name)
      void this.select(this.#entries.keys().next().value ?? null).catch(
        () => {},
      );
  }
  /** Selects a named source and presents its current GPU contents. */
  select(name: string | null): Promise<void> {
    if (this.#disposed || (name !== null && !this.#entries.has(name)))
      return Promise.reject(new RangeError("Unknown texture inspector entry."));
    this.#selected = name;
    if (name === null) this.#bindPreview(null);
    this.#select.value = name ?? "";
    this.#revision++;
    this.#context.clearRect(0, 0, this.width, this.height);
    this.#display?.clear();
    this.#status.textContent = "";
    return this.refresh();
  }
  /** Samples the selected source again. Concurrent requests for one selection share a readback. */
  refresh(): Promise<void> {
    const revision = this.#revision;
    if (this.#disposed || this.#selected === null) return Promise.resolve();
    if (this.#pending?.revision === revision) return this.#pending.done;
    const { texture, graph } = this.#entries.get(this.#selected)!;
    const previous = this.#pending?.done;
    const done = Promise.resolve(previous)
      .catch(() => {})
      .then(async () => {
        if (revision !== this.#revision) return;
        if (graph) graph.pass.update(this.renderer, graph.source);
        if (texture.disposed) throw new Error("Selected texture is disposed.");
        const display =
          this.#display?.mode === "preview" ? undefined : this.#display;
        const [width, height] = display?.resize() ?? [this.width, this.height];
        const context = display?.context ?? this.#context;
        if (width !== this.#output.width || height !== this.#output.height) {
          this.#linear.resize(width, height);
          this.#output.resize(width, height);
        }
        const ratio = display
          ? 1
          : texture.width / texture.height / (width / height);
        this.#mesh.scale.set(Math.min(1, ratio), Math.min(1, 1 / ratio), 1);
        this.#bindPreview(texture);
        resolveWorldTransforms(this.#scene);
        this.renderer.render(
          this.#scene,
          [
            {
              ...createFullscreenViewport(this.#camera),
              clearColor: [0, 0, 0, 0],
            },
          ],
          undefined,
          this.#linear,
        );
        this.renderer.renderEffect({
          kind: "effect",
          source: this.#linear.colorTexture,
          target: this.#output,
          effect: OUTPUT_TRANSFORM_EFFECT,
        });
        const bytes = new Uint8Array(
          await this.renderer.readPixels(this.#output),
        );
        if (revision !== this.#revision) return;
        const img = context.createImageData(width, height),
          stride = width * 4;
        for (let y = 0; y < height; y++)
          img.data.set(
            bytes.subarray(y * stride, (y + 1) * stride),
            (height - 1 - y) * stride,
          );
        if (display) display.present(img);
        else context.putImageData(img, 0, 0);
        this.#status.textContent = texture.width + " × " + texture.height;
      })
      .catch((error: unknown) => {
        if (revision === this.#revision) {
          this.#context.clearRect(0, 0, this.width, this.height);
          this.#display?.clear();
          this.#status.textContent = String(error);
        }
        throw error;
      })
      .finally(() => {
        if (this.#pending?.revision === revision) this.#pending = undefined;
      });
    this.#pending = { revision, done };
    return done;
  }
  /** Removes the panel and releases its preview targets after outstanding readbacks finish. */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#revision++;
    this.#selected = null;
    for (const entry of this.#entries.values()) this.#releaseGraph(entry.graph);
    this.#entries.clear();
    this.#select.removeEventListener("change", this.#choose);
    this.#display?.dispose();
    this.#root.remove();
    const release = () => {
      this.#bindPreview(null);
      this.#colorMaterial.dispose();
      for (const material of this.#integerMaterials.values())
        material.dispose();
      this.#integerMaterials.clear();
      this.#mesh.geometry.dispose();
      this.#mesh.dispose();
      this.#linear.dispose();
      this.#output.dispose();
    };
    if (this.#pending) void this.#pending.done.then(release, release);
    else release();
  }
}
