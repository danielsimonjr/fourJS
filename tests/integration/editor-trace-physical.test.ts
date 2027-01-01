import { describe, expect, it } from "vitest";
import { planeGeometry } from "fourJS/geometry";
import { StandardMaterial } from "fourJS/materials";
import { Vector3 } from "fourJS/math";
import { Mesh, Texture } from "fourJS/render";
import { DirectionalLight, Group, OrthographicCamera } from "fourJS/scene";
import { traceImage } from "../../examples/editor/path-tracer.js";
import { traceScene } from "../../examples/editor/trace-scene.js";

function renderRoot(
  root: Group,
  options: {
    cameraZ?: number;
    cameraTiltX?: number;
    samples?: number;
    background?: [number, number, number];
    darkWorld?: boolean;
  } = {},
) {
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 20,
  });
  camera.position.set(0, 0, options.cameraZ ?? 4);
  if (options.cameraTiltX) {
    camera.position.set(
      0,
      Math.sin(options.cameraTiltX) * 4,
      Math.cos(options.cameraTiltX) * 4,
    );
    camera.lookAt(new Vector3(0, 0, 0));
  }
  const scene = traceScene(root, camera, 1, 1);
  return traceImage({
    width: 1,
    height: 1,
    samples: options.samples ?? 16,
    background: options.background ?? [0, 0, 0],
    ...(options.darkWorld && {
      world: { sky: [0, 0, 0], ground: [0, 0, 0], sun: 0 },
    }),
    shadows: true,
    exposure: 1,
    toneMapping: "none",
    scene,
  });
}

function quad(material: StandardMaterial, z = 0) {
  const mesh = new Mesh(planeGeometry({ width: 4, height: 4 }), material);
  mesh.position.set(0, 0, z);
  return mesh;
}

