import { Matrix4, Quaternion, Vector2, Vector3, Vector4 } from "@fourjs/math";
import {
  Camera,
  OrthographicCamera,
  PerspectiveCamera,
  Node,
  layersMatch,
  copyCameraProjection,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Minimal live DOM surface used by the CSS renderers. */
export interface CssElement {
  /** Writable inline styles. */
  style: {
    position: string;
    userSelect: string;
    display: string;
    transform: string;
    transformOrigin: string;
    zIndex: string;
    overflow: string;
    width: string;
    height: string;
    pointerEvents: string;
    transformStyle: string;
  };
  /** Current mounting parent. */
  readonly parentNode: unknown;
  /** Document used to create internal wrapper elements. */
  readonly ownerDocument: { createElement(tag: string): CssElement };
  /** Mount an element. */
  append(...children: unknown[]): void;
  /** Remove this element from its parent. */
  remove(): void;
  /** Set an HTML attribute. */
  setAttribute(name: string, value: string): void;
}

// Preserve the browser's HTML element type when DOM declarations are available.
type DefaultElement = typeof globalThis extends {
  HTMLElement: { prototype: infer E extends CssElement };
}
  ? E
  : CssElement;

function div(): CssElement {
  const doc = (globalThis as { document?: CssElement["ownerDocument"] })
    .document;
  if (!doc)
    throw new Error("A CSS renderer requires a DOM element or a document.");
  return doc.createElement("div");
}

class CssObject<E extends CssElement = DefaultElement> extends Node {
  /** Invoked after this element becomes visible and before its transform is written. */
  onBeforeRender?: (
    renderer: CssOverlay<CssElement>,
    scene: Node,
    camera: Camera,
  ) => void;
  /** Invoked after the visible element has been transformed and mounted. */
  onAfterRender?: (
    renderer: CssOverlay<CssElement>,
    scene: Node,
    camera: Camera,
  ) => void;
  constructor(readonly element: E = div() as E) {
    super();
    element.style.position = "absolute";
    element.style.userSelect = "none";
    element.setAttribute("draggable", "false");
  }
}

/** An HTML label anchored to a world-space point and sized in CSS pixels. */
export class CSS2DObject<
  E extends CssElement = DefaultElement,
> extends CssObject<E> {
  /** Fractional anchor measured from the upper-left corner. */
  readonly center = new Vector2(0.5, 0.5);
  /** Counterclockwise rotation in radians. */
  rotation2D = 0;
  /** Higher values are stacked in front of lower ones. */
  renderOrder = 0;
}

/** Optional existing overlay container. */
export interface CssRendererOptions<E extends CssElement = CssElement> {
  /** The renderer only removes children it mounted. */
  element?: E;
}

// Distinct 2D renderers may share one host and draw the same DOM element.
const lastRenderer = /* @__PURE__ */ new WeakMap<CssElement, symbol>();

class CssOverlay<E extends CssElement = DefaultElement> {
  readonly domElement: E;
  private readonly owner = Symbol();
  protected width = 0;
  protected height = 0;
  private mounted = new Set<CssObject<CssElement>>();
  private host?: CssElement;
  private watched = new Map<Node, () => void>();
  constructor({ element = div() as E }: CssRendererOptions<E> = {}) {
    this.domElement = element;
    element.style.overflow = "hidden";
  }
  /** Set the viewport dimensions in CSS pixels. */
  setSize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.domElement.style.width = width + "px";
    this.domElement.style.height = height + "px";
  }
  /** Current viewport dimensions in CSS pixels. */
  getSize() {
    return { width: this.width, height: this.height };
  }
  protected visit<T extends CssObject<CssElement>>(
    root: Node,
    host: CssElement,
    camera: Camera,
    match: (n: Node) => n is T,
    isVisible: (obj: T) => boolean,
    draw: (obj: T) => void,
  ) {
    this.host = host;
    const current = new Set<CssObject<CssElement>>();
    const parents = new Set<Node>();
    const visit = (node: Node, visible: boolean): boolean => {
      visible = visible && node.visible && node.enabled;
      if (match(node)) {
        const shown = visible && isVisible(node);
        node.element.style.display = shown ? "" : "none";
        if (shown) {
          node.onBeforeRender?.(this, root, camera);
          draw(node);
          if (node.element.parentNode !== host) host.append(node.element);
          lastRenderer.set(node.element, this.owner);
          node.onAfterRender?.(this, root, camera);
        }
        if (node.element.parentNode === host) current.add(node);
      }
      let contains = false;
      for (const child of node.children)
        if (visit(child, visible)) contains = true;
      if (contains) {
        parents.add(node);
        if (!this.watched.has(node))
          this.watched.set(
            node,
            node.on("childremoved", ({ node: removed }) =>
              removed.traverse((descendant) => {
                if (match(descendant) && descendant.element.parentNode === host)
                  descendant.element.remove();
              }),
            ),
          );
      }
      return contains || match(node);
    };
    visit(root, true);
    for (const [node, off] of this.watched)
      if (!parents.has(node)) {
        off();
        this.watched.delete(node);
      }
    for (const prev of this.mounted)
      if (
        !current.has(prev) &&
        prev.element.parentNode === host &&
        lastRenderer.get(prev.element) === this.owner
      )
        prev.element.remove();
    this.mounted = current;
  }
  /** Release mounted elements, preserving other children of the supplied container. */
  dispose(): void {
    for (const obj of this.mounted)
      if (
        obj.element.parentNode === this.host &&
        lastRenderer.get(obj.element) === this.owner
      )
        obj.element.remove();
    this.mounted.clear();
    for (const off of this.watched.values()) off();
    this.watched.clear();
  }
}

