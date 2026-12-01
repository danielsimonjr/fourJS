import * as T from "three/webgpu";
import {
  referenceAttribute,
  instancedBufferAttribute,
  positionGeometry,
  vec3,
  vec4,
} from "three/tsl";
import {
  BufferAttribute,
  InterleavedStream,
  planeGeometry,
} from "@fourjs/geometry";
import { NodeMaterialBuilder } from "@fourjs/materials";
import { Mesh, setShaderAttributeReferences } from "@fourjs/render";
import { Scene } from "@fourjs/scene";

export async function compareObjectAttributes(capture, gpu) {
  for (const [storage, instanced] of [
    [false, false],
    [true, false],
    [false, true],
    [true, true],
  ]) {
    const rate = instanced ? "instance" : "vertex",
      width = instanced ? 0.46 : 1;
    const b = new NodeMaterialBuilder(),
      geo = planeGeometry({ width, height: 2 }),
      base = new T.PlaneGeometry(width, 2),
      rg = instanced ? new T.InstancedBufferGeometry().copy(base) : base;
    const input = b.customAttribute("paint", "vec3", rate),
      factor = b.customAttribute("factor", "float", rate);
    const matrixWidth = instanced ? 4 : 3,
      vectorType = instanced ? "vec4" : "vec3";
    const columns = Array.from({ length: matrixWidth }, (_, i) =>
      b.customAttribute("axis" + i, vectorType, rate),
    );
    const weights = [0.25, 0.45, 0.1, 0.2].slice(0, matrixWidth);
    const basis = b
      .matrixFromColumns(...columns)
      .multiply(weights)
      .swizzle("xyz");
    let refPosition;
    if (instanced) {
      rg.instanceCount = 2;
      const shifts = new Float32Array([-0.23, 0, 0, 0.23, 0, 0]);
      geo.setAttribute("shift", new BufferAttribute(shifts, 3, false, rate));
      b.output.positionOffset = b.customAttribute("shift", "vec3", rate);
      refPosition = positionGeometry.add(
        instancedBufferAttribute(
          new T.InstancedBufferAttribute(shifts, 3),
          "vec3",
        ),
      );
    }
    b.output.color = b.vec4(input.multiply(factor).add(basis), 1);
    const m = b.build(),
      rm = new T.MeshBasicNodeMaterial();
    const fixed = { factor: null },
      explicit = { style: { factor: null } };
    function buildReference(object = null) {
      const supplied = referenceAttribute(
        "userData.style.color",
        storage ? "vec3" : null,
        object,
      );
      const rf = new T.ReferenceAttributeNode(
        "style.factor",
        "float",
        explicit,
      );
      const transform = referenceAttribute(
        "userData.style.basis",
        "mat" + matrixWidth,
        object,
      );
      return vec4(
        supplied
          .mul(rf)
          .add(
            transform.mul(instanced ? vec4(...weights) : vec3(...weights)).xyz,
          ),
        1,
      );
    }
    if (refPosition) rm.positionNode = refPosition;
    rm.fragmentNode = buildReference();
    const sourceReaders = {
      paint: (obj) => obj.metadata.style.color,
      factor: () => fixed.factor,
    };
    for (let i = 0; i < matrixWidth; i++)
      sourceReaders["axis" + i] = (obj) => obj.metadata.style.axes[i];
    setShaderAttributeReferences(m, sourceReaders);
    const scene = new Scene(),
      rs = new T.Scene();
    const meshes = [-0.5, 0.5].map((x) => {
      const mesh = new Mesh(geo, m);
      mesh.position.x = x;
      scene.add(mesh);
      return mesh;
    });
    const others = [-0.5, 0.5].map((x) => {
      const mesh = new T.Mesh(rg, rm);
      mesh.position.x = x;
      rs.add(mesh);
      return mesh;
    });
    const count = instanced ? 2 : geo.vertexCount;
    const RefAttribute = instanced
      ? T.InstancedBufferAttribute
      : T.BufferAttribute;
    const Storage = instanced
      ? T.StorageInstancedBufferAttribute
      : T.StorageBufferAttribute;
    const data = (size, k) =>
      Float32Array.from(
        { length: count * size },
        (_, i) =>
          (1 +
            ((7 * (i % size) +
              (instanced ? Math.floor(i / size) * 11 : 0) +
              19 * k) %
              31)) /
          64,
      );
    const pairs = [0, 1, 2].map((k) => {
      const color = data(3, k),
        matrix = data(matrixWidth * matrixWidth, k);
      const stream = new InterleavedStream(
        matrix,
        matrixWidth * matrixWidth,
        rate,
      );
      const native = {
        color: new BufferAttribute(color, 3, false, rate),
        axes: Array.from({ length: matrixWidth }, (_, i) =>
          stream.field(i * matrixWidth, matrixWidth),
        ),
      };
      const ref = {
        color: storage
          ? new Storage(color.slice(), 3)
          : new RefAttribute(color.slice(), 3),
        basis: new RefAttribute(matrix.slice(), matrixWidth * matrixWidth),
      };
      return { native, ref };
    });
    try {
      for (const [phase, selected] of [
        [0, [0, 1]],
        [1, [1, 0]],
        [2, [1, 1]],
        [3, [2, 0]],
        [4, [0, 2]],
        [5, [1, 0]],
      ]) {
        if (phase === 2 || phase === 5) {
          const updated = data(3, phase + 4);
          pairs[1].native.color.array.set(updated);
          pairs[1].native.color.markDirty();
          pairs[1].ref.color.array.set(updated);
          pairs[1].ref.color.needsUpdate = true;
        }
        const values = Float32Array.from(
          { length: count },
          () => 0.3 + phase * 0.055,
        );
        fixed.factor = new BufferAttribute(values, 1, false, rate);
        explicit.style.factor = new RefAttribute(values.slice(), 1);
        selected.forEach((value, i) => {
          meshes[i].metadata.style = pairs[value].native;
          others[i].userData.style = pairs[value].ref;
        });
        // r187's WebGL storage fallback captures its build-time attribute. Give each
        // changed storage binding a fresh reference material on that backend.
        if (storage && !gpu) {
          for (const object of others) {
            if (object.material !== rm) object.material.dispose();
            object.material = new T.MeshBasicNodeMaterial();
            if (refPosition) object.material.positionNode = refPosition;
            object.material.fragmentNode = buildReference(object);
          }
        }
        await capture(
          scene,
          rs,
          (storage ? "storage-" : "attribute-") + rate,
          phase,
        );
      }
    } finally {
      setShaderAttributeReferences(m, null);
      m.dispose();
      for (const object of others)
        if (object.material !== rm) object.material.dispose();
      rm.dispose();
      geo.dispose();
      if (base !== rg) base.dispose();
      rg.dispose();
    }
  }
}
