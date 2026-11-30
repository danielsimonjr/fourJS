import type { ColladaCamera, ColladaLight } from "@fourjs/assets";
import { srgbToLinear } from "@fourjs/math";
import {
  DirectionalLight,
  LightProbe,
  OrthographicCamera,
  PerspectiveCamera,
  PointLight,
  SpotLight,
} from "@fourjs/scene";

/** Instantiates a COLLADA projection with physical clipping distances in metres. */
export function colladaCamera(source: ColladaCamera, units: number) {
  const near = source.near * units,
    far = source.far * units;
  const camera =
    source.projection === "perspective"
      ? new PerspectiveCamera({
          fieldOfView: (source.vertical * Math.PI) / 180,
          aspect: source.aspect,
          autoAspect: false,
          near,
          far,
        })
      : new OrthographicCamera({
          left: -source.horizontal * units,
          right: source.horizontal * units,
          bottom: -source.vertical * units,
          top: source.vertical * units,
          near,
          far,
        });
  camera.ignoreViewScale = true;
  camera.name = source.name ?? source.id;
  return camera;
}

/** Converts COLLADA's sRGB light colors, local cone angles and quadratic ranges into native emitters. */
export function colladaLight(source: ColladaLight, units: number) {
  const color: [number, number, number] = [
    srgbToLinear(source.color[0]),
    srgbToLinear(source.color[1]),
    srgbToLinear(source.color[2]),
  ];
  const quadratic = source.attenuation[2];
  const range = quadratic > 0 ? units / Math.sqrt(quadratic) : 0;
  let light: LightProbe | DirectionalLight | PointLight | SpotLight;
  if (source.type === "ambient") {
    // A constant spherical radiance field has just the normalized Y00 coefficient.
    light = new LightProbe();
    light.sh.coefficients[0]
      .set(...color)
      .multiplyScalar(Math.sqrt(4 * Math.PI));
  } else if (source.type === "directional")
    light = new DirectionalLight({ color });
  else if (source.type === "point") light = new PointLight({ color, range });
  else {
    const cone = (source.falloffAngle * Math.PI) / 180;
    light = new SpotLight({
      color,
      range,
      innerConeAngle: cone,
      outerConeAngle: cone,
    });
    light.metadata.colladaFalloffExponent = source.falloffExponent;
  }
  if (source.type === "point" || source.type === "spot")
    light.metadata.colladaAttenuation = [...source.attenuation];
  light.name = source.name ?? source.id;
  return light;
}
