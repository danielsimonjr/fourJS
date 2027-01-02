import { expect, it } from "vitest";
import { liveGeometryCount } from "@fourjs/geometry";
import { liveMaterialCount } from "@fourjs/materials";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";
import * as F from "../src/compat/webgpu.js";
import * as T from "../src/compat/tsl.js";
import { LineSegments2 } from "../src/compat/addons/lines/LineSegments2.js";
import { Line2 } from "../src/compat/addons/lines/Line2.js";
import { Wireframe } from "../src/compat/addons/lines/Wireframe.js";
import { LineSegments2 as GpuSegments } from "../src/compat/addons/lines/webgpu/LineSegments2.js";
import { Line2 as GpuPath } from "../src/compat/addons/lines/webgpu/Line2.js";
import { Wireframe as GpuWire } from "../src/compat/addons/lines/webgpu/Wireframe.js";
import { LineMaterial } from "../src/compat/addons/lines/LineMaterial.js";
import { LineGeometry } from "../src/compat/addons/lines/LineGeometry.js";
import { LineSegmentsGeometry } from "../src/compat/addons/lines/LineSegmentsGeometry.js";
import { WireframeGeometry2 } from "../src/compat/addons/lines/WireframeGeometry2.js";
import { GLTFExporter } from "../src/compat/addons/exporters/GLTFExporter.js";
import { OBJExporter } from "../src/compat/addons/exporters/OBJExporter.js";
import { STLExporter } from "../src/compat/addons/exporters/STLExporter.js";

const counts = () => [liveGeometryCount(), liveMaterialCount()];
function release(line) {
  line.native.dispose();
  line.material.dispose();
  line.geometry.dispose();
}
function compile(material) {
  expect(emitShaderGraphGlsl(material.native.graph).fragment).toBeTruthy();
  expect(emitShaderGraphWgsl(material.native.graph).code).toBeTruthy();
}
it("exposes both wide-line families with independently owned default materials and zero initial instances", () => {
  const start = counts();
  for (const Shape of [
    LineSegments2,
    Line2,
    Wireframe,
    GpuSegments,
    GpuPath,
    GpuWire,
  ]) {
    const line = new Shape();
    expect(line).toBeInstanceOf(F.Mesh);
    expect(line).toBeInstanceOf(LineSegments2);
    expect(line.frustumCulled).toBe(false);
    expect(line.native.geometry.drawRange.instanceCount).toBe(0);
    expect(line.material).toBeInstanceOf(F.Line2NodeMaterial);
    expect(line.material instanceof LineMaterial).toBe(
      !(line instanceof GpuSegments),
    );
    expect(line.geometry.isLineGeometry).toBe(line.isLine2);
    expect(line.geometry.isWireframeGeometry2).toBe(line.isWireframe);
    expect(new F.Raycaster().intersectObject(line)).toEqual([]);
    const clone = line.clone();
    expect(clone.material).toBe(line.material);
    expect(clone.geometry).toBe(line.geometry);
    clone.native.dispose();
    release(line);
  }
  expect(counts()).toEqual(start);
});

