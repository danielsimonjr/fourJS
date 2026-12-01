import { IesProfileBank, type SceneLights } from "@fourjs/render";
import {
  GPU_BUFFER_USAGE,
  GPU_SHADER_STAGE,
  type GpuBuffer,
  type GpuDevice,
} from "./webgpu-device.js";
import { setWgpuIes } from "./wgpu-ies-registry.js";
const sampling = `@group(1) @binding(5) var<storage,read> iesData:array<f32>;
fn cookieRGB(base:i32,width:i32,pos:vec2i)->vec3f{
  let k=base+3*(pos.y*width+pos.x);
  return vec3f(iesData[k],iesData[k+1],iesData[k+2]);
}
fn projectorCookie(slot:i32,axis:vec3f,ray:vec3f,mode:f32)->vec3f{
  let k=24+4*slot;
  let t=vec4f(iesData[k],iesData[k+1],iesData[k+2],iesData[k+3]);
  let lens=t/(vec4f(1)-t);
  let depth=dot(axis,ray);
  if(depth<=lens.z || depth>=lens.w){return vec3f(1);}
  let right=normalize(cross(axis,select(vec3f(0,1,0),vec3f(0,0,1),abs(axis.y)>0.999)));
  let uv=0.5+0.5*vec2f(dot(right,ray)/lens.x,dot(cross(right,axis),ray))*lens.y/depth;
  if(any(uv<=vec2f(0)) || any(uv>=vec2f(1))){return vec3f(1);}
  let base=i32(iesData[slot*3]); let dims=vec2i(i32(iesData[slot*3+1]),i32(iesData[slot*3+2]));
  let texel=uv*vec2f(dims);
  if((mode>=12 && mode<16) || mode==17){return cookieRGB(base,dims.x,vec2i(texel));}
  let at=texel-0.5; let lo=vec2i(floor(at)); let hi=min(lo+vec2i(1),dims-vec2i(1));let a=max(lo,vec2i(0));
  return mix(mix(cookieRGB(base,dims.x,a),cookieRGB(base,dims.x,vec2i(hi.x,a.y)),fract(at.x)),
    mix(cookieRGB(base,dims.x,vec2i(a.x,hi.y)),cookieRGB(base,dims.x,hi),fract(at.x)),fract(at.y));
}
fn iesWeight(slot:i32,axis:vec3f,ray:vec3f,roll:vec2f)->f32 {
  let base=i32(iesData[slot*3]); let width=i32(iesData[slot*3+1]); let height=i32(iesData[slot*3+2]);
  let u=normalize(cross(axis,select(vec3f(0,1,0),vec3f(0,0,1),abs(axis.y)>0.999)));
  let plane=vec2f(dot(ray,u),dot(ray,cross(u,axis)));
  let xy=vec2f(dot(plane,roll),dot(plane,vec2f(-roll.y,roll.x)));
  let x=acos(clamp(dot(axis,ray),-1.0,1.0))/3.14159265359*f32(width-1);
  var y=0.0;
  if(dot(xy,xy)>1e-12){y=(atan2(xy.y,xy.x)/6.28318530718+0.5)*f32(height);}
  let x0=i32(floor(x));let x1=min(x0+1,width-1);
  let row0=base+(i32(floor(y))%height)*width;
  let row1=base+((i32(floor(y))+1)%height)*width;
  return mix(mix(iesData[row0+x0],iesData[row0+x1],fract(x)),mix(iesData[row1+x0],iesData[row1+x1],fract(x)),fract(y));
}`;
const records = new WeakMap<
  GpuDevice,
  { buffer: GpuBuffer; size: number; bank: IesProfileBank }
>();
function photometricBuffer(device: GpuDevice, size: number): GpuBuffer {
  return device.createBuffer({
    label: "fourJS:IES angular profiles",
    size,
    usage: GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST,
  });
}
function record(device: GpuDevice) {
  let entry = records.get(device);
  if (!entry) {
    entry = {
      buffer: photometricBuffer(device, 4),
      size: 4,
      bank: new IesProfileBank(),
    };
    records.set(device, entry);
  }
  return entry;
}
function update(device: GpuDevice, lights: SceneLights): boolean {
  const state = record(device),
    previous = state.bank.version;
  state.bank.update(
    lights.iesMaps ?? [],
    lights.projectorMask,
    lights.projectorLenses,
  );
  if (state.bank.version === previous) return false;
  const data = state.bank.data,
    grew = data.byteLength > state.size;
  if (grew) {
    const next = photometricBuffer(device, data.byteLength);
    state.buffer.destroy();
    state.buffer = next;
    state.size = data.byteLength;
  }
  device.queue.writeBuffer(state.buffer, 0, data);
  return grew;
}
/** Enables full-resolution photometric spotlights before WebGPU renderer initialization. */
export function registerWebgpuIesLights(): void {
  setWgpuIes({
    layout: [
      {
        binding: 5,
        visibility: GPU_SHADER_STAGE.FRAGMENT,
        buffer: { type: "read-only-storage" },
      },
    ],
    entries: (device) => [
      { binding: 5, resource: { buffer: record(device).buffer } },
    ],
    update,
    release: (device) => {
      records.get(device)?.buffer.destroy();
      records.delete(device);
    },
    shader: (source) =>
      sampling +
      "\n" +
      source
        .replace(
          "result.irradiance = lights.punctualColor[index].xyz * attenuation;",
          "result.irradiance = lights.punctualColor[index].xyz * attenuation; if(params.w>=8.0){ result.irradiance *= projectorCookie(index,lights.punctualDirection[index].xyz,-offset,params.w); }",
        )
        .replace(
          "if (params.w > 0.0) {",
          "if(params.w==3.0){ attenuation *= iesWeight(index,lights.punctualDirection[index].xyz,-l,params.yz); } else if (params.w > 0.0) {",
        ),
  });
}