/** Projects HTML labels with a native camera while retaining their CSS pixel size. */
export class CSS2DRenderer<
  E extends CssElement = DefaultElement,
> extends CssOverlay<E> {
  /** Order visible hierarchy members by render order, then by distance to the camera. */
  sortObjects = true;
  /** Update label positions, visibility and stacking in the overlay. */
  render(root: Node, camera: Camera): void {
    resolveWorldTransforms(root);
    camera.updateViewMatrix();
    const vp = copyCameraProjection(
      camera,
      new Matrix4(),
      "negative-one-to-one",
    ).multiply(camera.viewMatrix);
    const eye = new Vector3().setFromMatrixPosition(
      camera.transform.worldMatrix,
    );
    const position = new Vector3();
    const clip = new Vector4();
    const sorted: { node: CSS2DObject; distance: number }[] = [];
    this.visit(
      root,
      this.domElement,
      camera,
      (n): n is CSS2DObject => n instanceof CSS2DObject,
      (node) => {
        position.setFromMatrixPosition(node.transform.worldMatrix);
        if (this.sortObjects)
          sorted.push({
            node,
            distance: position.distanceToSquared(eye),
          });
        clip.set(position.x, position.y, position.z, 1).applyMatrix4(vp);
        return (
          clip.w > 0 &&
          clip.z >= -clip.w &&
          clip.z <= clip.w &&
          layersMatch(node.layers, camera.layers)
        );
      },
      (label) => {
        const { x, y } = label.center;
        const style = label.element.style;
        style.transformOrigin = `${x * 100}% ${y * 100}%`;
        const px = ((clip.x / clip.w + 1) * this.width) / 2,
          py = ((1 - clip.y / clip.w) * this.height) / 2;
        style.transform = `translate(${-100 * x}%, ${-100 * y}%) translate(${px}px, ${py}px) rotate(${-label.rotation2D}rad)`;
      },
    );
    sorted.sort(
      (a, b) =>
        b.node.renderOrder - a.node.renderOrder || a.distance - b.distance,
    );
    sorted.forEach(
      ({ node }, i) => (node.element.style.zIndex = String(sorted.length - i)),
    );
  }
}

