import {
  STANDARD_SURFACE_TANGENT_WGSL,
  MAPPED_NORMAL_WGSL,
} from "@fourjs/render-webgpu";
/** Shared storage layout and vertex pulling for the hardware visibility pass and its material resolve. */
export const visibilityGeometryShader = `
struct Params {clip:mat4x4f,world:mat4x4f,normal:mat3x3f,color:vec4f,size:vec2f,object:u32,vertexColor:u32,surface:vec4f,emissive:vec4f,specular:vec4f,coat:vec4f,sheen:vec4f,uvRows:array<vec4f,40>,detail:vec4f};
struct Vertex {position:vec4f,normal:vec4f,color:vec4f,uv:vec4f,tangent:vec4f};
@group(0) @binding(0) var<uniform> p:Params;
fn sampleUv(v:vec4f,slot:u32,offset:f32)->vec2f{
  let x=p.uvRows[2u*slot];let y=p.uvRows[2u*slot+1u];let uv=select(v.xy,v.zw,x.w==1.0);
  return uv+vec2f(dot(x.xy,uv)+x.z*offset,dot(y.xy,uv)+y.z*offset);
}
@group(0) @binding(1) var<storage,read> vertices:array<Vertex>;
@group(0) @binding(2) var<storage,read> indices:array<u32>;
`;

/** Stores the winning object's ID and original draw-stream triangle ID per sample. */
export function visibilityIdShader(
  maskedMap: boolean,
  reversed = false,
): string {
  return (
    visibilityGeometryShader +
    `
${maskedMap ? "@group(1) @binding(0) var image:texture_2d<f32>; @group(1) @binding(1) var imageSampler:sampler;" : ""}
struct IdVertex{@builtin(position) position:vec4f,@location(0) @interpolate(flat) triangle:u32,@location(1) uv:vec2f,@location(2) alpha:f32};
@vertex fn vs(@builtin(vertex_index) i:u32)->IdVertex{
  let v=vertices[indices[i]];let clip=p.clip*v.position;
  return IdVertex(vec4f(clip.xy,${reversed ? "clip.z" : "(clip.z+clip.w)*0.5"},clip.w),i/3u,sampleUv(v.uv,0u,1.0),p.color.a*select(1.0,v.color.a,p.vertexColor!=0u));
}
@fragment fn fs(v:IdVertex)->@location(0) vec2u{
  let alpha=v.alpha${maskedMap ? "*textureSample(image,imageSampler,v.uv).a" : ""};
  if(alpha<p.surface.z){discard;}
  return vec2u(p.object,v.triangle);
}`
  );
}

