/** Bounded scalar raymarch with four subvoxel refinements per candidate, plus an emission–absorption march. */
export const scalarVolumeWgsl = `@group(0) @binding(0) var<uniform> p:array<vec4f,14>;
@group(0) @binding(1) var scalarData:texture_3d<f32>;
@group(0) @binding(2) var scalarSampler:sampler;
@group(0) @binding(3) var colorMap:texture_2d<f32>;
@group(0) @binding(4) var colorSampler:sampler;
fn sampleScalar(pos:vec3f)->f32{return textureSampleLevel(scalarData,scalarSampler,pos,0.0).r;}
fn lookup(value:f32)->vec4f{let n=p[5].w;return textureSampleLevel(colorMap,colorSampler,vec2f(((value-p[5].x)/(p[5].y-p[5].x)*(n-1.0)+0.5)/n,0.5),0.0);}

fn march(uv:vec2f,depth:ptr<function,f32>)->vec4f {
 var inv=mat4x4f(p[0],p[1],p[2],p[3]);
 var a=inv*vec4f(2.0*uv-1.0,-1.0,1.0); var b=inv*vec4f(2.0*uv-1.0,0.0,1.0);
 var origin=a.xyz/a.w; var dir=normalize(b.xyz/b.w-origin); var size=p[4].xyz;
 let far=inv*vec4f(2.0*uv-1.0,1.0,1.0);
 var entry=0.0; var exitAt=1e30;
 // Intersect the voxel-center bounds in object space.
 for(var axis=0;axis<3;axis++){
   var lo=-0.5; var hi=size[axis]-0.5;
   if(abs(dir[axis])<1e-8){
     if(origin[axis]<lo || origin[axis]>hi){return vec4f(0.0);}
   }else{
     var t0=(lo-origin[axis])/dir[axis]; var t1=(hi-origin[axis])/dir[axis];
     entry=max(entry,min(t0,t1));exitAt=min(exitAt,max(t0,t1));
   }
 }
 if(exitAt<0.0 || exitAt<=entry || (far.w>0.0 && exitAt*far.w>dot(far.xyz-origin*far.w,dir))){return vec4f(0.0);}
 let exitPoint=vec4f(origin+exitAt*dir,1.0);
 *depth=0.5*(dot(p[6],exitPoint)/dot(p[7],exitPoint)+1.0);
 if(p[4].w==2.0){
  // Emission-absorption march over the camera-to-exit ray, matching r187's VolumetricLightingModel:
  // each sample's tinted density attenuates the accumulated radiance and adds emission per unit length.
  let count=i32(p[8].y);
  let voxelStep=(exitPoint.xyz-p[10].xyz)/f32(count);
  let worldStep=length(mat3x3f(p[11].xyz,p[12].xyz,p[13].xyz)*voxelStep);
  let texel=voxelStep/size;
  var walk=(origin+dir*exitAt)/size;
  var outgoing=vec3f(0.0);
  for(var j=0;j<887;j++){
   if(j>=count){break;}
   let pos=walk*size;
   // A half-texel slack keeps boundary samples that clamped sampling still covers inside the medium.
   let inside=f32(pos.x>=-0.501 && pos.x<=size.x-0.499 && pos.y>=-0.501 && pos.y<=size.y-0.499 && pos.z>=-0.501 && pos.z<=size.z-0.499);
   let density=p[9].xyz*(sampleScalar(walk)*inside);
   outgoing=outgoing*exp(-density*worldStep)+density*worldStep;
   walk-=texel;
  }
  return vec4f(outgoing,1.0);
 }
 var count=i32(floor(exitAt-entry+0.5));
 if(count<1){return vec4f(0.0);}
 var step=dir*((exitAt-entry)/f32(count))/size;
 var start=(origin+entry*dir)/size; var loc=start;
 var best=-1e30;
 var peak=0;
 // Examine one voxel-length step at a time, bounded as in r187.
 for(var i=0;i<887;i++){
   if(i>=count){break;}
   var value=sampleScalar(loc);
   if(p[4].w==0.0){
     if(value>best){best=value;peak=i;}
   }else if(value>p[5].z-0.02*(p[5].y-p[5].x)){
     var refined=loc-0.5*step;
     for(var j=0;j<4;j++){
       var hit=sampleScalar(refined);
       if(hit>p[5].z){
         var delta=1.5/size; var normal=vec3f(0.0);
         for(var k=0;k<3;k++){
           var off=vec3f(0.0);off[k]=delta[k];
           var left=sampleScalar(refined-off); var right=sampleScalar(refined+off);
           normal[k]=left-right;hit=max(hit,max(left,right));
         }
         var color=lookup(hit);
         var diffuse=abs(dot(normal,-dir))/max(length(normal),1e-12);
         return vec4f(color.rgb*diffuse,color.a);
       }
       refined+=step*0.25;
     }
   }
   loc+=step;
 }
 if(p[4].w!=0.0){return vec4f(0.0);}
 loc=start+step*(f32(peak)-0.5);
 for(var j=0;j<4;j++){best=max(best,sampleScalar(loc));loc+=step*0.25;}
 return lookup(best);
}
@fragment fn fs(@location(0) uv:vec2f)->@location(0) vec4f{var depth=1.0;let result=march(uv,&depth);return select(result,vec4f(0.0),result.a<0.05);}
struct VolumeFragment {@location(0) color:vec4f, @builtin(frag_depth) depth:f32}
@fragment fn compositeFs(@location(0) uv:vec2f)->VolumeFragment {
 var depth=1.0; let color=march(uv,&depth);
 if(color.a<0.05){discard;}
 return VolumeFragment(color,select(depth,1.0-depth,p[8].x<0.0));
}
`;
