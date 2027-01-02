import { describe, expect, it } from "vitest";
import { BufferGeometry } from "fourJS/geometry";
import { StandardMaterial } from "fourJS/materials";
import { buildRenderList, buildViewRenderList } from "fourJS/render";
import {
  Group,
  PerspectiveCamera,
  Scene,
  createFullscreenViewport,
} from "fourJS/scene";
import { importModels } from "../../examples/editor/formats.js";
import { ModelFiles } from "../../examples/editor/model-files.js";
import { splitClip } from "../../examples/editor/clip-playback.js";
import { pointDisplay } from "../../examples/editor/point-display.js";
import { transmissionWeight } from "../../examples/editor/path-tracer.js";
import { traceScene } from "../../examples/editor/trace-scene.js";
import { initialSettings } from "../../examples/editor/types.js";

const width = (positions: ArrayLike<number>) => {
  const x = Array.from(positions).filter((_, index) => index % 3 === 0);
  return Math.max(...x) - Math.min(...x);
};

describe("editor path tracer", () => {
  it.each([1, 2])(
    "traces an attenuated point as wide as the renderer draws it, zoom %d",
    (zoom) => {
      const source = new BufferGeometry({
        positions: Float32Array.of(0, 0, 0),
        mode: "points",
      });
      const material = new StandardMaterial({ baseColor: [1, 1, 1, 1] });
      const display = pointDisplay(source);
      display.update(
        material,
        { pointSize: 1, sizeAttenuation: true },
        [1, 1, 1, 1],
        0,
      );
      const cloud = display.cloud;
      const camera = new PerspectiveCamera({
        fieldOfView: (50 * Math.PI) / 180,
        aspect: 2,
        near: 0.1,
        far: 100,
      });
      camera.zoom = zoom;
      camera.updateProjectionMatrix();
      camera.position.set(0, 0, 5);
      const pixels = { width: 800, height: 400 };
      const scene = new Scene();
      scene.add(cloud);
      scene.add(camera);
      const [drawn] = buildViewRenderList(
        buildRenderList(scene, []),
        createFullscreenViewport(camera),
        [],
        { pixels },
      );
      const expected = width(drawn.geometry.positions);
      const root = new Group();
      root.add(cloud);
      const traced = traceScene(root, camera, pixels.width, pixels.height);
      expect(width(traced.meshes[0].positions)).toBeCloseTo(expected, 5);
      display.dispose();
      source.dispose();
      material.dispose();
    },
  );

  it.each([1, 0.5, 0.2])(
    "weights the transmission lobe by its share, transmission %d",
    (transmission) => {
      const fresnel = [0.04, 0.1, 0.2] as const;
      const coat = 0.9;
      const specular = 0.3;
      const probability = (1 - specular) * transmission;
      const weight = transmissionWeight(
        fresnel,
        transmission,
        coat,
        probability,
      );
      fresnel.forEach((value, channel) =>
        expect(probability * weight[channel]).toBeCloseTo(
          transmission * (1 - value) * coat,
          12,
        ),
      );
    },
  );
});

describe("editor clips", () => {
  it("refuses to split a clip that another clip uses as a layer", () => {
    const layer = {
      source: "Move",
      from: 0,
      to: 1,
      startWeight: 1,
      endWeight: 1,
    };
    const settings = {
      ...initialSettings,
      duration: 4,
      clips: [
        { name: "Move", start: 0, end: 2 },
        { name: "Main", start: 2, end: 4, layers: [layer] },
      ],
      activeClip: "Move",
    };
    expect(() => splitClip(settings, 1)).toThrow(/uses "Move" as a layer/);
  });
});

describe("editor model selection", () => {
  it("loads loose names that hold path or URL characters", () => {
    const names = [
      "Scan 12:30.stl",
      "a\\b.stl",
      "100%.png",
      "skin#1.png",
      "plain.png",
    ];
    const chosen = names.map((name) => new File(["x"], name));
    const files = new ModelFiles(chosen, {} as never);
    expect(files.find("100%.png")).toBe(chosen[2]);
    expect(files.find("skin#1.png")).toBe(chosen[3]);
    expect(files.find("plain.png?v=1")).toBe(chosen[4]);
    expect(() => files.find("c:/other.png")).toThrow(/External/);
  });

  it.each(["Scan 12:30.stl", "a\\b.stl"])(
    "imports the loose file %s",
    async (name) => {
      const stl =
        "solid t\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid t\n";
      const imported = await importModels([new File([stl], name)]);
      expect(imported).toBeDefined();
    },
  );
});
