import { Color } from "../../basic.js";
import type { Camera } from "../../cameras.js";
import { Matrix4, Vector2, Vector3, Vector4 } from "../../math.js";
import { Mesh } from "../../mesh.js";
import type { Object3D } from "../../object3d.js";

/** Projected scene object entry produced by {@link Projector}. */
export class RenderableObject {
  id = 0;
  object: Object3D | null = null;
  z = 0;
  renderOrder = 0;
}

/** Projected triangle face entry produced by {@link Projector}. */
export class RenderableFace {
  id = 0;
  v1 = new RenderableVertex();
  v2 = new RenderableVertex();
  v3 = new RenderableVertex();
  normalModel = new Vector3();
  vertexNormalsModel: [Vector3, Vector3, Vector3] = [
    new Vector3(),
    new Vector3(),
    new Vector3(),
  ];
  vertexNormalsLength = 0;
  color = new Color();
  material: unknown = null;
  uvs: [Vector2, Vector2, Vector2] = [
    new Vector2(),
    new Vector2(),
    new Vector2(),
  ];
  z = 0;
  renderOrder = 0;
}

/** Projected vertex carrying object, world, and clip-screen positions. */
export class RenderableVertex {
  position = new Vector3();
  positionWorld = new Vector3();
  positionScreen = new Vector4();
  visible = true;

  /** Copies world, local, and screen-space coordinates from {@link vertex}. */
  copy(vertex: RenderableVertex): this {
    this.positionWorld.copy(vertex.positionWorld);
    this.positionScreen.copy(vertex.positionScreen);
    this.position.copy(vertex.position);
    this.visible = vertex.visible;
    return this;
  }
}

/** Projected line segment entry produced by {@link Projector}. */
export class RenderableLine {
  id = 0;
  v1 = new RenderableVertex();
  v2 = new RenderableVertex();
  vertexColors: [Color, Color] = [new Color(), new Color()];
  material: unknown = null;
  z = 0;
  renderOrder = 0;
}

/** Projected sprite entry produced by {@link Projector}. */
export class RenderableSprite {
  id = 0;
  object: Object3D | null = null;
  x = 0;
  y = 0;
  z = 0;
  rotation = 0;
  scale = new Vector2();
  material: unknown = null;
  renderOrder = 0;
}

/** Projected render lists returned by {@link Projector.projectScene}. */
export interface ProjectedRenderData {
  readonly objects: RenderableObject[];
  readonly lights: Object3D[];
  readonly elements: (RenderableFace | RenderableLine | RenderableSprite)[];
}

function painterSort(
  a: { renderOrder: number; z: number; id: number },
  b: { renderOrder: number; z: number; id: number },
): number {
  if (a.renderOrder !== b.renderOrder) return a.renderOrder - b.renderOrder;
  if (a.z !== b.z) return b.z - a.z;
  return a.id - b.id;
}

/** Projects 3D scene meshes into screen-space faces and sorted renderables for 2D/SVG rendering. */
export class Projector {
  readonly #viewProj = new Matrix4();
  readonly #mvp = new Matrix4();

  /** Projects visible meshes in {@link scene} through {@link camera}. */
  projectScene(
    scene: Object3D,
    camera: Camera,
    sortObjects = true,
    sortElements = true,
  ): ProjectedRenderData {
    const objects: RenderableObject[] = [];
    const lights: Object3D[] = [];
    const elements: (RenderableFace | RenderableLine | RenderableSprite)[] = [];

    scene.updateMatrixWorld();
    camera.updateMatrixWorld();
    this.#viewProj.multiplyMatrices(
      camera.projectionMatrix,
      camera.matrixWorldInverse,
    );

    const origin = new Vector3();
    scene.traverse((obj) => {
      if (!obj.visible) return;
      if ("isLight" in obj && (obj as { isLight?: boolean }).isLight) {
        lights.push(obj);
        return;
      }
      if (obj instanceof Mesh) {
        origin
          .set(0, 0, 0)
          .applyMatrix4(obj.matrixWorld)
          .applyMatrix4(this.#viewProj);
        const ro = new RenderableObject();
        ro.id = obj.id;
        ro.object = obj;
        ro.z = origin.z;
        ro.renderOrder = obj.renderOrder;
        objects.push(ro);
      }
    });

    if (sortObjects) objects.sort(painterSort);

    const vA = new Vector3();
    const vB = new Vector3();
    const vC = new Vector3();
    const pA = new Vector4();
    const pB = new Vector4();
    const pC = new Vector4();

    for (const ro of objects) {
      const mesh = ro.object as Mesh;
      const posAttr = mesh.geometry.getAttribute("position");
      if (!posAttr) continue;
      this.#mvp.multiplyMatrices(this.#viewProj, mesh.matrixWorld);
      const index = mesh.geometry.index;
      const count = index ? index.count : posAttr.count;
      const getIndex = (k: number) => (index ? index.getX(k) : k);

      for (let i = 0; i + 2 < count; i += 3) {
        const i0 = getIndex(i);
        const i1 = getIndex(i + 1);
        const i2 = getIndex(i + 2);
        vA.fromBufferAttribute(posAttr, i0);
        vB.fromBufferAttribute(posAttr, i1);
        vC.fromBufferAttribute(posAttr, i2);

        pA.set(vA.x, vA.y, vA.z, 1).applyMatrix4(this.#mvp);
        pB.set(vB.x, vB.y, vB.z, 1).applyMatrix4(this.#mvp);
        pC.set(vC.x, vC.y, vC.z, 1).applyMatrix4(this.#mvp);

        if (pA.w <= 0 || pB.w <= 0 || pC.w <= 0) continue;
        pA.divideScalar(pA.w);
        pB.divideScalar(pB.w);
        pC.divideScalar(pC.w);

        const face = new RenderableFace();
        face.id = mesh.id;
        face.material = mesh.material;
        face.renderOrder = mesh.renderOrder;
        face.v1.position.copy(vA);
        face.v1.positionWorld.copy(vA).applyMatrix4(mesh.matrixWorld);
        face.v1.positionScreen.copy(pA);
        face.v2.position.copy(vB);
        face.v2.positionWorld.copy(vB).applyMatrix4(mesh.matrixWorld);
        face.v2.positionScreen.copy(pB);
        face.v3.position.copy(vC);
        face.v3.positionWorld.copy(vC).applyMatrix4(mesh.matrixWorld);
        face.v3.positionScreen.copy(pC);
        face.z = (pA.z + pB.z + pC.z) / 3;
        elements.push(face);
      }
    }

    if (sortElements) elements.sort(painterSort);
    return { objects, lights, elements };
  }
}