it("builds an interleaved strip, cumulative dash intervals, bounds and independent copies", () => {
  const start = counts();
  const path = new LineGeometry()
    .setFromPoints([
      new F.Vector2(-1, 0),
      new F.Vector2(2, 0),
      new F.Vector3(2, 0, 4),
    ])
    .setColors([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  const line = new Line2(path);
  expect(path.instanceCount).toBe(2);
  expect([...path.endpoints]).toEqual([-1, 0, 0, 2, 0, 0, 2, 0, 0, 2, 0, 4]);
  expect([...path.getAttribute("instanceColorStart").array]).toEqual([
    1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1,
  ]);
  const distances = () => [...path.getAttribute("instanceDistanceStart").array];
  expect(distances()).toEqual([0, 3, 3, 7]);
  expect(path.boundingSphere.center.toArray()).toEqual([0.5, 0, 2]);
  expect(path.boundingSphere.radius).toBe(2.5);
  path.boundingBox = null;
  const noBox = path.clone();
  expect(noBox.boundingBox).toBeNull();
  noBox.dispose();
  path.computeBoundingBox();
  const copy = path.clone();
  expect(copy.boundingBox).not.toBe(path.boundingBox);
  expect(copy.endpoints).not.toBe(path.endpoints);
  expect(copy.toJSON()).toMatchObject({
    type: "LineGeometry",
    instanceCount: 2,
    isInstancedBufferGeometry: true,
    data: {
      attributes: {
        instanceEnd: { offset: 3, isInterleavedBufferAttribute: true },
      },
    },
  });
  path.applyMatrix4(new F.Matrix4().makeScale(2, 2, 2));
  expect(path.boundingBox.min.toArray()).toEqual([-2, 0, 0]);
  expect(path.boundingSphere.radius).toBe(5);
  expect(distances()).toEqual([0, 6, 6, 14]);
  path.getAttribute("instanceEnd").setZ(1, 10);
  path.getAttribute("instanceEnd").needsUpdate = true;
  expect(line.computeLineDistances()).toBe(line);
  expect(distances()).toEqual([0, 6, 6, 16]);
  path.boundingBox = null;
  path.computeBoundingSphere();
  expect(path.boundingBox.max.toArray()).toEqual([4, 0, 10]);
  line.syncResources();
  expect(line.native.geometry.getAttribute("instanceDistanceEnd").rate).toBe(
    "instance",
  );
  expect(copy.boundingSphere.radius).toBe(2.5);
  copy.dispose();
  release(line);
  expect(counts()).toEqual(start);
});

it("converts indexed paths, independent pairs, edges and unique mesh edges", () => {
  const start = counts();
  const source = new F.BufferGeometry()
    .setFromPoints([
      new F.Vector3(),
      new F.Vector3(1, 0, 0),
      new F.Vector3(2, 0, 0),
    ])
    .setIndex([1, 0, 1, 2]);
  const path = new LineGeometry().fromLine({ geometry: source });
  expect(path.instanceCount).toBe(3);
  expect(path.getAttribute("instanceStart").getX(2)).toBe(1);
  const segments = new LineSegmentsGeometry().fromLineSegments({
    geometry: source,
  });
  expect([...segments.endpoints]).toEqual([1, 0, 0, 0, 0, 0, 1, 0, 0, 2, 0, 0]);
  const mesh = new F.Mesh(new F.PlaneGeometry());
  const edges = new F.EdgesGeometry(mesh.geometry);
  expect(segments.fromEdgesGeometry(edges).instanceCount).toBe(4);
  const wire = new WireframeGeometry2(mesh.geometry);
  expect(wire.instanceCount).toBe(5);
  expect(segments.fromMesh(mesh).endpoints).toEqual(wire.endpoints);
  for (const item of [path, segments, wire, source, edges]) item.dispose();
  release(mesh);
  expect(counts()).toEqual(start);
});

it("validates endpoint storage and rejects unreadable or malformed sources without losing the prior geometry", () => {
  const start = counts();
  const path = new LineGeometry();
  const pairs = new LineSegmentsGeometry().setPositions([0, 0, 0, 1, 0, 0]);
  const before = pairs.endpoints;
  for (const input of [
    [1, 2, 3],
    { length: 6 * 1048577 },
    [1, 2, 3, 0, 0, Infinity],
    [-3e38, 0, 0, 3e38, 0, 0],
  ])
    expect(() => pairs.setPositions(input)).toThrow();
  expect(() => path.setPositions([NaN, 0, 0])).toThrow();
  expect(() => path.setFromPoints({ length: 1048578 })).toThrow();
  expect(() => pairs.setColors([])).toThrow(/color/);
  expect(pairs.endpoints).toBe(before);
  const data = new F.BufferGeometry();
  expect(() => pairs.fromEdgesGeometry(data)).toThrow(/positions/);
  data.setFromPoints([new F.Vector3()]);
  data.index = { count: 2 * 1048577 };
  expect(() => pairs.fromEdgesGeometry(data)).toThrow(/endpoints/);
  data.setIndex([0, 2]);
  expect(() => pairs.fromEdgesGeometry(data)).toThrow(/index/);
  data.setIndex(null);
  data.setAttribute("custom", new F.GLBufferAttribute({}, 0x1406, 3, 4, 1));
  expect(() => new WireframeGeometry2(data)).toThrow(/GLBufferAttribute/);
  pairs.deleteAttribute("instanceEnd");
  expect(() => pairs.updateDistances()).toThrow(/paired/);
  path.dispose();
  data.dispose();
  pairs.dispose();
  expect(counts()).toEqual(start);
});

it("synchronizes canvas, mip and subview dimensions and raycasts the rendered centerline", () => {
  const start = counts();
  const line = new LineSegments2(
    new LineSegmentsGeometry().setPositions([
      -1, 0.5, 0, 1, 0.5, 0, -1, 0, 0, 1, 0, 0,
    ]),
    new LineMaterial({ linewidth: 10, dashed: true }),
  );
  line.position.z = -1;
  const r = new F.Raycaster();
  expect(() => r.intersectObject(line)).toThrow(/camera/);
  line.onBeforeRender({ getSize: (v) => v.set(120, 60) });
  expect(line.material.resolution.toArray()).toEqual([120, 60]);
  line.onBeforeRender({
    getSize: (v) => v.set(60, 30),
    getDrawingBufferSize: (v) => v.set(120, 60),
  });
  expect(line.material.drawingBufferSize.toArray()).toEqual([120, 60]);
  line.onBeforeRender({ getRenderTarget: () => ({ width: 160, height: 100 }) });
  expect(line.material.resolution.toArray()).toEqual([160, 100]);
  line.onBeforeRender({
    getRenderTarget: () => ({ width: 320, height: 200 }),
    getActiveMipmapLevel: () => 1,
  });
  expect(line.material.resolution.toArray()).toEqual([160, 100]);
  const camera = new F.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = 2;
  camera.updateMatrixWorld();
  line.geometry.boundingBox = null;
  r.setFromCamera({ x: 0, y: 0.06 }, camera);
  const hit = r.intersectObject(line)[0];
  expect(hit.faceIndex).toBe(1);
  expect(hit.distance).toBeCloseTo(3);
  expect(hit.point.y).toBeCloseTo(0.06);
  expect(hit.pointOnLine.toArray()).toEqual([0, 0, -1]);
  r.setFromCamera({ x: 0, y: 0.12 }, camera);
  expect(r.intersectObject(line)).toHaveLength(0);
  r.params.Line2.threshold = 4;
  expect(r.intersectObject(line)).toHaveLength(1);
  r.params.Line2.threshold = 0;
  camera.viewport = new F.Vector4(0, 0, 80, 50);
  expect(r.intersectObject(line)).toHaveLength(1);
  line.geometry.instanceCount = 1;
  expect(r.intersectObject(line)).toHaveLength(0);
  line.geometry.instanceCount = Infinity;
  line.material.worldUnits = true;
  line.material.linewidth = 0.3;
  r.camera = null;
  expect(r.intersectObject(line)).toHaveLength(1);
  r.far = 2;
  expect(r.intersectObject(line)).toHaveLength(0);
  release(line);
  expect(counts()).toEqual(start);
});

it("builds typed width, gradient and dash graphs with independent clones and live numeric inputs", () => {
  const start = counts();
  const material = new F.Line2NodeMaterial({
    lineColorNode: T.vec3(0, 1, 0),
    lineWidthNode: T.float(4),
    linewidth: 3,
    dashed: true,
    dashSizeNode: T.float(0.2),
    gapSizeNode: T.float(0.4),
    dashScaleNode: T.float(0.3),
    dashOffsetNode: T.uniform(0.1),
    worldUnits: true,
    vertexColors: true,
    resolution: new F.Vector2(120, 80),
  });
  compile(material);
  const clone = material.clone();
  expect(clone.lineColorNode).toBe(material.colorNode);
  expect(clone.resolution).not.toBe(material.resolution);
  expect(clone.native).not.toBe(material.native);
  const graph = clone.native;
  clone.dashOffset = -1;
  clone.linewidth = 2;
  expect(clone.native).toBe(graph);
  clone.setValues({
    lineWidthNode: null,
    dashSizeNode: null,
    gapSizeNode: null,
    dashScaleNode: null,
    dashOffsetNode: null,
  });
  compile(clone);
  expect(clone.native).not.toBe(graph);
  clone.dashed = false;
  clone.worldUnits = false;
  compile(clone);
  expect(clone.native.reflection.customAttributes.map((a) => a.name)).toEqual([
    "instanceStart",
    "instanceEnd",
    "instanceColorStart",
    "instanceColorEnd",
  ]);
  clone.dispose();
  material.dispose();
  expect(counts()).toEqual(start);
});

it("refuses invalid widths, dash values, template replacements and graph types", () => {
  const start = counts();
  for (const options of [
    { linewidth: -1 },
    { gapSize: NaN },
    { worldUnits: 1 },
    { dashScale: -1 },
    { resolution: new F.Vector2(1, 0) },
    { positionNode: T.vec3(1) },
    { wireframe: true },
    { lineWidthNode: T.vec2(1) },
  ]) {
    expect(() => new LineMaterial(options).native).toThrow();
  }
  expect(counts()).toEqual(start);
});

it("never exports the ribbon template as authored triangles", async () => {
  const start = counts();
  const line = new Line2(
    new LineGeometry().setPositions([-0.2, 0, 0, 0.2, 0, 0]),
  );
  expect(() => new STLExporter().parse(line)).toThrow(/centerlines/);
  expect(() => new OBJExporter().parse(line)).toThrow(/centerlines/);
  await expect(new GLTFExporter().parseAsync(line)).rejects.toThrow(
    /centerlines/,
  );
  release(line);
  expect(counts()).toEqual(start);
});
