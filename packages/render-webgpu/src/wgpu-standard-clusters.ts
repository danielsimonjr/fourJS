import {
  packStandardLightClusters,
  type StandardLightClusterOptions,
} from "@fourjs/render";
import {
  GPU_BUFFER_USAGE,
  GPU_SHADER_STAGE,
  type GpuBuffer,
  type GpuDevice,
} from "./webgpu-device.js";
import { setWgpuClusters } from "./wgpu-ies-registry.js";
const records = new WeakMap<
  GpuDevice,
  { buffer: GpuBuffer; bytes: number; empty: boolean }
>();
function storage(device: GpuDevice, bytes = 16) {
  let record = records.get(device);
  if (!record || record.bytes < bytes) {
    if (
      bytes >
      Math.min(
        device.limits?.maxBufferSize ?? Infinity,
        device.limits?.maxStorageBufferBindingSize ?? Infinity,
      )
    )
      throw new RangeError(
        "Clustered light lists exceed the WebGPU storage buffer limit.",
      );
    const buffer = device.createBuffer({
      label: "fourJS:Standard light clusters",
      usage: GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST,
      size: bytes,
    });
    record?.buffer.destroy();
    record = { buffer, bytes, empty: true };
    records.set(device, record);
  }
  return record;
}
const sampling = `
@group(1) @binding(7) var<storage,read> clusterData:array<vec4f>;
fn clusterList(p:vec3f)->vec2i{
  if(clusterData[0].x==0.0){return vec2i(0);}
  let base=i32(clusterData[1+i32(lights.hemisphereSky.w)].x);
  if(base==0){return vec2i(0);}
  let grid=clusterData[base];let point=vec4f(p,1.0);
  let clip=mat4x4f(clusterData[base+2],clusterData[base+3],clusterData[base+4],clusterData[base+5])*point;
  let ndc=clip.xy/clip.w;let depth=clusterData[base+6].xy;
  let z=log(max(1.0,dot(clusterData[base+1],point)*depth.x))*depth.y;
  let tile=vec3i(clamp(floor(vec3f(ndc*vec2f(0.5,-0.5)+0.5,z)*grid.xyz),vec3f(0),grid.xyz-1.0));
  return vec2i(clusterData[i32(grid.w)+tile.x+i32(grid.x)*(tile.y+i32(grid.y)*tile.z)].xy);
}
fn clusteredSample(address:i32,p:vec3f)->PunctualLight{
  let at=i32(clusterData[address/4][address%4]);
  let pos=clusterData[at];let params=clusterData[at+3];let delta=pos.xyz-p;
  let ds=max(dot(delta,delta),1e-8);let d=sqrt(ds); let l=delta/d;
  var f=1.0/ds;if(pos.w>0.0){f=1.0/max(pow(d,pos.w-1.0),0.01);}
  if(params.x>0.0){let w=clamp(1.0-pow(d/params.x,4.0),0.0,1.0);f*=select(w,w*w,pos.w>0.0);}
  if(params.w>0.0){let t=clamp((dot(clusterData[at+2].xyz,-l)-params.y)*params.z,0.0,1.0); f*=select(t,t*t*(3.0-2.0*t),pos.w>0.0);}
  return PunctualLight(clusterData[at+1].xyz*f,l);
}`;
/** Enables per-view clustered overflow lights on native WebGPU Standard materials. */
export function registerWebgpuStandardLightClusters(
  options: StandardLightClusterOptions = {},
): void {
  setWgpuClusters({
    layout: [
      {
        binding: 7,
        visibility: GPU_SHADER_STAGE.FRAGMENT,
        buffer: { type: "read-only-storage" },
      },
    ],
    entries: (device) => [
      { binding: 7, resource: { buffer: storage(device).buffer } },
    ],
    update(device, lights, views) {
      const old = records.get(device),
        empty = !lights.clustered?.length;
      if (empty && old?.empty) return false;
      const data = packStandardLightClusters(
        lights.clustered ?? [],
        views,
        options,
      );
      const next = storage(device, data.byteLength);
      device.queue.writeBuffer(next.buffer, 0, data);
      next.empty = empty;
      return old !== next;
    },
    release(device) {
      records.get(device)?.buffer.destroy();
      records.delete(device);
    },
    shader(source) {
      return source
        .replace(
          "fn samplePunctualLight(",
          sampling + "\nfn samplePunctualLight(",
        )
        .replace(
          "for (var index = 0; index < punctualCount;",
          "let cluster=clusterList(input.worldPosition); for (var index = 0; index < punctualCount+cluster.y;",
        )
        .replace(
          "let samples = select(1, 16, lights.punctualParams[index].w < 0.0);",
          "var samples=1; if(index<punctualCount && lights.punctualParams[index].w<0.0){samples=16;}",
        )
        .replace(
          "let punctual = samplePunctualLight(index, input.worldPosition, sampleIndex);",
          "var punctual:PunctualLight; if(index<punctualCount){punctual=samplePunctualLight(index,input.worldPosition,sampleIndex);}else{punctual=clusteredSample(cluster.x+index-punctualCount,input.worldPosition);}",
        )
        .replaceAll(
          "punctualShadowFactor(index,input.worldPosition,",
          "clusterShadow(index,punctualCount,input.worldPosition,",
        )
        .replace(
          "fn punctualShadowFactor(",
          "fn clusterShadow(i:i32,count:i32,p:vec3f,n:vec3f)->f32{if(i>=count){return 1.0;}return punctualShadowFactor(i,p,n); }\nfn punctualShadowFactor(",
        );
    },
  });
}