/** Builds the fullscreen shader that reconstructs the winning surface and evaluates its material. */
export function visibilityResolveShader(
  mapped: boolean,
  shade: string,
  maps = 0,
): string {
  const names = [
    "mr",
    "emission",
    "normal",
    "ao",
    "specIntensity",
    "specColor",
    "coat",
    "coatRough",
    "coatNormal",
    "sheen",
    "sheenRough",
    "diffuseRough",
  ];
  const slots = [1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 19];
  const declarations = names
    .map((name, i) =>
      maps & (1 << i)
        ? `@group(${mapped ? 3 : 2}) @binding(${2 * i}) var ${name}Image:texture_2d<f32>; @group(${mapped ? 3 : 2}) @binding(${2 * i + 1}) var ${name}Sampler:sampler;`
        : "",
    )
    .join("\n");
  const sample = (i: number) =>
    `textureSampleGrad(${names[i]}Image,${names[i]}Sampler,sampleUv(uv,${slots[i]}u,1.0),sampleUv(ux,${slots[i]}u,0.0),sampleUv(uy,${slots[i]}u,0.0))`;
  return (
    visibilityGeometryShader +
    `
@group(1) @binding(1) var ids:texture_2d<u32>;
${mapped ? "@group(2) @binding(0) var image:texture_2d<f32>; @group(2) @binding(1) var imageSampler:sampler;" : ""}
${declarations}
${maps & (4 | 256) ? STANDARD_SURFACE_TANGENT_WGSL + MAPPED_NORMAL_WGSL : ""}
struct Surface{position:vec3f,normal:vec3f,geometricNormal:vec3f,uv:vec2f,color:vec4f,barycentric:vec3f,objectId:u32,triangleId:u32,metalRough:vec2f,emission:vec3f,occlusion:f32,diffuseRough:f32,specular:vec4f,coat:vec2f,coatNormal:vec3f,sheen:vec4f};
${shade}
@vertex fn vs(@builtin(vertex_index) i:u32)->@builtin(position) vec4f{
  let xy=vec2f(f32((i<<1u)&2u),f32(i&2u));
  return vec4f(xy*2.0-1.0,0.0,1.0);
}
// Solve homogeneous screen coordinates directly, including triangles clipped at the near plane.
fn weights(pixel:vec2f,a:vec4f,b:vec4f,c:vec4f)->vec3f{
  let xy=(pixel/p.size*2.0-1.0)*vec2f(1.0,-1.0);
  let w=vec3f(a.w,b.w,c.w);
  let v=cross(vec3f(a.x,b.x,c.x)-xy.x*w,vec3f(a.y,b.y,c.y)-xy.y*w);
  return v/dot(v,vec3f(1));
}
@fragment fn fs(@builtin(position) pos:vec4f)->@location(0) vec4f{
  let id=textureLoad(ids,vec2i(pos.xy),0).xy;
  if(id.x!=p.object){discard;}
  let start=id.y*3u;let a=vertices[indices[start]];let b=vertices[indices[start+1u]];let c=vertices[indices[start+2u]];
  let ca=p.clip*a.position;let cb=p.clip*b.position;let cc=p.clip*c.position;
  let w=weights(pos.xy,ca,cb,cc);
  let uv=a.uv*w.x+b.uv*w.y+c.uv*w.z;
  var color=p.color;
  if(p.vertexColor!=0u){color*=a.color*w.x+b.color*w.y+c.color*w.z;}
  var mr=p.surface.xy;
  ${
    mapped || maps
      ? `let dx=weights(pos.xy+vec2f(1,0),ca,cb,cc)-w;let dy=weights(pos.xy+vec2f(0,1),ca,cb,cc)-w;
  let ux=a.uv*dx.x+b.uv*dx.y+c.uv*dx.z;let uy=a.uv*dy.x+b.uv*dy.y+c.uv*dy.z;`
      : ""
  }
  ${mapped ? "color*=textureSampleGrad(image,imageSampler,sampleUv(uv,0u,1.0),sampleUv(ux,0u,0.0),sampleUv(uy,0u,0.0));" : ""}
  ${maps & 1 ? `mr*=${sample(0)}.bg;` : ""}
  let emission=p.emissive.rgb${maps & 2 ? `*${sample(1)}.rgb` : ""};
  let ao=${maps & 8 ? `mix(1.0,${sample(3)}.r,p.detail.z)` : "1.0"};
  let diffuseRough=p.detail.w${maps & 2048 ? `*${sample(11)}.r` : ""};
  let spec=p.specular*vec4f(${maps & 32 ? `${sample(5)}.rgb` : "vec3f(1)"},${maps & 16 ? `${sample(4)}.a` : "1.0"});
  let coat=p.coat.xy*vec2f(${maps & 64 ? `${sample(6)}.r` : "1.0"},${maps & 128 ? `${sample(7)}.g` : "1.0"});
  let sheen=p.sheen*vec4f(${maps & 512 ? `${sample(9)}.rgb` : "vec3f(1)"},${maps & 1024 ? `${sample(10)}.a` : "1.0"});
  if(p.surface.z>=0.0 || p.surface.w!=0.0){color.a=1.0;}
  let local=a.position*w.x+b.position*w.y+c.position*w.z;
  let n=p.normal*(a.normal.xyz*w.x+b.normal.xyz*w.y+c.normal.xyz*w.z);
  let geometricNormal=n/max(length(n),1e-20);var normal=geometricNormal;var coatNormal=geometricNormal;
  ${
    maps & (4 | 256)
      ? `let tx=a.tangent*w.x+b.tangent*w.y+c.tangent*w.z;
    let linear=mat3x3f(p.world[0].xyz,p.world[1].xyz,p.world[2].xyz);
    let tangent=vec4f(linear*tx.xyz,tx.w*sign(determinant(linear)));
    let wx=linear*(a.position.xyz*dx.x+b.position.xyz*dx.y+c.position.xyz*dx.z);
    let wy=linear*(a.position.xyz*dy.x+b.position.xyz*dy.y+c.position.xyz*dy.z);
    ${maps & 4 ? `if(length(n)>0.0){normal=mappedNormal(normal,tangent,wx,wy,sampleUv(ux,3u,0.0),sampleUv(uy,3u,0.0),${sample(2)}.xyz,vec2f(p.detail.x,p.uvRows[3].w),p.detail.y!=0.0);}` : ""}
    ${maps & 256 ? `if(length(n)>0.0){coatNormal=mappedNormal(coatNormal,tangent,wx,wy,sampleUv(ux,9u,0.0),sampleUv(uy,9u,0.0),${sample(8)}.xyz,vec2f(p.coat.z,p.uvRows[5].w),p.coat.w!=0.0);}` : ""}`
      : ""
  }
  return shade(Surface((p.world*local).xyz,normal,geometricNormal,uv.xy,color,w,id.x,id.y,mr,emission,ao,diffuseRough,spec,coat,coatNormal,sheen));
}`
  );
}
