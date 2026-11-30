import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { CanvasTexture, Mesh } from "@fourjs/render";
import {
  dispatchHtml,
  paintHtml,
  type HtmlMeshElement,
  type HtmlNode,
  type HtmlDocument,
} from "./html-mesh-dom.js";
import type {} from "./interactive-group.js";

/** A textured GUI plane that repaints DOM changes and forwards texture-relative clicks back to its source. */
export class HTMLMesh extends Mesh<UnlitMaterial> {
  readonly #dispose: () => void;
  readonly #update: () => void;
  constructor(element: HtmlMeshElement) {
    const root = element as HtmlNode,
      doc = element.ownerDocument as HtmlDocument,
      canvas = doc.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error("HTMLMesh requires a 2D canvas context.");
    const size = () => {
      const { width, height } = root.getBoundingClientRect();
      return { width: Math.trunc(width), height: Math.trunc(height) };
    };
    let dimensions = size();
    const texture = new CanvasTexture(
      {
        get width() {
          return dimensions.width;
        },
        get height() {
          return dimensions.height;
        },
        origin: "top-left",
        paint() {
          canvas.width = dimensions.width;
          canvas.height = dimensions.height;
          paintHtml(root, doc, ctx);
        },
        readPixels(out) {
          out.set(
            ctx.getImageData(0, 0, dimensions.width, dimensions.height).data,
          );
        },
      },
      { filter: "linear", minFilter: "linear", anisotropy: 16, mipmaps: false },
    );
    try {
      texture.update();
    } catch (error) {
      texture.dispose();
      throw error;
    }
    const material = new UnlitMaterial({ map: texture, transparent: true });
    const geometry = planeGeometry({
      width: dimensions.width * 0.001,
      height: dimensions.height * 0.001,
    });
    super(geometry, material);
    let timer: ReturnType<typeof setTimeout> | undefined,
      disposed = false;
    this.#update = () => {
      if (disposed) return;
      clearTimeout(timer);
      timer = undefined;
      const next = size();
      if (next.width < 1 || next.height < 1) return;
      dimensions = next;
      texture.resize();
      texture.invalidate();
      texture.update();
    };
    const schedule = () => {
      timer ??= setTimeout(this.#update, 16);
    };
    const observer = new doc.defaultView.MutationObserver(schedule);
    observer.observe(root, {
      attributes: true,
      childList: true,
      subtree: true,
      characterData: true,
    });
    root.addEventListener("input", schedule);
    root.addEventListener("change", schedule);
    const off = this.on("surfaceinteraction", ({ type, data }) => {
      if (
        type === "mousedown" ||
        type === "mousemove" ||
        type === "mouseup" ||
        type === "click"
      )
        dispatchHtml(root, doc, type, data.x, data.y);
    });
    this.#dispose = () => {
      if (disposed) return;
      disposed = true;
      clearTimeout(timer);
      off();
      observer.disconnect();
      root.removeEventListener("input", schedule);
      root.removeEventListener("change", schedule);
      geometry.dispose();
      material.dispose();
      texture.dispose();
    };
  }
  /** Repaints immediately after programmatic property changes or external layout updates. */
  update() {
    this.#update();
  }
  /** Removes DOM listeners and releases the owned plane, material and texture. */
  dispose() {
    this.#dispose();
  }
}
