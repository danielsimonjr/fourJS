import { encodeFloat16 } from "@fourjs/core";
import { ShaderGraphBuilder } from "@fourjs/materials";
import { Matrix4, Vector3 } from "@fourjs/math";
import { copyCameraProjection, type Camera } from "@fourjs/scene";
import { RenderTarget } from "./render-target.js";
import type { Renderer } from "./renderer.js";
import { Texture } from "./texture.js";
import type { VoxelConeTracer } from "./voxel-irradiance.js";

/** Sampling controls for one screen-space voxel gather. */
export interface VoxelScreenOptions {
  /** Optional signed view-space normal attachment at scene resolution. */
  viewNormals?: RenderTarget;
  coneCount?: number;
  maxDistance?: number;
  aoDistance?: number;
  /** Changes cone rotation once per frame over a 64-frame cycle. */
  frame?: number;
}

/** Captures sampleable depth and optional view normals in a single floating-point attachment. */
function captureGraph(normals: boolean) {
  const b = new ShaderGraphBuilder("screen");
  b.output.color = b.vec4(normals ? b.sampler("normals").swizzle("xyz") : b.constant([0,0,0]), b.sampler("sourceDepth").swizzle("x"));
  return b.graph();
}

/** Reads scene depth, gathers voxel irradiance on the CPU and returns caller-owned linear RGB irradiance with ambient visibility in alpha. */
export async function gatherVoxelScreen(renderer: Renderer, source: RenderTarget, camera: Camera, tracer: VoxelConeTracer, options: VoxelScreenOptions = {}): Promise<Texture> {
  const {width,height,reversedDepthBuffer} = source;
  const {viewNormals, frame=0, coneCount=3, maxDistance=0, aoDistance=1} = options;
  if (!renderer.renderEffect || !renderer.readPixels || !source.depthTexture)
    throw new Error("Screen voxel gathering requires sampleable scene depth, fullscreen effects and readback.");
  if (viewNormals && (viewNormals.width !== width || viewNormals.height !== height))
    throw new RangeError("View normal dimensions must match scene depth.");
  if (!Number.isSafeInteger(frame) || frame < 0) throw new RangeError("Frame must be a nonnegative integer.");
  const sample = tracer.gatherSampler(coneCount,maxDistance,aoDistance);
  const inverse = copyCameraProjection(camera,new Matrix4(),reversedDepthBuffer ? "reversed-zero-to-one" : "zero-to-one").invert();
  const world = camera.getViewWorldMatrix(new Matrix4());
  const staging = new RenderTarget({width,height,format:"rgba32float",depth:false});
  let data: Float32Array;
  try {
    renderer.renderEffect({kind:"effect",source:source.colorTexture,target:staging,effect:{kind:"graph",graph:captureGraph(!!viewNormals),sourceDepth:true,textures:viewNormals ? {normals:viewNormals.colorTexture} : {}}});
    data = new Float32Array(await renderer.readPixels(staging));
  } finally {staging.dispose();}
  const words = new Uint16Array(width*height*4);
  const center=new Vector3(), normal=new Vector3(), dx=new Vector3(),dy=new Vector3(), light=new Vector3();
  const depth=(x:number,y:number) => data[(x+width*y)*4+3];
  const position=(x:number,y:number,out:Vector3) => out.set(2*(x+0.5)/width-1,2*(y+0.5)/height-1,depth(x,y)).applyMatrix4(inverse);
  // Prefer the neighbor whose local depth slope extrapolates back to the center.
  const derivative=(x:number,y:number,horizontal:boolean,out:Vector3) => {
    const coord=horizontal?x:y, size=horizontal?width:height;
    if(size===1) return out.set(horizontal?1:0,horizontal?0:1,0);
    const z=(d:number)=>depth(horizontal?x+d:x,horizontal?y:y+d);
    const slopeError=(d:number)=> coord+2*d<0 || coord+2*d>=size ? Infinity : Math.abs(2*z(d)-z(2*d)-z(0));
    const d=coord===size-1 || (coord>0 && slopeError(-1)<slopeError(1)) ? -1 : 1;
    return position(horizontal?x+d:x,horizontal?y:y+d,out).sub(center).multiplyScalar(d);
  };
  for(let y=0;y<height;y++) for(let x=0;x<width;x++){
    const i=4*(x+y*width);
    words[i+3]=encodeFloat16(1);
    if(depth(x,y)===(reversedDepthBuffer?0:1)) continue;
    position(x,y,center);
    if(viewNormals) normal.set(data[i],data[i+1],data[i+2]);
    else normal.crossVectors(derivative(x,y,true,dx),derivative(x,y,false,dy));
    normal.transformDirection(world);
    if(!normal.lengthSq()) continue;
    center.applyMatrix4(world);
    const ao=sample(center,normal,frame%64,light,x+0.5,height-y-0.5);
    words[i]=encodeFloat16(light.x);
    words[i+1]=encodeFloat16(light.y);
    words[i+2]=encodeFloat16(light.z);
    words[i+3]=encodeFloat16(Math.max(0,Math.min(1,1-ao)));
  }
  return new Texture({width,height,colorSpace:"linear",format:"rgba16float",data:new Uint8Array(words.buffer)});
}
