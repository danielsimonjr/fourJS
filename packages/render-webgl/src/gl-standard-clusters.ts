import {
  packStandardLightClusters,
  type StandardLightClusterOptions,
} from "@fourjs/render";
import type { GlBuffer, WebglContext } from "./gl-program.js";
import { setGlClusters } from "./gl-cluster-registry.js";
const UBO = 0x8a11,
  BINDING = 2;
const buffers = new WeakMap<
  WebglContext,
  { buffer: GlBuffer; bytes: number; staging: Float32Array; empty: boolean }
>();
function storage(gl: WebglContext) {
  let record = buffers.get(gl);
  if (!record) {
    const buffer = gl.createBuffer();
    if (!buffer) throw new Error("Could not allocate clustered light storage.");
    const bytes = Number(gl.getParameter(0x8a30));
    record = {
      buffer,
      bytes,
      staging: new Float32Array(bytes / 4),
      empty: false,
    };
    buffers.set(gl, record);
  }
  return record;
}
const lookup = `
ivec2 clusterList(vec3 p){
  if(clusterData[0].x==0.0)return ivec2(0);
  int base=int(clusterData[1].x);
  if(base==0)return ivec2(0);
  vec4 grid=clusterData[base], point=vec4(p,1.0);
  vec4 clip=mat4(clusterData[base+2],clusterData[base+3],clusterData[base+4],clusterData[base+5])*point;
  vec2 ndc=clip.xy/clip.w;
  vec2 depth=clusterData[base+6].xy;
  float z=log(max(1.0,dot(clusterData[base+1],point)*depth.x))*depth.y;
  ivec3 tile=ivec3(clamp(floor(vec3(ndc*vec2(0.5,-0.5)+0.5,z)*grid.xyz),vec3(0),grid.xyz-1.0));
  int cell=int(grid.w)+tile.x+int(grid.x)*(tile.y+int(grid.y)*tile.z);
  return ivec2(clusterData[cell].xy);
}
vec3 clusteredIrradiance(int address,vec3 p,out vec3 l){
  int at=int(clusterData[address/4][address%4]);
  vec4 pos=clusterData[at],params=clusterData[at+3];
  vec3 delta=pos.xyz-p; float ds=max(dot(delta,delta),1e-8),d=sqrt(ds);
  l=delta/d;
  float f=pos.w>0.0?1.0/max(pow(d,pos.w-1.0),0.01):1.0/ds;
  if(params.x>0.0){float w=clamp(1.0-pow(d/params.x,4.0),0.0,1.0); f*=pos.w>0.0?w*w:w;}
  if(params.w>0.0){float t=clamp((dot(clusterData[at+2].xyz,-l)-params.y)*params.z,0.0,1.0); f*=pos.w>0.0?t*t*(3.0-2.0*t):t;}
  return clusterData[at+1].xyz*f;
}`;
/** Enables clustered overflow lights in the native WebGL Standard pipeline.
 * The grid and lists must fit MAX_UNIFORM_BLOCK_SIZE for the current view. */
export function registerGlStandardLightClusters(
  options: StandardLightClusterOptions = {},
): void {
  setGlClusters({
    shader(gl, source) {
      return source
        .replace(
          "vec3 punctualIrradiance(",
          `layout(std140) uniform FourClusterLights {vec4 clusterData[${Math.floor(storage(gl).bytes / 16)}];};\n` +
            lookup +
            "\nvec3 punctualIrradiance(",
        )
        .replace(
          "for (int i = 0; i < punctualCount;",
          "ivec2 cluster=clusterList(vWorldPosition); for (int i = 0; i < punctualCount+cluster.y;",
        )
        .replace(
          "int samples = punctualParams[i].w < 0.0",
          "int samples = i<punctualCount && punctualParams[i].w < 0.0",
        )
        .replace(
          "vec3 irradiance = samplePunctualIrradiance(i, vWorldPosition, sampleIndex, pl);",
          "vec3 irradiance; if(i<punctualCount) irradiance=samplePunctualIrradiance(i,vWorldPosition,sampleIndex,pl); else irradiance=clusteredIrradiance(cluster.x+i-punctualCount,vWorldPosition,pl);",
        )
        .replace(
          "irradiance *= punctualShadowFactor",
          "if(i<punctualCount) irradiance *= punctualShadowFactor",
        );
    },
    bind(gl, program) {
      gl.uniformBlockBinding!(
        program,
        gl.getUniformBlockIndex!(program, "FourClusterLights"),
        BINDING,
      );
    },
    upload(gl, lights, view) {
      const state = storage(gl);
      const { buffer, bytes, staging } = state;
      const empty = !lights.clustered?.length;
      if (empty && state.empty) return;
      const data = packStandardLightClusters(
        lights.clustered ?? [],
        [view],
        options,
      );
      if (data.byteLength > bytes)
        throw new RangeError(
          "Clustered light lists exceed the WebGL uniform block size.",
        );
      gl.bindBuffer(UBO, buffer);
      staging.set(data);
      gl.bufferData(UBO, staging, 0x88e8);
      state.empty = empty;
      gl.bindBufferBase!(UBO, BINDING, buffer);
      gl.bindBuffer(UBO, null);
    },
    release(gl, lost) {
      const state = buffers.get(gl);
      if (state && !lost) gl.deleteBuffer(state.buffer);
      buffers.delete(gl);
    },
  });
}
