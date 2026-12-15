import { expect, it } from "vitest";
import { BufferAttribute, BufferGeometry } from "@fourjs/geometry";
import { withObservedMethods } from "./support/observe-r187-methods.mjs";
import * as T from "three/webgpu";
import * as L from "three/tsl";
import {
  NodeMaterialBuilder as Builder,
  shaderVolumeNormal,
  ShaderRangeNode,
  applyShaderClipping,
} from "@fourjs/materials";
import { emitShaderGraphWgsl as wgsl } from "@fourjs/render-webgpu";
// Compile actual r187 stages without a device. Supply only the feature flags and bind group cache normally installed by renderer.init().
function compile(color, clip, alpha = false, hardware = false) {
  const material = new T.MeshBasicNodeMaterial();
  if (color) material.colorNode = color;
  material.alphaToCoverage = alpha;
  const renderer = new T.WebGPURenderer({
    canvas: { width: 64, height: 64, style: {} },
    antialias: alpha,
  });
  renderer.hasCompatibility = () => false;
  renderer.hasFeature = (n) => n === "clip-distances" && hardware;
  renderer._bindings = { getSharedBindGroup: (g) => g };
  const mesh = new T.Mesh(new T.BoxGeometry(), material);
  const b = new T.WGSLNodeBuilder(mesh, renderer);
  b.scene = new T.Scene();
  b.camera = new T.PerspectiveCamera();
  b.lightsNode = new T.LightsNode();
  // WGSLNodeBuilder caches optional features globally. Select clip support per fixture.
  const fallback = b.isAvailable.bind(b);
  b.isAvailable = (n) => (n === "clipDistance" ? hardware : fallback(n));
  if (alpha)
    renderer.setRenderTarget(new T.RenderTarget(32, 32, { samples: 4 }));
  if (clip) b.clippingContext = clip;
  b.build();
  return b;
}

function release(b) {
  b.renderer.getRenderTarget()?.dispose();
  b.geometry.dispose();
  b.material.dispose();
}

it("matches the per-object RangeNode seed, instance stride, PCG lanes and constant-bound types", () =>
  withObservedMethods(
    {
      RangeNode:
        "isCacheable getVectorLength generateNodeType getConstNode setup",
    },
    () => {
      for (const [low, high] of [
        [0.125, 0.75],
        [0.25, [1, 2, 3]],
        [
          [1, 2, 3, 4],
          [4, 5, 6, 7],
        ],
      ]) {
        const literal = (v) =>
          typeof v === "number"
            ? L.float(v)
            : v.length === 3
              ? L.vec3(...v)
              : L.vec4(...v);
        const ref = new T.RangeNode(literal(low), literal(high));
        const b = compile(ref);
        try {
          expect(ref.isCacheable(b)).toBe(false);
          const seedNode = b.updateNodes.find(
            (node) => node.nodeType === "uint",
          );
          seedNode.update({ object: b.object });
          expect(seedNode.value).toBe(Math.imul(b.object.id, 0x9e3779b9) >>> 0);
          const seed = (seedNode.value ^ ref._salt) >>> 0;
          const g = new Builder();
          const range = new ShaderRangeNode(low, high, { seed });
          expect(range.getVectorLength(g)).toBe(ref.getVectorLength(b));
          const value = range.build(g);
          expect(g.typeOf(value)).toBe(ref.generateNodeType(b));
          expect(
            ref.getConstNode(ref.minNode).value.toArray?.() ??
              ref.minNode.value,
          ).toEqual(low);
          g.output.color =
            g.typeOf(value) === "vec4"
              ? value
              : g.vec4(
                  g.typeOf(value) === "float"
                    ? g.vec3(value, value, value)
                    : value,
                  1,
                );
          const graph = g.graph(),
            native = wgsl(graph).code;
          expect(b.vertexShader).toContain("instance_index");
          expect(native).toContain("instance_index");
          expect(b.fragmentShader).toContain("* 4u");
          expect(b.fragmentShader).toContain("^ " + ref._salt + "u");
          const stride = graph.nodes.find(
            (n) =>
              n.op === "multiply" && graph.nodes[n.left].kind === "meshIndex",
          );
          expect(graph.nodes[stride.left].scope).toBe("instance");
          expect(graph.nodes[stride.right].value).toEqual([4]);
          const start = graph.nodes.find(
            (n) => n.op === "add" && graph.nodes[n.left] === stride,
          );
          expect(graph.nodes[start.right].value).toEqual([seed]);
          expect(
            graph.nodes
              .filter((n) => n.op === "add" && graph.nodes[n.left] === start)
              .map((n) => graph.nodes[n.right].value[0]),
          ).toEqual([0, 1, 2, 3]);
          for (const constant of ["747796405u", "2891336453u", "277803737u"]) {
            expect(b.fragmentShader).toContain(constant);
            expect(native.split(constant)).toHaveLength(5);
          }
          expect(b.fragmentShader).toContain("mix(");
          expect(native).toContain("mix(");
        } finally {
          release(b);
        }
      }
      const bad = new T.RangeNode(L.uniform(1), L.float(2));
      expect(() => bad.getConstNode(bad.minNode)).toThrow(/ConstNode/);
      const g = new Builder();
      expect(() =>
        new ShaderRangeNode(g.uniform("lower", "float"), 2).build(g),
      ).toThrow(/constant/i);
    },
  ));

