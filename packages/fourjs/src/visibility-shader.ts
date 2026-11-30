/** Shared storage layout and vertex pulling for the hardware visibility pass and its material resolve. */
export const visibilityGeometryShader = `
struct Params {clip:mat4x4f,world:mat4x4f,normal:mat3x3f,color:vec4f,size:vec2f,object:u32,vertexColor:u32};
struct Vertex {position:vec4f,normal:vec4f,color:vec4f,uv:vec4f};
@group(0) @binding(0) var<uniform> p:Params;
@group(0) @binding(1) var<storage,read> vertices:array<Vertex>;
@group(0) @binding(2) var<storage,read> indices:array<u32>;
`;

/** Stores the winning object's ID and original draw-stream triangle ID per sample. */
export const visibilityIdShader =
  visibilityGeometryShader +
  `
struct IdVertex{@builtin(position) position:vec4f,@location(0) @interpolate(flat) triangle:u32};
@vertex fn vs(@builtin(vertex_index) i:u32)->IdVertex{
  let clip=p.clip*vertices[indices[i]].position;
  return IdVertex(vec4f(clip.xy,(clip.z+clip.w)*0.5,clip.w),i/3u);
}
@fragment fn fs(v:IdVertex)->@location(0) vec2u{return vec2u(p.object,v.triangle);}
`;

/** Builds the fullscreen shader that reconstructs the winning surface and evaluates its material. */
export function visibilityResolveShader(
  mapped: boolean,
  shade: string,
): string {
  return (
    visibilityGeometryShader +
    `
@group(1) @binding(1) var ids:texture_2d<u32>;
${mapped ? "@group(2) @binding(0) var image:texture_2d<f32>; @group(2) @binding(1) var imageSampler:sampler;" : ""}
struct Surface{position:vec3f,normal:vec3f,uv:vec2f,color:vec4f,barycentric:vec3f,objectId:u32,triangleId:u32};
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
  let uv=a.uv.xy*w.x+b.uv.xy*w.y+c.uv.xy*w.z;
  var color=p.color;
  if(p.vertexColor!=0u){color*=a.color*w.x+b.color*w.y+c.color*w.z;}
  ${
    mapped
      ? `let dx=weights(pos.xy+vec2f(1,0),ca,cb,cc)-w;let dy=weights(pos.xy+vec2f(0,1),ca,cb,cc)-w;
    color*=textureSampleGrad(image,imageSampler,uv,a.uv.xy*dx.x+b.uv.xy*dx.y+c.uv.xy*dx.z,a.uv.xy*dy.x+b.uv.xy*dy.y+c.uv.xy*dy.z);`
      : ""
  }
  let local=a.position*w.x+b.position*w.y+c.position*w.z;
  let n=p.normal*(a.normal.xyz*w.x+b.normal.xyz*w.y+c.normal.xyz*w.z);
  let normal=n/max(length(n),1e-20);
  return shade(Surface((p.world*local).xyz,normal,uv,color,w,id.x,id.y));
}`
  );
}
