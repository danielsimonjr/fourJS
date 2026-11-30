import { parseColorRGB, srgbToLinearRGB } from "@fourjs/math";
/** DOM element accepted by a native HTMLMesh. The element remains owned by its document. */
export interface HtmlMeshElement {
  readonly ownerDocument: object;
  getBoundingClientRect(): {
    left: number;
    top: number;
    width: number;
    height: number;
  };
}

interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}
/** Layout and input operations needed to paint and dispatch within a source subtree. */
export interface HtmlNode extends HtmlMeshElement {
  nodeType: number;
  nodeName: string;
  nodeValue: string | null;
  childNodes: ArrayLike<HtmlNode>;
  type: string;
  value: string;
  min: string;
  max: string;
  checked: boolean;
  addEventListener(type: string, fn: () => void): void;
  removeEventListener(type: string, fn: () => void): void;
  dispatchEvent(event: object): boolean;
  focus(): void;
}
interface HtmlCanvas {
  width: number;
  height: number;
  getContext(kind: "2d"): Paint | null;
}
interface Paint {
  fillStyle: string;
  strokeStyle: string;
  lineWidth: number;
  font: string;
  textBaseline: string;
  textAlign: string;
  save(): void;
  restore(): void;
  beginPath(): void;
  roundRect(x: number, y: number, w: number, h: number, r: number): void;
  rect(x: number, y: number, w: number, h: number): void;
  clip(): void;
  fill(): void;
  stroke(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  clearRect(x: number, y: number, w: number, h: number): void;
  fillText(text: string, x: number, y: number): void;
  drawImage(image: object, x: number, y: number, w: number, h: number): void;
  getImageData(
    x: number,
    y: number,
    w: number,
    h: number,
  ): { data: Uint8ClampedArray };
}
type Style = Record<string, string>;
/** Owner-document services used to create the raster surface and forward events in the source realm. */
export interface HtmlDocument {
  createElement(tag: "canvas"): HtmlCanvas;
  createRange(): {
    selectNodeContents(node: object): void;
    getBoundingClientRect(): Rect;
  };
  defaultView: {
    getComputedStyle(el: object): Style;
    MouseEvent: new (type: string, init: object) => object;
    Event: new (type: string, init: object) => object;
    MutationObserver: new (fn: () => void) => {
      observe(el: object, opts: object): void;
      disconnect(): void;
    };
    dispatchEvent(event: object): boolean;
  };
}

function rounded(
  ctx: Paint,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.max(0, r) || 0);
}
function text(ctx: Paint, style: Style, str: string, x: number, y: number) {
  ctx.font = style.fontWeight + " " + style.fontSize + " " + style.fontFamily;
  ctx.fillStyle = style.color;
  ctx.textBaseline = "top";
  ctx.fillText(
    style.textTransform === "uppercase" ? str.toUpperCase() : str,
    x,
    y + parseFloat(style.fontSize) * 0.1,
  );
}
function control(
  ctx: Paint,
  n: HtmlNode,
  s: Style,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  const color = s.accentColor === "auto" ? s.color : s.accentColor;
  const [r, g, b] = srgbToLinearRGB(parseColorRGB(color), [0, 0, 0]);
  const ink =
    Math.sqrt(0.299 * r * r + 0.587 * g * g + 0.114 * b * b) < 0.5
      ? "white"
      : "#111111";
  const label = (str: string) =>
    text(
      ctx,
      s,
      str,
      x + parseFloat(s.paddingLeft),
      y + parseFloat(s.paddingTop),
    );
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  if (n.type === "checkbox" || n.type === "radio") {
    rounded(ctx, x, y, w, h, n.type === "radio" ? h : 2);
    ctx.fillStyle = n.checked && n.type === "checkbox" ? color : "white";
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.fill();
    ctx.stroke();
    if (n.checked && n.type === "radio") {
      rounded(ctx, x + 2, y + 2, w - 4, h - 4, h);
      ctx.fillStyle = color;
      ctx.fill();
    }
    if (n.checked && n.type === "checkbox") {
      ctx.textAlign = "center";
      text(
        ctx,
        {
          ...s,
          fontWeight: "bold",
          fontSize: h + "px",
          fontFamily: s.fontFamily,
          color: ink,
        },
        "✔",
        x + w / 2,
        y,
      );
    }
  } else if (n.type === "range") {
    const ratio =
      (Number(n.value) - Number(n.min || 0)) /
      (Number(n.max || 100) - Number(n.min || 0));
    const off = Math.min(1, Math.max(0, ratio)) * (w - h);
    rounded(ctx, x, y + h / 4, w, h / 2, h / 4);
    ctx.fillStyle = ink;
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.stroke();
    rounded(ctx, x, y + h / 4, off + h / 2, h / 2, h / 4);
    ctx.fillStyle = color;
    ctx.fill();
    rounded(ctx, x + off, y, h, h, h / 2);
    ctx.fill();
  } else if (
    ["text", "number", "email", "password", "color"].includes(n.type)
  ) {
    label(n.type === "password" ? "*".repeat(n.value.length) : n.value);
  }
  ctx.restore();
}
/** Paints laid-out DOM text, decorated boxes, images, canvases and common input controls. */
export function paintHtml(root: HtmlNode, doc: HtmlDocument, ctx: Paint) {
  const offset = root.getBoundingClientRect(),
    range = doc.createRange();
  ctx.clearRect(0, 0, offset.width, offset.height);
  function draw(n: HtmlNode, parent?: Style) {
    if (n.nodeType === 3 && parent) {
      const value = (n.nodeValue ?? "").trim();
      if (value) {
        range.selectNodeContents(n);
        const r = range.getBoundingClientRect();
        text(
          ctx,
          parent,
          value,
          r.left - offset.left - 0.5,
          r.top - offset.top - 0.5,
        );
      }
      return;
    }
    if (n.nodeType !== 1 || n.nodeName === "SCRIPT") return;
    const s = doc.defaultView.getComputedStyle(n);
    if (s.display === "none" || s.visibility === "hidden") return;
    const r = n.getBoundingClientRect(),
      x = r.left - offset.left - 0.5,
      y = r.top - offset.top - 0.5,
      w = r.width,
      h = r.height;
    if (n.nodeName === "CANVAS" || n.nodeName === "IMG") {
      ctx.drawImage(n, x, y, w, h);
      return;
    }
    rounded(ctx, x, y, w, h, parseFloat(s.borderRadius));
    ctx.fillStyle = s.backgroundColor;
    ctx.fill();
    const sides = ["Top", "Right", "Bottom", "Left"];
    const stroke = (side: string) => {
      ctx.strokeStyle = s["border" + side + "Color"];
      ctx.lineWidth = parseFloat(s["border" + side + "Width"]);
      ctx.stroke();
    };
    if (
      sides.every((side) =>
        ["Width", "Style", "Color"].every(
          (key) => s["border" + side + key] === s["borderTop" + key],
        ),
      )
    ) {
      if (parseFloat(s.borderTopWidth) > 0 && s.borderTopStyle !== "none")
        stroke("Top");
    } else {
      const xy = [
        [x, y, x + w, y],
        [x + w, y, x + w, y + h],
        [x, y + h, x + w, y + h],
        [x, y, x, y + h],
      ];
      sides.forEach((side, i) => {
        if (
          parseFloat(s["border" + side + "Width"]) > 0 &&
          s["border" + side + "Style"] !== "none"
        ) {
          ctx.beginPath();
          ctx.moveTo(xy[i][0], xy[i][1]);
          ctx.lineTo(xy[i][2], xy[i][3]);
          stroke(side);
        }
      });
    }
    if (n.nodeName === "INPUT") control(ctx, n, s, x, y, w, h);
    ctx.save();
    if (s.overflow === "hidden" || s.overflow === "auto") {
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.clip();
    }
    for (const child of Array.from(n.childNodes)) draw(child, s);
    ctx.restore();
  }
  draw(root);
}
/** Routes normalized upper-left UV coordinates through the source subtree. */
export function dispatchHtml(
  root: HtmlNode,
  doc: HtmlDocument,
  type: string,
  u: number,
  v: number,
) {
  const bounds = root.getBoundingClientRect(),
    clientX = bounds.left + u * bounds.width,
    clientY = bounds.top + v * bounds.height;
  const view = doc.defaultView,
    mouse = () => new view.MouseEvent(type, { view, clientX, clientY });
  view.dispatchEvent(mouse());
  function visit(node: HtmlNode) {
    if (node.nodeType !== 1) return;
    const r = node.getBoundingClientRect();
    if (
      clientX > r.left &&
      clientX < r.left + r.width &&
      clientY > r.top &&
      clientY < r.top + r.height
    ) {
      node.dispatchEvent(mouse());
      if (
        node.nodeName === "INPUT" &&
        (type === "mousedown" || type === "click")
      ) {
        if (node.type === "range") {
          const min = Number(node.min || 0),
            max = Number(node.max || 100);
          node.value = String(
            min + ((max - min) * (clientX - r.left)) / r.width,
          );
          node.dispatchEvent(new view.Event("input", { bubbles: true }));
        } else if (["text", "number", "email", "password"].includes(node.type))
          node.focus();
      }
    }
    for (const child of Array.from(node.childNodes)) visit(child);
  }
  visit(root);
}
