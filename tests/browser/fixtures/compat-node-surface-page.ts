import * as F from "fourJS/compat/webgpu";
import * as T from "fourJS/compat/tsl";

async function draw(gpu: boolean) {
  const renderer = gpu ? new F.WebGPURenderer() : new F.WebGLRenderer();
  const camera = new F.OrthographicCamera(-1, 1, 1, -1, 0.125, 10);
  camera.position.z = 2;
  const target = new F.RenderTarget(16, 16);
  const scene = new F.Scene();
  const geometry = new F.PlaneGeometry(2, 2);
  const hemi = new F.HemisphereLight(0xffffff, 0xffffff, Math.PI);
  const sun = new F.DirectionalLight(0xffffff, Math.PI / 2);
  sun.position.set(0, 0, 1);
  const red = T.uniform(0.25);
  const matte = new F.MeshLambertNodeMaterial({
    colorNode: T.vec3(red, T.cameraNear, 0.5),
  });
  const roughness = T.uniform(1);
  const metal = new F.MeshStandardNodeMaterial({
    colorNode: T.vec3(0.5, 0.25, 0.125),
    roughnessNode: roughness,
  });
  const weight = T.uniform(0);
  const coated = new F.MeshPhysicalNodeMaterial({
    color: 0,
    specularIntensity: 0,
    clearcoatNode: weight,
    clearcoatRoughness: 0.4,
  });
  const wax = new F.MeshSSSNodeMaterial({
    color: 0,
    thicknessColorNode: T.vec3(0.25, 0.125, 0),
  });
  const gloss = new F.MeshPhongNodeMaterial({
    color: 0,
    specularNode: T.vec3(0.2, 0, 0),
    shininessNode: T.float(4),
  });
  const cartoon = new F.MeshToonNodeMaterial({ color: 0x00ff00 });
  const normal = new F.MeshNormalNodeMaterial({ normalNode: T.vec3(0, 0, 1) });
  const capture = new F.MeshMatcapNodeMaterial({ colorNode: T.vec3(1, 0, 0) });
  const mesh = new F.Mesh<F.PlaneGeometry, F.NodeMaterial>(geometry, matte);
  scene.add(mesh, hemi);
  const pixel = async (surface: F.NodeMaterial) => {
    mesh.material = surface;
    renderer.render(scene, camera);
    const result = await renderer.readRenderTargetPixelsAsync(
      target,
      8,
      8,
      1,
      1,
    );
    return Array.from(result.slice(0, 3));
  };
  try {
    await renderer.init();
    renderer.setRenderTarget(target);
    const sky = await pixel(matte);
    red.value = 0.75;
    hemi.intensity = Math.PI / 2;
    camera.near = 0.25;
    camera.updateProjectionMatrix();
    const dim = await pixel(matte);
    scene.remove(hemi);
    scene.add(sun);
    const dielectric = await pixel(metal);
    metal.metalness = 1;
    const brushed = await pixel(metal);
    roughness.value = 0.5;
    const polished = await pixel(metal);
    const uncoated = await pixel(coated);
    weight.value = 0.5;
    const clearcoat = await pixel(coated);
    const specular = await pixel(gloss);
    const band = await pixel(cartoon);
    sun.position.z = -1;
    const translucent = await pixel(wax);
    const packed = await pixel(normal);
    normal.normalNode = null;
    normal.flatShading = true;
    normal.positionNode = T.vec3(
      T.positionLocal.xy,
      T.positionLocal.x.mul(0.75),
    );
    const tilted = await pixel(normal);
    const matcap = await pixel(capture);
    matte.fragmentNode = T.vec3(0, 0, 1);
    const override = await pixel(matte);
    matte.fragmentNode = null;
    matte.positionNode = T.positionLocal.add(T.vec3(3, 0, 0));
    const outside = await pixel(matte);
    return {
      sky,
      dim,
      dielectric,
      brushed,
      polished,
      uncoated,
      clearcoat,
      specular,
      band,
      packed,
      tilted,
      translucent,
      matcap,
      override,
      outside,
    };
  } finally {
    mesh.native.dispose();
    for (const m of [
      matte,
      metal,
      coated,
      wax,
      gloss,
      cartoon,
      normal,
      capture,
    ])
      m.dispose();
    geometry.dispose();
    target.dispose();
    renderer.dispose();
  }
}
declare global {
  interface Window {
    probeNodeSurfaces: typeof draw;
  }
}
window.probeNodeSurfaces = draw;
document.body.dataset.nodeSurfaces = "ready";
