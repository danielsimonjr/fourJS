import type { ParameterElement } from "./inspector-parameters.js";

/** Writable RGBA image allocated by the canvas context. */
export interface PreviewImage {
  data: Uint8ClampedArray;
}
/** Canvas operations needed to display and clip GPU readbacks. */
export interface PreviewContext {
  createImageData(width: number, height: number): PreviewImage;
  putImageData(image: unknown, x: number, y: number): void;
  clearRect(x: number, y: number, width: number, height: number): void;
}
/** Inspector host capable of creating a 2D presentation canvas. */
export interface PreviewHost extends ParameterElement {
  ownerDocument: ParameterElement["ownerDocument"] & {
    createElement(
      tag: "canvas",
    ): ParameterElement & { getContext(kind: "2d"): PreviewContext | null };
    defaultView?: { devicePixelRatio?: number } | null;
  };
}
/** A positioned container covering the application's renderer canvas. */
export interface TextureInspectorViewport extends PreviewHost {
  readonly clientWidth: number;
  readonly clientHeight: number;
}

/** Presentation of the selected output in the inspector or over the scene viewport. */
export type TextureInspectorMode = "preview" | "split" | "fullscreen";

/** Owns the viewer's optional overlay and divider. The renderer's canvas stays under the transparent half. */
export class TextureInspectorDisplay {
  readonly context: PreviewContext;
  readonly canvas: ParameterElement;
  readonly #slider: ParameterElement;
  readonly #modeSelect: ParameterElement;
  #frame?: PreviewImage;
  #width = 0;
  #height = 0;
  #mode: TextureInspectorMode = "preview";
  constructor(
    readonly viewport: TextureInspectorViewport,
    controls: ParameterElement,
    readonly onChange: () => void,
  ) {
    const doc = viewport.ownerDocument,
      canvas = doc.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context)
      throw new Error("Texture inspector requires a 2D overlay canvas.");
    this.context = context;
    this.canvas = canvas;
    canvas.setAttribute("aria-label", "Scene comparison");
    canvas.setAttribute(
      "style",
      "position:absolute;inset:0;width:100%;height:100%;pointer-events:none",
    );
    this.#modeSelect = doc.createElement("select");
    this.#modeSelect.setAttribute("aria-label", "Texture display");
    for (const [value, label] of [
      ["preview", "Preview"],
      ["split", "Split screen"],
      ["fullscreen", "Fullscreen view"],
    ]) {
      const option = doc.createElement("option");
      option.value = value;
      option.textContent = label;
      this.#modeSelect.append(option);
    }
    this.#slider = doc.createElement("input");
    this.#slider.setAttribute("type", "range");
    this.#slider.setAttribute("aria-label", "Split position");
    this.#slider.setAttribute("min", "0");
    this.#slider.setAttribute("max", "100");
    this.#slider.setAttribute("step", "0.1");
    this.#slider.value = "50";
    this.canvas.hidden = this.#slider.hidden = true;
    viewport.append(canvas);
    controls.append(this.#modeSelect, this.#slider);
    this.#modeSelect.addEventListener("change", this.#changeMode);
    this.#slider.addEventListener("input", this.#paint);
  }
  get mode(): TextureInspectorMode {
    return this.#mode;
  }
  #changeMode = () =>
    this.setMode(this.#modeSelect.value as TextureInspectorMode);
  setMode(mode: TextureInspectorMode) {
    if (mode !== "preview" && mode !== "fullscreen" && mode !== "split")
      throw new RangeError("Unknown texture display mode.");
    if (this.#mode === mode) return;
    this.#mode = mode;
    this.#modeSelect.value = mode;
    this.canvas.hidden = mode === "preview";
    this.#slider.hidden = mode !== "split";
    this.#slider.value = "50";
    this.clear();
    this.onChange();
  }
  resize(): readonly [number, number] {
    const pixelRatio =
      this.viewport.ownerDocument.defaultView?.devicePixelRatio || 1;
    const width = Math.max(
        1,
        Math.round(this.viewport.clientWidth * pixelRatio),
      ),
      height = Math.max(1, Math.round(this.viewport.clientHeight * pixelRatio));
    if (width !== this.#width || height !== this.#height) {
      this.#width = width;
      this.#height = height;
      this.#frame = undefined;
      this.canvas.setAttribute("width", String(width));
      this.canvas.setAttribute("height", String(height));
    }
    return [width, height];
  }
  present(frame: PreviewImage) {
    this.#frame = frame;
    this.#paint();
  }
  clear() {
    this.#frame = undefined;
    this.context.clearRect(0, 0, this.#width, this.#height);
  }
  #paint = () => {
    if (!this.#frame) return;
    this.context.putImageData(this.#frame, 0, 0);
    if (this.#mode === "split") {
      const left = Math.ceil(
        (this.#width * Number(this.#slider.value)) / 100 - 0.5,
      );
      this.context.clearRect(0, 0, left, this.#height);
    }
  };
  dispose() {
    this.#modeSelect.removeEventListener("change", this.#changeMode);
    this.#slider.removeEventListener("input", this.#paint);
    this.canvas.remove();
    this.#frame = undefined;
  }
}
