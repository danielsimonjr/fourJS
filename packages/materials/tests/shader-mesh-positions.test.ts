import { expect, it } from "vitest";
import {
  NodeMaterialBuilder,
  shaderMeshPositions,
  shaderMeshNormals,
  shaderMeshTangents,
  shaderTransformNormal,
} from "../src/index.js";

it("builds local and prior poses from the mesh streams or an authored displacement", () => {
  for (const mode of ["geometry", "offset", "authored", "clip"]) {
    const b = new NodeMaterialBuilder();
    const shift = b.constant([0.2, -0.1, 0.3]);
    if (mode === "offset") b.output.positionOffset = shift;
    if (mode === "clip")
      b.output.clipPosition = b.vec4(b.attribute("position"), 1);
    const positions = shaderMeshPositions(b, {
      modelView: b.uniform("toView", "mat4"),
      projection: b.uniform("projection", "mat4"),
      orthographic: 0,
      ...(mode === "authored" && {
        local: b.attribute("position").add(shift),
        previous: b.attribute("position").subtract(shift),
      }),
    });
    b.output.color = b.vec4(positions.local.subtract(positions.previous), 1);
    const graph = b.graph(),
      vertexInput = (id: number) => {
        const node = graph.nodes[id];
        if (node.kind !== "interpolate")
          throw Error("Expected an interpolated mesh position");
        return graph.nodes[node.source];
      };
    expect(vertexInput(positions.local.nodeId).kind).toBe(
      mode === "geometry" || mode === "clip" ? "attribute" : "binary",
    );
    expect(vertexInput(positions.previous.nodeId).kind).toBe(
      mode === "authored" ? "binary" : "attribute",
    );
    expect(positions.clip === positions.projected).toBe(mode !== "clip");
    expect(b.typeOf(positions.clip)).toBe("vec4");
    expect(b.typeOf(positions.viewDirection)).toBe("vec3");
  }
});

it("keeps flat, smooth and authored clearcoat normals independent", () => {
  for (const [flatShading, side] of [
    [false, "back"],
    [false, "double"],
    [false, "front"],
    [true, "double"],
  ] as const) {
    const b = new NodeMaterialBuilder();
    const normalMatrix = b.uniform("modelViewNormal", "mat3");
    const custom = b.constant([0.3, 0.7, 0.2]);
    const authored = side === "front";
    const g = shaderMeshNormals(b, {
      modelViewNormal: normalMatrix,
      viewMatrix: b.uniform("view", "mat4"),
      viewPosition: b.interpolate(b.attribute("position")),
      flatShading,
      side,
      ...(authored && {
        local: custom,
        surface: custom,
        clearcoat: custom.negate(),
      }),
    });
    expect(g.local === custom).toBe(authored);
    expect(g.flat === g.viewGeometry).toBe(flatShading);
    expect(g.clearcoat === g.view).toBe(!authored);
    expect(b.typeOf(shaderTransformNormal(b, g.local))).toBe("vec3");
    expect(b.typeOf(shaderTransformNormal(b, g.geometry, normalMatrix))).toBe(
      "vec3",
    );
    b.output.color = b.vec4(g.world, 1);
    expect(b.build().reflection.uniforms.length).toBeGreaterThan(0);
  }
});

it("retains tangent handedness and derives both view axes without a tangent stream", () => {
  for (const [hasTangents, flatShading, side] of [
    [true, false, "back"],
    [true, true, "front"],
    [false, false, "double"],
  ] as const) {
    const b = new NodeMaterialBuilder();
    const viewMatrix = b.uniform("view", "mat4"),
      modelView = b.uniform("modelView", "mat4"),
      viewPosition = b.interpolate(b.attribute("position"));
    const normals = shaderMeshNormals(b, {
      viewMatrix,
      viewPosition,
      modelViewNormal: b.uniform("normalView", "mat3"),
      flatShading,
      side,
    });
    const axes = shaderMeshTangents(b, {
      modelView,
      viewMatrix,
      viewPosition,
      normals,
      hasTangents,
      flatShading,
      side,
      ...(flatShading && { local: b.constant([1, 0, 0]) }),
    });
    b.output.color = b.vec4(
      axes.view.add(axes.bitangentView).add(axes.world),
      1,
    );
    expect(b.typeOf(axes.geometry)).toBe("vec4");
    expect(b.graph().nodes[axes.geometry.nodeId].kind).toBe(
      hasTangents ? "attribute" : "constant",
    );
    expect(b.build().reflection.attributes.includes("tangent")).toBe(
      hasTangents,
    );
  }
});
