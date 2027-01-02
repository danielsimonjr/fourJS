import { describe, expect, it } from "vitest";
import {
  CancellationTokenSource,
  LanguageRegistry,
  MarkerService,
  MarkerSeverity,
  ModelRegistry,
  Uri,
} from "fourJS/ui/editor";
import { registerEditorScriptIntelliSense } from "../../examples/editor/script-intellisense.js";
import {
  traceImage,
  type TraceJob,
} from "../../examples/editor/path-tracer.js";
import { traceWorld } from "../../examples/editor/trace-scene.js";
import type {
  TraceMesh,
  TraceWorld,
} from "../../examples/editor/trace-types.js";
import {
  defaults,
  type Vec,
  type ViewSettings,
} from "../../examples/editor/types.js";

function world(view: Partial<ViewSettings>): TraceWorld {
  return traceWorld(
    { ...defaults, shading: "realistic", environment: "none", ...view },
    {},
  );
}

function plane(
  z: number,
  color: Vec = [0, 0, 0],
  emission: Vec = [0, 0, 0],
): TraceMesh {
  return {
    positions: new Float32Array([-100, -100, z, 100, -100, z, 0, 100, z]),
    color,
    emission,
    roughness: 0,
    metalness: 0,
    opacity: 1,
  };
}

function makeJob(
  meshes: TraceMesh[],
  overrides: Partial<TraceJob> = {},
): TraceJob {
  return {
    width: 1,
    height: 1,
    samples: 1,
    background: [0, 0, 0],
    toneMapping: "none",
    exposure: 1,
    shadows: true,
    scene: {
      lights: [],
      meshes,
      camera: {
        origin: [0, 0, 0],
        originX: [0, 0, 0],
        originY: [0, 0, 0],
        direction: [0, 0, -1],
        directionX: [0, 0, 0],
        directionY: [0, 0, 0],
      },
    },
    ...overrides,
  };
}

describe("examples/editor script language service integration", () => {
  it("provides live JS syntax diagnostics and document symbols alongside script IntelliSense", async () => {
    const languages = new LanguageRegistry();
    const models = new ModelRegistry();
    const markers = new MarkerService();
    const handle = registerEditorScriptIntelliSense(languages, models, markers);
    const broken = models.createModel(
      "function update(event) {\n  this.rotation.y += 1;\n",
      "javascript",
      Uri.parse("inmemory://script/broken.js"),
    );
    const valid = models.createModel(
      "const speed = 2;\nfunction update(event) {\n  this.rotation.y += speed * event.delta / 1000;\n}\n",
      "javascript",
      Uri.parse("inmemory://script/valid.js"),
    );
    try {
      const brokenMarkers = markers.getModelMarkers({ resource: broken.uri });
      expect(
        brokenMarkers.some((m) => m.severity === MarkerSeverity.Error),
      ).toBe(true);
      expect(markers.getModelMarkers({ resource: valid.uri })).toHaveLength(0);

      const token = new CancellationTokenSource().token;
      const providers = languages.getDocumentSymbolProviders("javascript");
      expect(providers.length).toBeGreaterThan(0);
      const symbols = await providers[0].provideDocumentSymbols(valid, token);
      expect(symbols?.some((s) => s.name === "update")).toBe(true);
    } finally {
      handle.dispose();
      broken.dispose();
      valid.dispose();
    }
  });
});

describe("examples/editor CPU path tracer tone mapping and multi-bounce fog", () => {
  it("applies distinct Cineon, AgX, and Neutral tone-mapping curves instead of exponential fallback", () => {
    const hdr = plane(-1, [0, 0, 0], [4.0, 0.5, 0.05]);
    const run = (toneMapping: ViewSettings["toneMapping"]) => [
      ...traceImage(makeJob([hdr], { toneMapping, exposure: 1 })),
    ];
    const cineon = run("cineon");
    const agx = run("agx");
    const neutral = run("neutral");

    // Exponential fallback 1 - exp(-4) = 0.9817 -> sRGB ~253, g=1-exp(-0.5)=0.3935 -> sRGB ~168.
    // True AgX desaturates high-intensity red into a brighter green/blue shoulder than exponential.
    expect(agx[1]).toBeGreaterThan(170);
    expect(agx[2]).toBeGreaterThan(100);
    // True Neutral preserves hue below shoulder and desaturates highlights cleanly differently from Cineon & AgX.
    expect(neutral).not.toEqual(agx);
    expect(neutral).not.toEqual(cineon);
    expect(cineon).not.toEqual(agx);
    // Exact analytical Cineon at 0.05 linear -> 0.04287 -> sRGB byte 58 (vs exponential 62).
    expect(Math.abs(cineon[2] - 58)).toBeLessThanOrEqual(1);
    // Exact analytical Neutral at [4.0, 0.5, 0.05] -> [0.9833, 0.3836, 0.3065] linear -> sRGB [253, 166, 150].
    expect(Math.abs(neutral[0] - 253)).toBeLessThanOrEqual(1);
    expect(Math.abs(neutral[1] - 166)).toBeLessThanOrEqual(1);
    expect(Math.abs(neutral[2] - 150)).toBeLessThanOrEqual(1);
  });

  it("applies distance fog along secondary mirror bounces without altering primary-miss sky", () => {
    const mirror: TraceMesh = {
      ...plane(-0.5),
      metalness: 1,
      color: [1, 1, 1],
    };
    // Distant red emissive backdrop behind the camera at z = +2.5 (total reflection distance = 3.0 from mirror).
    const behind = plane(2.5, [0, 0, 0], [1, 0, 0]);
    const clearFog = world({});
    const blueFog = world({
      fog: "linear",
      fogColor: "#0000ff",
      fogNear: 1,
      fogFar: 3,
    });
    const noFogPx = [
      ...traceImage(makeJob([mirror, behind], { world: clearFog, samples: 4 })),
    ];
    const fogPx = [
      ...traceImage(makeJob([mirror, behind], { world: blueFog, samples: 4 })),
    ];
    // Without fog, mirror reflects pure red (255, 0, 0).
    expect(noFogPx[0]).toBe(255);
    expect(noFogPx[2]).toBe(0);
    // With linear fog (near 1, far 3) and secondary hit at distance 3 from mirror,
    // secondary bounce is fully fogged to blue (0, 0, 255).
    expect(fogPx[0]).toBeLessThan(10);
    expect(fogPx[2]).toBeGreaterThan(245);
  });
});