describe("editor path tracer physical scattering layers", () => {
  it("adds a sharp clearcoat specular highlight over a rough base and respects clearcoatMap", () => {
    const make = (clearcoat: number, map: Texture | null = null) => {
      const root = new Group();
      const mat = new StandardMaterial({
        baseColor: [0.3, 0.02, 0.02, 1],
        roughness: 0.95,
        metalness: 0,
        clearcoat,
        clearcoatRoughness: 0.05,
        clearcoatMap: map,
      });
      const light = new DirectionalLight({
        color: [1, 1, 1],
        intensity: 4,
      });
      light.position.set(0, 0, 5);
      light.lookAt(new Vector3(0, 0, 0));
      const mesh = quad(mat);
      root.add(mesh, light);
      const px = renderRoot(root);
      mesh.geometry.dispose();
      mat.dispose();
      return Array.from(px.slice(0, 3));
    };

    const matte = make(0);
    const coated = make(1);
    // Clearcoat adds a strong white highlight on top of the rough red base.
    expect(coated[1]).toBeGreaterThan(matte[1] + 60);
    expect(coated[2]).toBeGreaterThan(matte[2] + 60);

    // Zeroed clearcoatMap suppresses the coat back to the matte baseline.
    const zeroMap = new Texture({
      width: 1,
      height: 1,
      format: "rgba8unorm",
      data: Uint8Array.of(0, 0, 0, 255),
    });
    try {
      const masked = make(1, zeroMap);
      expect(masked[1]).toBeLessThan(coated[1] - 50);
    } finally {
      zeroMap.dispose();
    }
  });

  it("adds colored grazing sheen to dark diffuse fabric surfaces", () => {
    const make = (sheenColor: [number, number, number]) => {
      const root = new Group();
      const mat = new StandardMaterial({
        baseColor: [0.02, 0.02, 0.02, 1],
        roughness: 0.9,
        metalness: 0,
        sheenColor,
        sheenRoughness: 0.35,
      });
      const light = new DirectionalLight({
        color: [1, 1, 1],
        intensity: 6,
      });
      // Grazing illumination + grazing camera tilt.
      light.position.set(0, -3.5, 1.5);
      light.lookAt(new Vector3(0, 0, 0));
      const mesh = quad(mat);
      root.add(mesh, light);
      const px = renderRoot(root, { cameraTiltX: 1.25 });
      mesh.geometry.dispose();
      mat.dispose();
      return Array.from(px.slice(0, 3));
    };

    const plain = make([0, 0, 0]);
    const velvet = make([0.1, 0.9, 1.0]);
    expect(velvet[2]).toBeGreaterThan(plain[2] + 25);
    expect(velvet[1]).toBeGreaterThan(plain[1] + 20);
    expect(velvet[2]).toBeGreaterThan(velvet[0] + 15);
  });

  it("transmits light through refractive glass with Beer-Lambert volume attenuation", () => {
    const make = (
      transmission: number,
      attenuationColor: [number, number, number] = [1, 1, 1],
      attenuationDistance = Infinity,
    ) => {
      const root = new Group();
      const backdropMat = new StandardMaterial({
        baseColor: [0, 0, 0, 1],
        emissive: [1, 1, 1],
        roughness: 1,
      });
      const glassMat = new StandardMaterial({
        baseColor: [1, 1, 1, 1],
        roughness: 0,
        metalness: 0,
        ior: 1.05,
        transmission,
        thickness: 2,
        attenuationColor,
        attenuationDistance,
      });
      const back = quad(backdropMat, -2);
      const front = quad(glassMat, 0);
      root.add(back, front);
      const px = renderRoot(root, { samples: 32, darkWorld: true });
      back.geometry.dispose();
      front.geometry.dispose();
      backdropMat.dispose();
      glassMat.dispose();
      return Array.from(px.slice(0, 3));
    };

    const opaque = make(0);
    const clearGlass = make(1);
    const cyanGlass = make(1, [0.05, 0.95, 0.95], 1);

    // Opaque blocks the white emissive backdrop; clear glass transmits it cleanly.
    expect(opaque[0]).toBeLessThan(20);
    expect(clearGlass[0]).toBeGreaterThan(180);
    expect(clearGlass[1]).toBeGreaterThan(180);
    // Cyan attenuation absorbs red while preserving green & blue.
    expect(cyanGlass[0]).toBeLessThan(clearGlass[0] - 100);
    expect(cyanGlass[1]).toBeGreaterThan(cyanGlass[0] + 100);
    expect(cyanGlass[2]).toBeGreaterThan(cyanGlass[0] + 100);
  });

  it("casts a shadow where the transmission map is black", () => {
    const shade = (map?: number) => {
      const root = new Group();
      const light = new DirectionalLight({ intensity: 3, castShadow: true });
      light.position.set(0, 0, 5);
      light.lookAt(new Vector3(0, 0, 0));
      const floorMat = new StandardMaterial({ roughness: 1 });
      const glassMat = new StandardMaterial({
        transmission: 1,
        side: "double",
      });
      const image =
        map === undefined
          ? null
          : new Texture({
              width: 1,
              height: 1,
              data: Uint8Array.of(map, map, map, 255),
            });
      if (image) glassMat.transmissionMap = image;
      const floor = quad(floorMat, 0);
      floor.receiveShadow = true;
      // The camera is between the floor and the glass, so it sees only the shadow.
      const glass = quad(glassMat, 2);
      glass.castShadow = true;
      root.add(light, floor, glass);
      const pixel = renderRoot(root, {
        cameraZ: 1.5,
        samples: 64,
        darkWorld: true,
      })[0];
      for (const mesh of [floor, glass]) mesh.geometry.dispose();
      for (const resource of [floorMat, glassMat, image]) resource?.dispose();
      return pixel;
    };
    expect(shade()).toBeGreaterThan(40);
    expect(shade(255)).toBeGreaterThan(40);
    expect(shade(0)).toBeLessThan(5);
  });

  it("applies thin-film iridescence color shift depending on film thickness", () => {
    const make = (iridescence: number, thicknessNm: number) => {
      const root = new Group();
      const mat = new StandardMaterial({
        baseColor: [0.02, 0.02, 0.02, 1],
        roughness: 0.35,
        metalness: 0,
        iridescence,
        iridescenceIOR: 1.35,
        iridescenceThicknessRange: [thicknessNm, thicknessNm],
      });
      const light = new DirectionalLight({
        color: [1, 1, 1],
        intensity: 1.2,
      });
      light.position.set(0, 0, 5);
      light.lookAt(new Vector3(0, 0, 0));
      const mesh = quad(mat);
      root.add(mesh, light);
      const px = renderRoot(root, { samples: 16, darkWorld: true });
      mesh.geometry.dispose();
      mat.dispose();
      return Array.from(px.slice(0, 3));
    };

    const base = make(0, 400);
    const thinA = make(1, 240);
    const thinB = make(1, 420);
    // Iridescence breaks neutral white dielectric specular symmetry (R != G or G != B)
    // and different film thicknesses produce distinct spectral shifts.
    const spreadBase = Math.max(...base) - Math.min(...base);
    const spreadA = Math.max(...thinA) - Math.min(...thinA);
    const spreadB = Math.max(...thinB) - Math.min(...thinB);
    expect(Math.max(spreadA, spreadB)).toBeGreaterThan(spreadBase + 15);
    const diffAB =
      Math.abs(thinA[0] - thinB[0]) +
      Math.abs(thinA[1] - thinB[1]) +
      Math.abs(thinA[2] - thinB[2]);
    expect(diffAB).toBeGreaterThan(20);
  });
});
