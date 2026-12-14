/** Bounded scalar raymarch with four subvoxel refinements per candidate. */
export const scalarVolumeGlsl = `#version 300 es
precision highp float;
uniform highp sampler3D scalarData;
uniform sampler2D colorMap;
uniform vec4 p[14];
in vec2 uv;
out vec4 result;
float sampleScalar(vec3 pos){return textureLod(scalarData,pos,0.0).r;}
vec4 lookup(float value){float n=p[5].w;return textureLod(colorMap,vec2(((value-p[5].x)/(p[5].y-p[5].x)*(n-1.0)+.5)/n,.5),0.0);}

vec4 march(vec2 uv, out float depth) {
 depth=1.0;
 mat4 inv=mat4(p[0],p[1],p[2],p[3]);
 vec4 a=inv*vec4(2.0*uv-1.0,-1.0,1.0), b=inv*vec4(2.0*uv-1.0,0.0,1.0);
 vec4 farPoint=inv*vec4(2.0*uv-1.0,1.0,1.0);
 vec3 origin=a.xyz/a.w, dir=normalize(b.xyz/b.w-origin), size=p[4].xyz;
 float entry=0.0, exitAt=1e30;
 // Intersect the voxel-center bounds in object space.
 for(int axis=0;axis<3;axis++){
   float lo=-0.5,hi=size[axis]-0.5;
   if(abs(dir[axis])<1e-8){
     if(origin[axis]<lo || origin[axis]>hi){return vec4(0.0);}
   }else{
     float t0=(lo-origin[axis])/dir[axis],t1=(hi-origin[axis])/dir[axis];
     entry=max(entry,min(t0,t1));exitAt=min(exitAt,max(t0,t1));
   }
 }
 if(exitAt<0.0 || exitAt<=entry || (farPoint.w>0.0 && exitAt*farPoint.w>dot(farPoint.xyz-origin*farPoint.w,dir))){return vec4(0.0);}
 vec4 exitPoint=vec4(origin+exitAt*dir,1.0);
 depth=.5*(dot(p[6],exitPoint)/dot(p[7],exitPoint)+1.0);
 if(p[4].w==2.0){
  // Emission-absorption march over the camera-to-exit ray, matching r187's VolumetricLightingModel:
  // each sample's tinted density attenuates the accumulated radiance and adds emission per unit length.
  int samples=int(p[8].y);
  vec3 voxelStep=(exitPoint.xyz-p[10].xyz)/float(samples);
  float worldStep=length(mat3(p[11].xyz,p[12].xyz,p[13].xyz)*voxelStep);
  vec3 texel=voxelStep/size;
  vec3 walk=(origin+dir*exitAt)/size;
  vec3 outgoing=vec3(0.0);
  for(int j=0;j<887;j++){
   if(j>=samples){break;}
   vec3 pos=walk*size;
   // A half-texel slack keeps boundary samples that clamped sampling still covers inside the medium.
   float inside=(pos.x>=-0.501&&pos.x<=size.x-0.499&&pos.y>=-0.501&&pos.y<=size.y-0.499&&pos.z>=-0.501&&pos.z<=size.z-0.499)?1.0:0.0;
   vec3 density=p[9].xyz*(sampleScalar(walk)*inside);
   outgoing=outgoing*exp(-density*worldStep)+density*worldStep;
   walk-=texel;
  }
  return vec4(outgoing,1.0);
 }
 int count=int(floor(exitAt-entry+0.5));
 if(count<1){return vec4(0.0);}
 vec3 step=dir*((exitAt-entry)/float(count))/size;
 vec3 start=(origin+entry*dir)/size,loc=start;
 float best=-1e30;
 int peak=0;
 // Examine one voxel-length step at a time, bounded as in r187.
 for(int i=0;i<887;i++){
   if(i>=count){break;}
   float value=sampleScalar(loc);
   if(p[4].w==0.0){
     if(value>best){best=value;peak=i;}
   }else if(value>p[5].z-0.02*(p[5].y-p[5].x)){
     vec3 refined=loc-.5*step;
     for(int j=0;j<4;j++){
       float hit=sampleScalar(refined);
       if(hit>p[5].z){
         vec3 delta=1.5/size,normal=vec3(0.0);
         for(int k=0;k<3;k++){
           vec3 off=vec3(0.0);off[k]=delta[k];
           float left=sampleScalar(refined-off),right=sampleScalar(refined+off);
           normal[k]=left-right;hit=max(hit,max(left,right));
         }
         vec4 color=lookup(hit);
         float diffuse=abs(dot(normal,-dir))/max(length(normal),1e-12);
         return vec4(color.rgb*diffuse,color.a);
       }
       refined+=step*.25;
     }
   }
   loc+=step;
 }
 if(p[4].w!=0.0){return vec4(0.0);}
 loc=start+step*(float(peak)-.5);
 for(int j=0;j<4;j++){best=max(best,sampleScalar(loc));loc+=step*.25;}
 return lookup(best);
}
void main(){float depth;result=march(uv,depth);
 if(result.a<.05){if(p[8].x!=0.0)discard;result=vec4(0.0);}
 gl_FragDepth=p[8].x<0.0 ? 1.0-depth : depth;}
`;
