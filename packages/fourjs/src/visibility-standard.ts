import {
  HEMISPHERE_IRRADIANCE_WGSL,
  LIGHT_UNIFORM_WGSL,
  PUNCTUAL_LIGHT_WGSL,
  STANDARD_DIRECT_LOBE_WGSL,
} from "@fourjs/render-webgpu";
import type { StandardMaterial } from "@fourjs/materials";

/** Native direct-light BRDF evaluated on the reconstructed winning primitive. */
export const standardVisibilityShade = [
  LIGHT_UNIFORM_WGSL,
  HEMISPHERE_IRRADIANCE_WGSL,
  PUNCTUAL_LIGHT_WGSL,
  "const MIN_ROUGHNESS:f32=0.045;",
  STANDARD_DIRECT_LOBE_WGSL,
  `
fn shade(s:Surface)->vec4f{
  let n=s.normal;let albedo=s.color.rgb;let metal=s.metalRough.x;let rough=s.metalRough.y;
  let viewDirection=normalize(lights.cameraPosition.xyz-s.position);
  let nv=clamp(dot(n,viewDirection),0.0,1.0);
  let diffuse=eonDiffuse(albedo,s.diffuseRough,nv,-1.0,0.0)*(1.0-metal);
  let dielectric=min(vec3f(1.0),p.emissive.w*s.specular.rgb)*s.specular.a;
  let f0=mix(dielectric,albedo,metal);
  let f90=mix(s.specular.a,1.0,metal);let alpha=max(rough,MIN_ROUGHNESS);let alpha2=alpha*alpha*alpha*alpha;
  var shaded=(lights.ambientColor.xyz+hemisphereAmbient(length(n),n))*diffuse*s.occlusion;
  var transmit=1.0;
  if(length(n)>0.0){
    let v=viewDirection;let energyLoss=ggxEnergyLoss(alpha,nv);
    transmit=1.0-s.coat.x*(0.04+0.96*pow(1.0-clamp(dot(s.coatNormal,v),0.0,1.0),5.0));shaded*=transmit;
    let l=-lights.lightDirection.xyz;let nl=dot(n,l);
    if(nl>0.0 || (s.coat.x>0 && dot(s.coatNormal,l)>0)){shaded+=layeredLobe(n,v,l,nl,eonDiffuse(albedo,s.diffuseRough,nv,max(0.0,nl),dot(l,v))*(1.0-metal),dielectric,f0,f90,alpha2,energyLoss,s.coat.xy,s.coatNormal,s.sheen,vec4f(0),vec4f(0),p.uvRows[1].w)*lights.lightColor.xyz;}
    for(var i=0;i<i32(lights.counts.x);i++){let point=punctualLight(i,s.position);let nd=dot(n,point.direction);
      if(nd>0.0 || (s.coat.x>0 && dot(s.coatNormal,point.direction)>0)){shaded+=layeredLobe(n,v,point.direction,nd,eonDiffuse(albedo,s.diffuseRough,nv,max(0.0,nd),dot(point.direction,v))*(1.0-metal),dielectric,f0,f90,alpha2,energyLoss,s.coat.xy,s.coatNormal,s.sheen,vec4f(0),vec4f(0),p.uvRows[1].w)*point.irradiance;}
    }
  }
  return vec4f(shaded+transmit*s.emission,s.color.a);
}`,
].join("\n");

/** Packs the physical parameters and UV transforms into the resolve's shared draw block. */
export function writeVisibilityStandard(
  p: Float32Array,
  m: StandardMaterial,
): void {
  p.set([m.metalness, m.roughness, m.alphaCutoff ?? -1, Number(m.unlit)], 52);
  p.set([...m.emissive, m.dielectricReflectance], 56);
  p.set([...m.specularColor, m.specularIntensity], 60);
  p.set(
    [
      m.clearcoat,
      m.clearcoatRoughness,
      m.clearcoatNormalScale,
      Number(m.clearcoatNormalMapFlipY),
    ],
    64,
  );
  p.set([...m.sheenColor, m.sheenRoughness], 68);
  p.set(
    [
      m.normalScale,
      Number(m.normalMapFlipY),
      m.occlusionStrength,
      m.diffuseRoughness,
    ],
    232,
  );
  if (m.textureTransformRows)
    p.set(m.textureTransformRows.subarray(0, 160), 72);
  p[79] = m.retroreflectivity;
  // Use the same spare UV-row W words as the forward WebGPU shader.
  p[87] = m.normalScaleY;
  p[95] = m.clearcoatNormalScaleY;
}