/** World-space HTML element whose orientation and size follow its scene transform. */
export class CSS3DObject<
  E extends CssElement = DefaultElement,
> extends CssObject<E> {
  constructor(element?: E) {
    super(element);
    this.element.style.pointerEvents = "auto";
  }
}

/** Camera-facing world-space HTML element. */
export class CSS3DSprite<
  E extends CssElement = DefaultElement,
> extends CSS3DObject<E> {
  /** Counterclockwise roll around the camera's viewing direction, in radians. */
  rotation2D = 0;
}

function cssMatrix(matrix: Matrix4, camera: boolean): string {
  const values = Array.from(matrix.elements, (value, i) => {
    const flip = camera ? i % 4 === 1 : i >= 4 && i < 8;
    return Math.abs(value) < 1e-10 ? 0 : flip ? -value : value;
  });
  return "matrix3d(" + values.join(",") + ")";
}

/** Positions DOM content using the native scene hierarchy and a CSS 3D camera. */
export class CSS3DRenderer<
  E extends CssElement = DefaultElement,
> extends CssOverlay<E> {
  private readonly view: CssElement;
  private readonly cameraLayer: CssElement;
  constructor(options: CssRendererOptions<E> = {}) {
    super(options);
    const doc = this.domElement.ownerDocument;
    this.view = doc.createElement("div");
    this.view.style.transformOrigin = "0 0";
    this.view.style.pointerEvents = "none";
    this.cameraLayer = doc.createElement("div");
    this.cameraLayer.style.transformStyle = "preserve-3d";
    this.view.append(this.cameraLayer);
    this.domElement.append(this.view);
  }
  override setSize(width: number, height: number): void {
    super.setSize(width, height);
    for (const layer of [this.view, this.cameraLayer]) {
      layer.style.width = this.domElement.style.width;
      layer.style.height = this.domElement.style.height;
    }
  }
  /** Project transformed elements and billboards into the current camera viewport. */
  render(root: Node, camera: PerspectiveCamera | OrthographicCamera): void {
    resolveWorldTransforms(root);
    camera.updateViewMatrix();
    const tile = camera.view?.enabled ? camera.view : null;
    this.view.style.transform = tile
      ? `translate(${(-tile.offsetX * this.width) / tile.width}px,${(-tile.offsetY * this.height) / tile.height}px) scale(${tile.fullWidth / tile.width},${tile.fullHeight / tile.height})`
      : "";
    const focal = (camera.projectionMatrix.elements[5] * this.height) / 2;
    const zoom = `scale(${tile ? tile.height / tile.fullHeight : 1})`;
    const projection =
      camera instanceof OrthographicCamera
        ? `${zoom} scale(${focal}) translate(${-(camera.right + camera.left) / 2}px,${(camera.top + camera.bottom) / 2}px)`
        : `perspective(${focal}px) ${zoom} translateZ(${focal}px)`;
    this.cameraLayer.style.transform = `${projection} ${cssMatrix(camera.viewMatrix, true)} translate(${this.width / 2}px,${this.height / 2}px)`;
    this.visit(
      root,
      this.cameraLayer,
      camera,
      (n): n is CSS3DObject => n instanceof CSS3DObject,
      (node) => layersMatch(node.layers, camera.layers),
      (node) => {
        let matrix = node.transform.worldMatrix;
        if (node instanceof CSS3DSprite) {
          const position = new Vector3(),
            scale = new Vector3();
          matrix.decompose(position, new Quaternion(), scale);
          matrix = new Matrix4().copy(camera.viewMatrix).transpose();
          if (node.rotation2D)
            matrix.multiply(new Matrix4().makeRotationZ(node.rotation2D));
          matrix.setPosition(position).scale(scale);
          const e = matrix.elements;
          e[3] = e[7] = e[11] = 0;
          e[15] = 1;
        }
        node.element.style.transform =
          "translate(-50%,-50%) " + cssMatrix(matrix, false);
      },
    );
  }
  override dispose(): void {
    super.dispose();
    this.view.remove();
  }
}
