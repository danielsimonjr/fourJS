import type { LdrawAsset, LdrawBatch, LdrawPart } from "@fourjs/assets";
import { BufferGeometry } from "@fourjs/geometry";
import { StandardMaterial, UnlitMaterial } from "@fourjs/materials";
import { Matrix4 } from "@fourjs/math";
import { Mesh, type RenderItem } from "@fourjs/render";
import {
  Group,
  resolveWorldTransform,
  type Camera,
  type Viewport,
} from "@fourjs/scene";

/** Named LDraw submodels, shaded faces and line geometry owned by one scene instance. */
export interface LdrawInstance {
  readonly scene: Group;
  readonly meshes: readonly Mesh<StandardMaterial | UnlitMaterial>[];
  /** Refreshes optional type-5 edges for a camera after its view or the model transform changes. */
  updateConditionalLines(camera: Camera): void;
  dispose(): void;
}
/** Assembles a native scene in LDraw coordinates. Type-5 edges select their visible segments independently for each rendered viewport. */
export function instantiateLdraw(asset: LdrawAsset): LdrawInstance {
  const meshes: Mesh<StandardMaterial | UnlitMaterial>[] = [],
    geometry: BufferGeometry[] = [],
    materials: (StandardMaterial | UnlitMaterial)[] = [];
  const shadows: {
    mesh: Mesh<StandardMaterial | UnlitMaterial>;
    batch: LdrawBatch;
  }[] = [];
  const scene = new Group(),
    product = new Matrix4(),
    viewProjection = new Matrix4();
  function dispose() {
    scene.parent?.remove(scene);
    for (const m of meshes) m.dispose();
    for (const g of geometry) g.dispose();
    for (const m of materials) m.dispose();
  }
  function build(part: LdrawPart, group: Group) {
    group.name = part.name;
    const matrix = new Matrix4();
    matrix.elements.set(part.matrix);
    group.transform.matrixAutoUpdate = false;
    group.transform.setLocalMatrix(matrix);
    for (const b of part.batches) {
      const conditional = b.mode === "conditional";
      const indices = conditional
        ? Uint32Array.from({ length: b.positions.length / 3 }, (_, i) => i & ~1)
        : undefined;
      const g = new BufferGeometry({
        positions: b.positions,
        mode: b.mode === "triangles" ? "triangles" : "lines",
        normals: b.normals,
        indices,
      });
      geometry.push(g);
      const c = b.color;
      let m: StandardMaterial | UnlitMaterial;
      if (b.mode === "triangles") {
        const finish = c.finish,
          metal =
            finish === "CHROME"
              ? 1
              : finish === "METAL"
                ? 0.85
                : finish === "MATTE_METALLIC"
                  ? 0.8
                  : finish === "PEARLESCENT"
                    ? 0.3
                    : 0;
        const rough =
          finish === "CHROME"
            ? 0
            : finish === "RUBBER"
              ? 0.9
              : finish === "METAL"
                ? 0.2
                : finish === "PEARLESCENT"
                  ? 0.3
                  : 0.4;
        m = new StandardMaterial({
          baseColor: c.color,
          metalness: metal,
          roughness: rough,
          transparent: c.color[3] < 1,
          emissive: [
            (c.color[0] * c.luminance) / 255,
            (c.color[1] * c.luminance) / 255,
            (c.color[2] * c.luminance) / 255,
          ],
        });
      } else
        m = new UnlitMaterial({ color: c.edge, transparent: c.edge[3] < 1 });
      materials.push(m);
      const mesh = new Mesh(g, m);
      mesh.name = part.name + " " + b.mode + " " + c.name;
      meshes.push(mesh);
      group.add(mesh);
      if (indices) {
        shadows.push({ mesh, batch: b });
        // Each view keeps its own index buffer for queued multi-camera draws.
        const views = new Map<string, BufferGeometry>();
        Object.assign(g, {
          itemForView(item: RenderItem, view: Viewport): RenderItem {
            let lines = views.get(view.id);
            if (!lines) {
              lines = new BufferGeometry({
                positions: b.positions,
                mode: "lines",
                indices: indices.slice(),
              });
              geometry.push(lines);
              views.set(view.id, lines);
            }
            updateEdges(view.camera, item.worldMatrix, b, lines);
            return { ...item, geometry: lines };
          },
        });
      }
    }
    for (const child of part.children) {
      const sub = new Group();
      group.add(sub);
      build(child, sub);
    }
  }
  try {
    build(asset.root, scene);
  } catch (error) {
    dispose();
    throw error;
  }
  function updateEdges(
    camera: Camera,
    world: Matrix4,
    batch: LdrawBatch,
    lines: BufferGeometry,
  ) {
    const indices = lines.indices!;
    viewProjection.multiplyMatrices(camera.projectionMatrix, camera.viewMatrix);
    product.multiplyMatrices(viewProjection, world);
    const m = product.elements;
    const screen = (data: Float32Array, i: number) => {
      const x = data[i],
        y = data[i + 1],
        z = data[i + 2],
        w = m[3] * x + m[7] * y + m[11] * z + m[15];
      return [
        (m[0] * x + m[4] * y + m[8] * z + m[12]) / w,
        (m[1] * x + m[5] * y + m[9] * z + m[13]) / w,
      ];
    };
    let changed = false;
    for (let i = 0; i < indices.length; i += 2) {
      const a = screen(batch.positions, i * 3),
        b = screen(batch.positions, i * 3 + 3);
      const side = (q: number[]) =>
        (b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]);
      const c = side(screen(batch.controls!, i * 3)),
        d = side(screen(batch.controls!, i * 3 + 3));
      const end =
        Number.isFinite(c) &&
        Number.isFinite(d) &&
        Math.sign(c) === Math.sign(d)
          ? i + 1
          : i;
      if (indices[i + 1] !== end) {
        indices[i + 1] = end;
        changed = true;
      }
    }
    if (changed) lines.markDirty();
  }
  function updateConditionalLines(camera: Camera) {
    camera.updateViewMatrix();
    for (const { mesh, batch } of shadows) {
      updateEdges(camera, resolveWorldTransform(mesh), batch, mesh.geometry);
    }
  }
  return { scene, meshes, updateConditionalLines, dispose };
}