it("binds typed or raw vertex data, preserves instance rates and lowers flat and centroid varyings across stages", () =>
  withObservedMethods(
    {
      BufferAttributeNode:
        "getHash generateNodeType setup generate getInputType setInstanced getObjectAttribute",
      VaryingNode: "setInterpolation",
    },
    () => {
      for (const instanced of [true, false]) {
        const values = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
        const source = instanced ? values : new T.BufferAttribute(values, 3);
        const input = instanced
          ? new T.BufferAttributeNode(values, "vec3").setInstanced(true)
          : new T.BufferAttributeNode(source);
        const mode = instanced ? "flat" : "centroid";
        const interpolation = instanced
          ? ["flat", "either"]
          : ["perspective", "centroid"];
        const varying = new T.VaryingNode(input, "shade");
        expect(varying.setInterpolation(...interpolation)).toBe(varying);
        const b = compile(varying);
        const geometry = new BufferGeometry({ positions: new Float32Array(9) });
        const rate = instanced ? "instance" : "vertex";
        const attribute = new BufferAttribute(values, 3, false, rate);
        geometry.setAttribute("shade", attribute);
        const g = new Builder();
        const sourceNode = g.customAttribute("shade", "vec3", rate);
        g.output.color = g.vec4(g.interpolate(sourceNode, mode), 1);
        const material = g.build();
        try {
          const binding = b.getAttributesArray().find((a) => a.node === input);
          expect(input.getInputType(b)).toBe("bufferAttribute");
          expect(binding.type).toBe(g.typeOf(sourceNode));
          expect(input.generateNodeType(b)).toBe(binding.type);
          expect(input.getHash(b)).toBe(
            new T.BufferAttributeNode(source, "vec3").getHash(b),
          );
          const data = input.getObjectAttribute(b.object);
          expect(geometry.getAttribute("shade")).toBe(attribute);
          expect(data.array).toBe(attribute.array);
          expect(data.itemSize).toBe(attribute.itemSize);
          expect(Boolean(data.isInstancedBufferAttribute)).toBe(
            attribute.rate === "instance",
          );
          expect(material.reflection.customAttributes).toEqual([
            { name: "shade", type: binding.type, rate },
          ]);
          const qualifier = "@interpolate(" + interpolation.join(",") + ")";
          for (const stage of [
            b.vertexShader,
            b.fragmentShader,
            wgsl(g.graph()).code,
          ])
            expect(stage.replaceAll(/\s/g, "")).toContain(qualifier);
          expect(b.vertexShader).toContain("varyings.shade = " + binding.name);
          expect(b.fragmentShader).toMatch(/shade\s*:\s*vec3<f32>/);
        } finally {
          material.dispose();
          geometry.dispose();
          release(b);
        }
      }
    },
  ));

it("matches 3D sample coordinates, integer offsets and boundary-aware six-tap volume normals", () =>
  withObservedMethods(
    {
      Texture3DNode:
        "getInputType getDefaultUV generateUV generateOffset normal",
    },
    () => {
      const image = new T.Data3DTexture(new Uint8Array(64), 4, 4, 4);
      image.minFilter = image.magFilter = T.LinearFilter;
      const node = new T.Texture3DNode(image);
      // 3D sampling ignores texture matrix updates, including explicit requests.
      node.setUpdateMatrix(true);
      expect(node.updateMatrix).toBe(false);
      const b = compile(node.normal(L.uniform(new T.Vector3(0.3, 0.5, 0.7))));
      const offset = [1, -1, 2],
        base = [0, 2, 1];
      const read = compile(
        new T.Texture3DNode(image)
          .setSampler(false)
          .sample(L.ivec3(...base))
          .offset(L.ivec3(...offset)),
      );
      try {
        const g = new Builder(),
          uv = g.uniform("point", "vec3");
        const normal = shaderVolumeNormal(g, "volume", uv);
        const center = g.sampler("volume", undefined, "3d");
        g.output.color = g.vec4(normal, center.swizzle("x"));
        const graph = g.graph(),
          nodes = graph.nodes;
        const sample = nodes[center.nodeId];
        expect("texture" + sample.dimension.toUpperCase()).toBe(
          node.getInputType(b),
        );
        expect(nodes[sample.uv].value).toEqual(
          node.getDefaultUV().value.toArray(),
        );
        const taps = nodes.filter((n) => n.kind === "texture" && n !== sample);
        expect(taps).toHaveLength(6);
        const vectors = [
          ...b.fragmentShader.matchAll(
            /textureSample\(.*?vec3<f32>\( ([^)]+)\)/g,
          ),
        ].map((m) => m[1].split(",").map(Number));
        const deltas = taps.map((tap) => {
          const shift = nodes[tap.uv];
          expect(shift.left).toBe(uv.nodeId);
          return nodes[shift.right].value.map((v) =>
            shift.op === "subtract" && v ? -v : v,
          );
        });
        expect(deltas).toEqual(vectors);
        const code = wgsl(graph).code;
        for (const shader of [code, b.fragmentShader]) {
          expect(shader).toContain("texture_3d<f32>");
          expect(shader).toContain("normalize(");
          expect(shader).toContain("0.0001");
          expect(shader).toContain("0.9999");
        }
        const faces = [
          ...b.fragmentShader.matchAll(
            /nodeVar\d+ = vec3<f32>\( ([-\d., ]+) \);/g,
          ),
        ]
          .slice(1)
          .map((m) => m[1].split(",").map(Number));
        const nativeFaces = nodes
          .filter((n) => n.op === "choose")
          .reverse()
          .map((n) => nodes[n.inputs[1]].value);
        expect(nativeFaces).toHaveLength(6);
        expect(nativeFaces).toEqual(faces);
        const h = new Builder();
        h.output.color = h.loadTexel("volume", base, 0, "3d").offset(offset);
        const load = h.graph(),
          coords = load.nodes[load.nodes[load.color].uv];
        expect(coords.kind).toBe("constant");
        const operands = [
          ...read.fragmentShader.matchAll(/vec3<i32>\( ([-\d, ]+) \)/g),
        ].map((m) => m[1].split(",").map(Number));
        expect(operands).toEqual([coords.value, load.nodes[load.color].offset]);
        expect(read.fragmentShader).toContain("textureLoad(");
        expect(wgsl(load).code).toContain(
          "textureLoad(t_volume, vec3<i32>(n0) + vec3<i32>(1, -1, 2),",
        );
      } finally {
        release(b);
        release(read);
        image.dispose();
      }
    },
  ));

