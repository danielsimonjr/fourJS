import { planeGeometry } from "@fourjs/geometry";
import {
  integerSampleType,
  shaderTextureValueType,
  NodeMaterialBuilder,
  type MaterialTexture,
  type NodeMaterial,
  type ShaderExpression,
} from "@fourjs/materials";
import {
  Mesh,
  OUTPUT_TRANSFORM_EFFECT,
  SHADOW_CUBE_FACES,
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
import { createInspectorExpression } from "./inspector-expression.js";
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
interface PreviewEntry {
  texture: MaterialTexture;
  option: ParameterElement;
  preview?: PreviewPass;
  layer: number;
}

function supportsPreview(texture: MaterialTexture): boolean {
  const dimension = texture.dimension ?? "2d";
  return (
    dimension === "2d" ||
    (dimension === "cube" && !integerSampleType(texture.format)) ||
    ((dimension === "array" || dimension === "3d") &&
      !integerSampleType(texture.format) &&
      Number.isSafeInteger(texture.depth) &&
      (texture.depth ?? 0) > 0)
  );
}

function createPreviewMaterial(
  texture?: MaterialTexture,
  channels = "xyz",
): NodeMaterial {
  const graph = new NodeMaterialBuilder();
  let sample;
  if (texture && integerSampleType(texture.format)) {
    const pixel = graph.uv().multiply(graph.uniform("sourceSize", "vec2"));
    sample = graph.integerTexel(texture, pixel);
  } else if (texture?.dimension === "cube") {
    const xy = graph.uv().multiply(2).subtract(1);
    const direction = graph
      .uniform("forward", "vec3")
      .add(graph.uniform("right", "vec3").multiply(xy.swizzle("x")))
      .add(graph.uniform("up", "vec3").multiply(xy.swizzle("y")));
    sample = graph.sampler("preview", direction, "cube");
  } else if (texture?.dimension === "array" || texture?.dimension === "3d") {
    const coordinate = graph.vec3(graph.uv(), graph.uniform("layer", "float"));
    sample = graph.sampler("preview", coordinate, texture.dimension);
  } else {
    sample = graph.sampler("preview", graph.uv());
  }
  graph.output.color = graph.vec4(sample.swizzle(channels), 1);
  return graph.build();
}

interface PreviewPass {
  update(width: number, height: number): void;
  dispose(): void;
}

/** Browses textures, renderer-owned attachments, screen graphs and material expressions. */
export class TextureInspector {
  readonly #select: ParameterElement;
  readonly #status: ParameterElement;
  readonly #root: ParameterElement;
  readonly #context: PreviewContext;
  readonly #display?: TextureInspectorDisplay;
  readonly #entries = new Map<string, PreviewEntry>();
  readonly #layerLabel: ParameterElement;
  readonly #layerCaption: ParameterElement;
  readonly #layer: ParameterElement;
  readonly #face: ParameterElement;
  readonly #faceLabel: ParameterElement;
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
  readonly #previewMaterials = new Map<string, NodeMaterial>();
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
    this.#layerLabel = doc.createElement("label");
    this.#layerCaption = doc.createElement("span");
    this.#layerLabel.hidden = true;
    this.#layer = doc.createElement("input");
    this.#layer.setAttribute("type", "number");
    this.#layer.setAttribute("aria-label", "Array layer");
    this.#layer.setAttribute("min", "0");
    this.#layer.setAttribute("step", "1");
    this.#faceLabel = doc.createElement("label");
    this.#faceLabel.textContent = "Cube face";
    this.#faceLabel.hidden = true;
    this.#face = doc.createElement("select");
    this.#face.setAttribute("aria-label", "Cube face");
    for (const [index, name] of [
      "+X",
      "−X",
      "+Y",
      "−Y",
      "+Z",
      "−Z",
    ].entries()) {
      const option = doc.createElement("option");
      option.value = String(index);
      option.textContent = name;
      this.#face.append(option);
    }
    this.#layerLabel.append(this.#layerCaption, this.#layer);
    this.#faceLabel.append(this.#face);
    this.#root.append(this.#faceLabel, this.#layerLabel);
    this.#layer.addEventListener("change", this.#chooseLayer);
    this.#face.addEventListener("change", this.#chooseLayer);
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
    const material = createPreviewMaterial();
    this.#previewMaterials.set("2d-xyz", material);
    this.#mesh = new Mesh(planeGeometry({ width: 2, height: 2 }), material);
    this.#camera.position.z = 2;
    this.#scene.add(this.#mesh, this.#camera);
  }
  #bindPreview(texture: MaterialTexture | null, layer = 0) {
    const previous = this.#mesh.material;
    previous.setTexture(previous.reflection.textures[0].name, null);
    if (!texture) return;

    const integer = integerSampleType(texture.format);
    const dimension = texture.dimension ?? "2d";
    const type = shaderTextureValueType(texture);
    const channels =
      type === "float" || type === "uint" || type === "int" ? "xxx" : "xyz";
    const key = (integer ?? dimension) + "-" + channels;
    let material = this.#previewMaterials.get(key);
    if (!material) {
      material = createPreviewMaterial(texture, channels);
      this.#previewMaterials.set(key, material);
    }
    if (integer)
      material.setUniform("sourceSize", [texture.width, texture.height]);
    if (dimension === "cube") {
      const basis = SHADOW_CUBE_FACES[layer];
      material.setUniform("forward", basis.forward);
      material.setUniform("right", basis.right);
      material.setUniform("up", basis.up);
    } else if (dimension === "array" || dimension === "3d") {
      const coordinate =
        dimension === "array" ? layer : (layer + 0.5) / texture.depth!;
      material.setUniform("layer", coordinate);
    }
    material.setTexture(material.reflection.textures[0].name, texture);
    this.#mesh.material = material;
  }

  #syncLayer(entry?: PreviewEntry) {
    const dimension = entry?.texture.dimension;
    const cube = dimension === "cube";
    const layered = cube || dimension === "array" || dimension === "3d";
    this.#layerLabel.hidden = !layered || cube;
    this.#faceLabel.hidden = !cube;
    if (entry && layered) {
      if (cube) {
        entry.layer = Math.min(entry.layer, 5);
        this.#face.value = String(entry.layer);
        return;
      }
      const caption = dimension === "array" ? "Array layer" : "Volume slice";
      this.#layer.setAttribute("aria-label", caption);
      this.#layerCaption.textContent = caption;
      const last = (entry.texture.depth ?? 1) - 1;
      entry.layer = Math.min(entry.layer, last);
      this.#layer.setAttribute("max", String(last));
      this.#layer.value = String(entry.layer);
    }
  }
  #chooseLayer = () => {
    const value = this.#faceLabel.hidden ? this.#layer.value : this.#face.value;
    void this.setLayer(value ? Number(value) : NaN).catch(() =>
      this.#syncLayer(
        this.#selected === null ? undefined : this.#entries.get(this.#selected),
      ),
    );
  };
  /** Selects a zero-based array layer, volume depth slice or cube face and refreshes its preview. */
  setLayer(layer: number): Promise<void> {
    const entry =
      this.#selected === null ? undefined : this.#entries.get(this.#selected);
    if (
      !entry ||
      (entry.texture.dimension !== "array" &&
        entry.texture.dimension !== "3d" &&
        entry.texture.dimension !== "cube") ||
      !Number.isSafeInteger(layer) ||
      layer < 0 ||
      layer >=
        (entry.texture.dimension === "cube" ? 6 : (entry.texture.depth ?? 0))
    )
      return Promise.reject(
        new RangeError(
          "Expected a selected array, volume or cube texture and an in-range layer index.",
        ),
      );
    entry.layer = layer;
    return this.select(this.#selected);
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
      !supportsPreview(texture)
    )
      throw new RangeError(
        "Texture inspector requires a named live 2D texture or a non-integer array, volume or cube texture.",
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
    this.#register(name, pass.target.colorTexture, {
      update: () => pass.update(this.renderer, source),
      dispose: () => pass.dispose(),
    });
  }

  /** Preview a named shader expression on a quad using the source material's current bindings. */
  addExpression(
    name: string,
    source: NodeMaterial,
    nodeId: number,
    present?: (value: ShaderExpression) => ShaderExpression,
  ): void {
    if (this.#disposed || !name)
      throw new RangeError(
        "A live inspector and expression name are required.",
      );
    const { material, sync } = createInspectorExpression(
      source,
      nodeId,
      present,
    );
    const target = new RenderTarget({
      width: this.width,
      height: this.height,
      depth: false,
      format: "rgba16float",
    });
    this.#register(name, target.colorTexture, {
      update: (width, height) => {
        sync();
        if (target.width !== width || target.height !== height)
          target.resize(width, height);
        this.#draw(target, 1, material);
      },
      dispose: () => {
        material.dispose();
        target.dispose();
      },
    });
  }

  #releasePreview(preview?: PreviewPass) {
    if (!preview) return;
    if (this.#pending) {
      const release = () => preview.dispose();
      void this.#pending.done.then(release, release);
    } else preview.dispose();
  }

  #register(name: string, texture: MaterialTexture, preview?: PreviewPass) {
    let entry = this.#entries.get(name);
    if (entry) {
      this.#releasePreview(entry.preview);
      entry.texture = texture;
      entry.preview = preview;
    } else {
      const option = this.#root.ownerDocument.createElement("option");
      option.textContent = name;
      option.value = name;
      entry = { texture, option, preview, layer: 0 };
      this.#entries.set(name, entry);
      this.#select.append(option);
    }
    if (this.#selected === null || this.#selected === name)
      void this.select(name).catch(() => {});
  }
  /** Removes the registration while preserving its source resources. */
  remove(name: string): void {
    const entry = this.#entries.get(name);
    if (!entry) return;
    this.#entries.delete(name);
    this.#releasePreview(entry.preview);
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
    this.#syncLayer(name === null ? undefined : this.#entries.get(name));
    this.#revision++;
    this.#context.clearRect(0, 0, this.width, this.height);
    this.#display?.clear();
    this.#status.textContent = "";
    return this.refresh();
  }
  #draw(target: RenderTarget, ratio: number, material: NodeMaterial) {
    const previous = this.#mesh.material;
    this.#mesh.material = material;
    try {
      this.#mesh.scale.set(Math.min(1, ratio), Math.min(1, 1 / ratio), 1);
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
        target,
      );
    } finally {
      this.#mesh.material = previous;
    }
  }

  /** Samples the selected source again. Concurrent requests for one selection share a readback. */
  refresh(): Promise<void> {
    const revision = this.#revision;
    if (this.#disposed || this.#selected === null) return Promise.resolve();
    if (this.#pending?.revision === revision) return this.#pending.done;
    const entry = this.#entries.get(this.#selected)!;
    const { texture, preview } = entry;
    const previous = this.#pending?.done;
    const done = Promise.resolve(previous)
      .catch(() => {})
      .then(async () => {
        if (revision !== this.#revision) return;
        if (texture.disposed) throw new Error("Selected texture is disposed.");
        if (!supportsPreview(texture))
          throw new Error("Unsupported texture preview format or dimension.");
        this.#syncLayer(entry);
        const display =
          this.#display?.mode === "preview" ? undefined : this.#display;
        const [width, height] = display?.resize() ?? [this.width, this.height];
        const context = display?.context ?? this.#context;
        preview?.update(width, height);
        if (width !== this.#output.width || height !== this.#output.height) {
          this.#linear.resize(width, height);
          this.#output.resize(width, height);
        }
        const ratio = display
          ? 1
          : texture.width / texture.height / (width / height);
        this.#bindPreview(texture, entry.layer);
        this.#draw(this.#linear, ratio, this.#mesh.material);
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
    for (const entry of this.#entries.values())
      this.#releasePreview(entry.preview);
    this.#entries.clear();
    this.#select.removeEventListener("change", this.#choose);
    this.#layer.removeEventListener("change", this.#chooseLayer);
    this.#face.removeEventListener("change", this.#chooseLayer);
    this.#display?.dispose();
    this.#root.remove();
    const release = () => {
      this.#bindPreview(null);
      for (const material of this.#previewMaterials.values())
        material.dispose();
      this.#previewMaterials.clear();
      this.#mesh.geometry.dispose();
      this.#mesh.dispose();
      this.#linear.dispose();
      this.#output.dispose();
    };
    if (this.#pending) void this.#pending.done.then(release, release);
    else release();
  }
}
