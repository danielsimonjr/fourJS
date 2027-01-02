interface StyleDocumentLike {
  head?: { appendChild(node: unknown): unknown };
  getElementById(id: string): unknown;
  createElement(tag: string): {
    id: string;
    textContent: string;
    setAttribute?(name: string, value: string): void;
  };
}

const STYLE_ID = "fourjs-compat-lut3d-style";
const STYLE_CSS =
  ".lut3d-card{border-radius:6px;padding:8px;margin-bottom:8px;}" +
  ".lut3d-wheel{border-radius:50%;touch-action:none;cursor:crosshair;}" +
  ".lut3d-curve{display:block;width:100%;height:140px;}";

/** Injects scoped CSS rules for the compatibility color-grading inspector extension. */
export class LUT3DStyle {
  static init(doc?: StyleDocumentLike): void {
    const targetDoc =
      doc ?? (globalThis as { document?: StyleDocumentLike }).document ?? null;
    if (!targetDoc || !targetDoc.head) return;
    if (targetDoc.getElementById(STYLE_ID)) return;
    const style = targetDoc.createElement("style");
    style.id = STYLE_ID;
    style.setAttribute?.("id", STYLE_ID);
    style.textContent = STYLE_CSS;
    targetDoc.head.appendChild(style);
  }
}