it("compiles union and intersection clipping for fragment discard, alpha coverage and vertex distances", () =>
  withObservedMethods(
    {
      ClippingNode:
        "isCacheable setup setupDefault setupAlphaToCoverage setupHardwareClipping",
    },
    () => {
      const unionPlanes = [new T.Vector4(1, 0, 0, 0.75)],
        intersectionPlanes = [new T.Vector4(0, 1, 0, 0.25)];
      // r187 clip uniforms encode dot(position,xyz) > w. Native signed
      // distances instead keep points when dot(position,normal)+constant >= 0.
      const plane = (p) => [-p.x, -p.y, -p.z, p.w];
      for (const mode of ["fragment", "alpha", "hardware"]) {
        const b = compile(
          null,
          { unionPlanes, intersectionPlanes },
          mode === "alpha",
          mode === "hardware",
        );
        try {
          expect(new T.ClippingNode().isCacheable(b)).toBe(false);
          const g = new Builder();
          g.output.color = g.constant([1, 1, 1, 1]);
          applyShaderClipping(g, g.attribute("position"), {
            mode,
            union: unionPlanes.map(plane),
            intersection: intersectionPlanes.map(plane),
          });
          const graph = g.graph();
          const code = wgsl(graph, undefined, false, true, true).code;
          expect(Boolean(graph.clipDistances)).toBe(b.hardwareClipping);
          expect(code.includes("@builtin(clip_distances)")).toBe(
            b.vertexShader.includes("@builtin( clip_distances )"),
          );
          const ref = b.fragmentShader;
          expect(code).toContain("discard;");
          expect(ref).toContain("discard;");
          for (const op of ["fwidth(", "smoothstep("]) {
            expect(code.split(op).length).toBe(ref.split(op).length);
            expect(ref.includes(op)).toBe(mode === "alpha");
          }
          const distances = graph.nodes.filter((n) => n.op === "dot");
          expect(distances).toHaveLength(2);
          // Recover the baked native plane equations and compare their signs
          // with the r187 plane tests, including points exactly on each boundary.
          const planes = [...unionPlanes, ...intersectionPlanes];
          for (const [i, dot] of distances.entries()) {
            const normal = graph.nodes[dot.right].value;
            const p = planes[i];
            for (const point of [
              new T.Vector3(),
              new T.Vector3(0.75, 0.25, 0),
              new T.Vector3(0.9, 0.4, 0),
            ]) {
              const distance = new T.Vector4(...point.toArray(), 1).dot(
                new T.Vector4(...normal),
              );
              expect(distance).toBeCloseTo(p.w - point.dot(p), 12);
            }
          }
          expect(graph.nodes.filter((n) => n.op === ">=")).toHaveLength(
            mode === "hardware" ? 1 : mode === "alpha" ? 0 : 2,
          );
          if (mode === "alpha") {
            expect(ref).toContain("1.0 - intersectionClipOpacity");
            expect(ref).toContain("DiffuseColor.w * clipOpacity");
            expect(graph.nodes[graph.color].parts.at(-1)).toBe(graph.coverage);
          } else {
            expect(ref).toContain("&& clipped");
            if (mode === "hardware") {
              expect(b.vertexShader).toContain("hw_clip_distances[ i ]");
              expect(graph.nodes[graph.clipDistances[0]]).toBe(distances[0]);
            }
          }
        } finally {
          release(b);
        }
      }
    },
  ));
