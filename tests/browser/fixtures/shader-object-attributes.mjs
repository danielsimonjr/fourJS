import {
  BufferAttribute,
  InterleavedStream,
  planeGeometry,
} from "@fourjs/geometry";
import { NodeMaterialBuilder } from "@fourjs/materials";
import { Mesh, setShaderAttributeReferences } from "@fourjs/render";
import { Scene } from "@fourjs/scene";

export async function compareObjectAttributes(capture) {
  for (const [storage, instanced] of [
    [false, false],
    [true, false],
    [false, true],
    [true, true],
  ]) {
    const rate = instanced ? "instance" : "vertex",
      width = instanced ? 0.46 : 1;
    const b = new NodeMaterialBuilder(),
      geo = planeGeometry({ width, height: 2 });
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
    if (instanced) {
      const shifts = new Float32Array([-0.23, 0, 0, 0.23, 0, 0]);
      geo.setAttribute("shift", new BufferAttribute(shifts, 3, false, rate));
      b.output.positionOffset = b.customAttribute("shift", "vec3", rate);
    }
    b.output.color = b.vec4(input.multiply(factor).add(basis), 1);
    const m = b.build();
    const fixed = { factor: null };
    const sourceReaders = {
      paint: (obj) => obj.metadata.style.color,
      factor: () => fixed.factor,
    };
    for (let i = 0; i < matrixWidth; i++)
      sourceReaders["axis" + i] = (obj) => obj.metadata.style.axes[i];
    setShaderAttributeReferences(m, sourceReaders);
    const scene = new Scene();
    const meshes = [-0.5, 0.5].map((x) => {
      const mesh = new Mesh(geo, m);
      mesh.position.x = x;
      scene.add(mesh);
      return mesh;
    });
    const count = instanced ? 2 : geo.vertexCount;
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
    const sources = [0, 1, 2].map((k) => ({
      color: data(3, k),
      matrix: data(matrixWidth * matrixWidth, k),
    }));
    const styles = sources.map(({ color, matrix }) => {
      const stream = new InterleavedStream(
        matrix,
        matrixWidth * matrixWidth,
        rate,
      );
      return {
        color: new BufferAttribute(color, 3, false, rate),
        axes: Array.from({ length: matrixWidth }, (_, i) =>
          stream.field(i * matrixWidth, matrixWidth),
        ),
      };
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
          styles[1].color.array.set(updated);
          styles[1].color.markDirty();
        }
        const values = Float32Array.from(
          { length: count },
          () => 0.3 + phase * 0.055,
        );
        fixed.factor = new BufferAttribute(values, 1, false, rate);
        selected.forEach((value, i) => {
          meshes[i].metadata.style = styles[value];
        });
        await capture(
          scene,
          (storage ? "storage-" : "attribute-") + rate,
          phase,
        );
      }
    } finally {
      setShaderAttributeReferences(m, null);
      m.dispose();
      geo.dispose();
    }
  }
}
