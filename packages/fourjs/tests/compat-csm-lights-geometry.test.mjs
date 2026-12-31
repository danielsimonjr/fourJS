import { describe, expect, it } from "vitest";
import {
  BoxGeometry,
  BufferGeometry,
  Float32BufferAttribute,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Plane,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
  Matrix4,
} from "../src/compat/three.js";
import { FlakesTexture } from "../src/compat/addons/textures/FlakesTexture.js";
import { LightProbeGenerator } from "../src/compat/addons/lights/LightProbeGenerator.js";
import { CSMFrustum } from "../src/compat/addons/csm/CSMFrustum.js";
import { CSM } from "../src/compat/addons/csm/CSM.js";
import { CSMHelper } from "../src/compat/addons/csm/CSMHelper.js";
import { ConvexObjectBreaker } from "../src/compat/addons/misc/ConvexObjectBreaker.js";
import {
  compressNormals,
  compressPositions,
  compressUvs,
} from "../src/compat/addons/utils/GeometryCompressionUtils.js";
import {
  MAX_LODS,
  MESHLET_SIZE,
  createMeshlets,
  ready,
} from "../src/compat/addons/utils/MeshletGeometryUtils.js";
import { UVsDebug } from "../src/compat/addons/utils/UVsDebug.js";

function makeUniformCube(r, g, b, size = 4, colorSpace = "") {
  const faces = Array.from({ length: 6 }, () => {
    const data = new Uint8Array(size * size * 4);
    for (let i = 0; i < data.length; i += 4) {
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
    return { width: size, height: size, data };
  });
  return { images: faces, colorSpace };
}

describe("compat textures/lights/CSM/geometry utilities", () => {
  it("FlakesTexture builds a deterministic normal-map surface with upward Z bias", () => {
    const surface = new FlakesTexture(64, 64);
    expect(surface.width).toBe(64);
    expect(surface.height).toBe(64);
    expect(typeof surface.getContext).toBe("function");
    const ctx = surface.getContext("2d");
    expect(ctx).not.toBeNull();
    const pixels = ctx.getImageData(0, 0, 64, 64).data;
    expect(pixels.length).toBe(64 * 64 * 4);
    // Base normal is rgb(127,127,255) and every flake has positive Z.
    let blueSum = 0;
    let nonBasePixels = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      blueSum += pixels[i + 2];
      if (pixels[i] !== 127 || pixels[i + 1] !== 127 || pixels[i + 2] !== 255)
        nonBasePixels++;
    }
    expect(blueSum / (64 * 64)).toBeGreaterThan(180);
    expect(nonBasePixels).toBeGreaterThan(0);
  });

  it("LightProbeGenerator integrates L2 spherical harmonics from cube textures and render targets", () => {
    // Uniform white linear cube -> SH c0 = (1,1,1) * 2*sqrt(pi) in r187 irradiance normalization.
    // Specifically in r187 LightProbeGenerator: norm = 4*pi / totalWeight, Y00 = 0.282095 = 1/(2*sqrt(pi)),
    // sum(color * Y00 * dOmega) * norm = color * Y00 * 4*pi = color * 2*sqrt(pi) / 2? Wait:
    // r187 multiplies basis by color * weight and scales by 4*pi / totalWeight =>
    // c0 = color * 0.282095 * 4 * pi = color * 2 * sqrt(pi) ≈ color * 3.5449077.
    const white = makeUniformCube(255, 255, 255, 8, "");
    const probe = LightProbeGenerator.fromCubeTexture(white);
    expect(probe.isLightProbe).toBe(true);
    const c0 = probe.sh.coefficients[0];
    expect(c0.x).toBeCloseTo(2 * Math.sqrt(Math.PI), 2);
    expect(c0.y).toBeCloseTo(2 * Math.sqrt(Math.PI), 2);
    expect(c0.z).toBeCloseTo(2 * Math.sqrt(Math.PI), 2);
    // Higher bands must cancel out for an isotropic cube.
    for (let i = 1; i < 9; i++) {
      expect(Math.abs(probe.sh.coefficients[i].x)).toBeLessThan(1e-2);
    }

    // sRGB mid-grey (128/255 ≈ 0.502) converts to linear ≈ 0.21586 before SH projection.
    const srgbGrey = makeUniformCube(128, 128, 128, 4, SRGBColorSpace);
    const srgbProbe = LightProbeGenerator.fromCubeTexture(srgbGrey);
    expect(srgbProbe.sh.coefficients[0].x).toBeLessThan(
      probe.sh.coefficients[0].x * 0.3,
    );

    // fromCubeRenderTarget reads 6 faces via renderer.readRenderTargetPixels.
    const red = makeUniformCube(255, 0, 0, 4, "");
    const fakeRenderer = {
      readRenderTargetPixels(_rt, _x, _y, _w, _h, buffer, faceIndex) {
        buffer.set(red.images[faceIndex].data);
      },
    };
    const rtProbe = LightProbeGenerator.fromCubeRenderTarget(fakeRenderer, {
      width: 4,
      texture: { colorSpace: "" },
    });
    expect(rtProbe.sh.coefficients[0].x).toBeCloseTo(2 * Math.sqrt(Math.PI), 2);
    expect(rtProbe.sh.coefficients[0].y).toBeCloseTo(0, 3);
    expect(rtProbe.sh.coefficients[0].z).toBeCloseTo(0, 3);
  });

  it("CSMFrustum, CSM, and CSMHelper split camera frustums and manage cascade directional lights", () => {
    const scene = new Scene();
    const camera = new PerspectiveCamera(60, 16 / 9, 0.5, 100);
    camera.position.set(0, 5, 10);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld(true);
    camera.updateProjectionMatrix();

    const frustum = new CSMFrustum({ webGL: true });
    frustum.setFromProjectionMatrix(camera.projectionMatrix, 100);
    expect(frustum.vertices.near).toHaveLength(4);
    expect(frustum.vertices.far).toHaveLength(4);

    const splits = [new CSMFrustum(), new CSMFrustum()];
    frustum.split([0.25, 1], splits);
    expect(splits[0].vertices.near[0].z).toBeCloseTo(
      frustum.vertices.near[0].z,
      4,
    );
    expect(splits[1].vertices.far[0].z).toBeCloseTo(
      frustum.vertices.far[0].z,
      4,
    );

    const csm = new CSM({
      parent: scene,
      camera,
      cascades: 3,
      maxFar: 60,
      mode: "practical",
      shadowMapSize: 512,
      lightDirection: new Vector3(-1, -1, -1).normalize(),
    });
    expect(csm.lights).toHaveLength(3);
    expect(csm.breaks).toHaveLength(3);
    expect(csm.breaks[2]).toBeCloseTo(1, 5);
    expect(csm.breaks[0]).toBeGreaterThan(0);
    expect(csm.breaks[0]).toBeLessThan(csm.breaks[1]);

    csm.update();
    for (const light of csm.lights) {
      expect(light.castShadow).toBe(true);
      expect(light.shadow.camera.right).toBeGreaterThan(
        light.shadow.camera.left,
      );
      expect(light.shadow.camera.top).toBeGreaterThan(
        light.shadow.camera.bottom,
      );
    }

    const material = new MeshStandardMaterial();
    csm.setupMaterial(material);

    const helper = new CSMHelper(csm);
    helper.update();
    helper.displayFrustum = false;
    helper.updateVisibility();
    expect(helper.frustumLines.visible).toBe(false);
    helper.dispose();

    csm.remove();
    csm.dispose();
    expect(scene.children.length).toBe(0);
  });

  it("ConvexObjectBreaker cuts and fractures convex meshes conserving total mass", () => {
    const breaker = new ConvexObjectBreaker(0.05, 0.01);
    const box = new Mesh(new BoxGeometry(2, 2, 2), new MeshStandardMaterial());
    box.position.set(1, 2, 3);
    box.updateMatrixWorld(true);
    breaker.prepareBreakableObject(
      box,
      8,
      new Vector3(1, 0, 0),
      new Vector3(0, 1, 0),
      true,
    );

    const output = { object1: null, object2: null };
    const cut = breaker.cutByPlane(
      box,
      new Plane(new Vector3(1, 0, 0), -1),
      output,
    );
    expect(cut).toBe(2);
    expect(output.object1).not.toBeNull();
    expect(output.object2).not.toBeNull();
    expect(
      output.object1.userData.mass + output.object2.userData.mass,
    ).toBeCloseTo(8, 3);

    const debris = breaker.subdivideByImpact(
      box,
      new Vector3(1, 2, 3),
      new Vector3(0, 0, 1),
      2,
      1,
    );
    expect(debris.length).toBeGreaterThan(1);
    const totalMass = debris.reduce(
      (sum, piece) => sum + piece.userData.mass,
      0,
    );
    expect(totalMass).toBeCloseTo(8, 2);

    const m = new Matrix4().makeTranslation(5, 6, 7);
    const v = new Vector3(1, 0, 0);
    ConvexObjectBreaker.transformFreeVector(v, m);
    expect(v.x).toBeCloseTo(1, 5);
    expect(v.y).toBeCloseTo(0, 5);
  });

  it("GeometryCompressionUtils compresses normals, positions, and UVs via native geometry encoders", () => {
    const mesh = new Mesh(
      new SphereGeometry(1, 12, 8),
      new MeshStandardMaterial(),
    );
    compressNormals(mesh, "OCT1Byte");
    const oct1 = mesh.geometry.getAttribute("normal");
    expect(oct1.array).toBeInstanceOf(Int8Array);
    expect(oct1.itemSize).toBe(2);
    expect(oct1.toFloat32().length).toBe(oct1.count * 3);

    const meshDefault = new Mesh(
      new BoxGeometry(1, 1, 1),
      new MeshStandardMaterial(),
    );
    compressNormals(meshDefault, "DEFAULT");
    const defNorm = meshDefault.geometry.getAttribute("normal");
    expect(defNorm.array).toBeInstanceOf(Uint8Array);
    expect(defNorm.toFloat32().length).toBe(defNorm.count * 3);
    expect(() => compressNormals(meshDefault, "BOGUS")).toThrow(RangeError);

    const mesh2 = new Mesh(
      new BoxGeometry(2, 2, 2),
      new MeshStandardMaterial(),
    );
    compressNormals(mesh2, "OCT2Byte");
    expect(mesh2.geometry.getAttribute("normal").array).toBeInstanceOf(
      Int16Array,
    );
    expect(mesh2.geometry.getAttribute("normal").itemSize).toBe(2);
    expect(mesh2.geometry.getAttribute("normal").toFloat32().length).toBe(
      mesh2.geometry.getAttribute("normal").count * 3,
    );

    const mesh3 = new Mesh(
      new BoxGeometry(2, 2, 2),
      new MeshStandardMaterial(),
    );
    compressNormals(mesh3, "ANGLES");
    expect(mesh3.geometry.getAttribute("normal").array).toBeInstanceOf(
      Uint16Array,
    );
    expect(mesh3.geometry.getAttribute("normal").itemSize).toBe(2);
    expect(mesh3.geometry.getAttribute("normal").toFloat32().length).toBe(
      mesh3.geometry.getAttribute("normal").count * 3,
    );

    compressPositions(mesh3);
    expect(mesh3.geometry.getAttribute("position").array).toBeInstanceOf(
      Uint16Array,
    );
    expect(mesh3.geometry.getAttribute("position").itemSize).toBe(3);

    compressUvs(mesh3);
    expect(mesh3.geometry.getAttribute("uv").array).toBeInstanceOf(Uint16Array);
    expect(mesh3.geometry.getAttribute("uv").itemSize).toBe(2);
    // Native BufferGeometry still unpacks compressed streams cleanly for rendering.
    expect(mesh3.geometry.native.normals.length).toBe(
      mesh3.geometry.getAttribute("position").count * 3,
    );
    expect(mesh3.geometry.native.positions.length).toBe(
      mesh3.geometry.getAttribute("position").count * 3,
    );
    expect(() => compressUvs({ geometry: new BufferGeometry() })).toThrow();
  });

  it("MeshletGeometryUtils, FlakesTexture, and UVsDebug cover LOD, DOM canvas, and error branches", async () => {
    expect(MAX_LODS).toBeGreaterThanOrEqual(4);
    expect(MESHLET_SIZE).toBe(64);
    await expect(ready).resolves.toBeUndefined();

    const sphere = new SphereGeometry(1, 16, 12);
    const meshlets = createMeshlets(sphere, { maxTriangles: 32 });
    expect(meshlets.clusters.length).toBeGreaterThan(1);
    expect(meshlets.indices.length).toBeGreaterThan(0);

    const withLods = createMeshlets(sphere, {
      maxTriangles: 32,
      lods: true,
    });
    expect(withLods.levels.length).toBeGreaterThanOrEqual(1);
    expect(withLods.clusters.length).toBeGreaterThan(0);

    const flakeCanvas = new FlakesTexture(16, 16);
    const fctx = flakeCanvas.getContext("2d");
    fctx.clearRect(0, 0, 4, 4);
    fctx.drawImage({}, 0, 0);
    fctx.beginPath();
    fctx.fill();
    fctx.fillStyle = "invalid";
    fctx.fillRect(0, 0, 2, 2);
    fctx.fillStyle = 123;
    fctx.fillRect(0, 0, 2, 2);
    expect(flakeCanvas.getContext("webgl")).toBeNull();
    expect(() => new FlakesTexture(0, 16)).toThrow(RangeError);

    const canvas = UVsDebug(new BoxGeometry(1, 1, 1), 256);
    expect(canvas.width).toBe(256);
    expect(canvas.height).toBe(256);
    expect(typeof canvas.svg).toBe("string");
    expect(canvas.svg).toContain("<svg");
    expect(canvas.svg).toContain("<polygon");

    const prevDoc = globalThis.document;
    const strokes = [];
    globalThis.document = {
      createElement() {
        const ctx = {
          fillStyle: "",
          strokeStyle: "",
          font: "",
          fillRect() {},
          clearRect() {},
          drawImage() {},
          beginPath() {},
          arc() {},
          fill() {},
          moveTo() {},
          lineTo() {},
          closePath() {},
          stroke() {
            strokes.push(1);
          },
          fillText() {},
          getImageData(_x, _y, w, h) {
            return {
              data: new Uint8ClampedArray(w * h * 4),
              width: w,
              height: h,
            };
          },
        };
        return {
          width: 0,
          height: 0,
          getContext: () => ctx,
        };
      },
    };
    try {
      const domFlakes = new FlakesTexture(8, 8);
      expect(domFlakes.width).toBe(8);
      const domUv = UVsDebug(new BoxGeometry(1, 1, 1), 128);
      expect(domUv.width).toBe(128);
      expect(strokes.length).toBeGreaterThan(0);
      const nonIndexed = new BoxGeometry(1, 1, 1).toNonIndexed();
      const domUvNonIndexed = UVsDebug(nonIndexed, 64);
      expect(domUvNonIndexed.width).toBe(64);
    } finally {
      if (prevDoc === undefined) delete globalThis.document;
      else globalThis.document = prevDoc;
    }
  });

  it("rejects a plain itemSize-2 normal that was not written by normal compression", () => {
    const geometry = new BufferGeometry();
    expect(() =>
      geometry.setAttribute(
        "normal",
        new Float32BufferAttribute([1, 0, 0, 1, 0, 1], 2),
      ),
    ).toThrow(
      "Expected xyz, uv, xyzw tangent, four skin influences, RGB or RGBA vertex data, or a valid named shader input.",
    );
  });
});
