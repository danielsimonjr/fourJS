// Each lattice sample uses the same uint32 lookup3 finalizer and gradient selection
// as the CPU MaterialX noise. Signed lattice coordinates wrap to uint32.
const GLSL = `
uint woodRotate(uint x, uint n) { return (x << n) | (x >> (32u - n)); }
uint woodHash(ivec3 p, bool planar) {
  uint seed = 0xdeadbeefu + (planar ? 21u : 25u);
  uvec3 q = uvec3(p) + seed;
  q.z = (q.z ^ q.y) - woodRotate(q.y,14u);
  q.x = (q.x ^ q.z) - woodRotate(q.z,11u);
  q.y = (q.y ^ q.x) - woodRotate(q.x,25u);
  q.z = (q.z ^ q.y) - woodRotate(q.y,16u);
  q.x = (q.x ^ q.z) - woodRotate(q.z,4u);
  q.y = (q.y ^ q.x) - woodRotate(q.x,14u);
  return (q.z ^ q.y) - woodRotate(q.y,24u);
}
float woodNoise(vec3 p, uint channel, bool planar) {
  ivec3 cell = ivec3(floor(p));
  vec3 t = fract(p);
  vec3 fade = t*t*t*(t*(t*6.0-15.0)+10.0);
  float sum = 0.0;
  for(int z=0; z<(planar?1:2); z++) for(int y=0;y<2;y++) for(int x=0;x<2;x++) {
    ivec3 offset=ivec3(x,y,z);
    uint h=(woodHash(cell+offset,planar)>>(channel*8u)) & (planar?7u:15u);
    vec3 d=t-vec3(offset);
    float a=h<(planar?4u:8u)?d.x:d.y;
    float b=planar?2.0*(h<4u?d.y:d.x):(h<4u?d.y:((h==12u||h==14u)?d.x:d.z));
    float g=((h&1u)!=0u?-a:a)+((h&2u)!=0u?-b:b);
    vec3 w=mix(1.0-fade,fade,vec3(offset));
    sum+=g*w.x*w.y*(planar?1.0:w.z);
  }
  return sum*(planar?0.6616:0.982);
}
vec2 woodWarp(vec3 p,float strength,float xy,float stretch) {
  float r=length(p.xy);
  if(r==0.0) return vec2(0);
  vec3 q=p*vec3(xy,xy,stretch)*2.4;
  return p.xy + vec2(woodNoise(q,0u,false),woodNoise(q,1u,false))*0.5*strength*p.xy/r;
}
float woodCells(vec2 p) {
  vec3 cell=vec3(floor(p),0);
  float weighted=0.0, total=0.0;
  for(int k=-1;k<=1;k++) for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++) {
    vec3 offset=vec3(i,j,k);
    vec3 q=fract((cell+offset)*vec3(0.1031,0.103,0.0973));
    q+=dot(q,q.yzx+33.33);
    vec3 jitter=fract((q.xxy+q.yzz)*q.zyx);
    vec3 d=offset-vec3(fract(p),0)+jitter;
    float squared=dot(d,d), weight=exp(-4.0*squared);
    weighted+=sqrt(squared)*weight;
    total+=weight;
  }
  return smoothstep(0.0,1.0,weighted/total);
}
`;

const WGSL = `
fn woodRotate(x:u32,n:u32)->u32 { return (x << n) | (x >> (32u-n)); }
fn woodHash(p:vec3i,planar:bool)->u32 {
  let seed=0xdeadbeefu+select(25u,21u,planar);
  var q=bitcast<vec3u>(p)+seed;
  q.z=(q.z^q.y)-woodRotate(q.y,14u);
  q.x=(q.x^q.z)-woodRotate(q.z,11u);
  q.y=(q.y^q.x)-woodRotate(q.x,25u);
  q.z=(q.z^q.y)-woodRotate(q.y,16u);
  q.x=(q.x^q.z)-woodRotate(q.z,4u);
  q.y=(q.y^q.x)-woodRotate(q.x,14u);
  return (q.z^q.y)-woodRotate(q.y,24u);
}
fn woodNoise(p:vec3f,channel:u32,planar:bool)->f32 {
  let cell=vec3i(floor(p)); let t=fract(p);
  let fade=t*t*t*(t*(t*6.0-15.0)+10.0);
  var sum=0.0;
  for(var z=0;z<select(2,1,planar);z++) {for(var y=0;y<2;y++){for(var x=0;x<2;x++){
    let offset=vec3i(x,y,z);
    let h=(woodHash(cell+offset,planar)>>(channel*8u)) & select(15u,7u,planar);
    let d=t-vec3f(offset);
    let a=select(d.y,d.x,h<select(8u,4u,planar));
    let b=select(select(select(d.z,d.x,h==12u||h==14u),d.y,h<4u),2.0*select(d.x,d.y,h<4u),planar);
    let g=select(a,-a,(h&1u)!=0u)+select(b,-b,(h&2u)!=0u);
    let w=mix(1.0-fade,fade,vec3f(offset));
    sum+=g*w.x*w.y*select(w.z,1.0,planar);
  }}}
  return sum*select(0.982,0.6616,planar);
}
fn woodWarp(p:vec3f,strength:f32,xy:f32,stretch:f32)->vec2f {
  let r=length(p.xy);
  if(r==0.0){return vec2f(0);}
  let q=p*vec3f(xy,xy,stretch)*2.4;
  return p.xy+vec2f(woodNoise(q,0u,false),woodNoise(q,1u,false))*0.5*strength*p.xy/r;
}
fn woodCells(p:vec2f)->f32 {
  let cell=vec3f(floor(p),0);
  var weighted=0.0;var total=0.0;
  for(var k=-1;k<=1;k++){for(var j=-1;j<=1;j++){for(var i=-1;i<=1;i++){
    let offset=vec3f(f32(i),f32(j),f32(k));
    var q=fract((cell+offset)*vec3f(0.1031,0.103,0.0973));
    q+=dot(q,q.yzx+33.33);
    let jitter=fract((q.xxy+q.yzz)*q.zyx);
    let d=offset-vec3f(fract(p),0)+jitter;
    let squared=dot(d,d);let weight=exp(-4.0*squared);
    weighted+=sqrt(squared)*weight;total+=weight;
  }}}
  return smoothstep(0.0,1.0,weighted/total);
}
`;

/** Builds the identical grain and pore equations with native backend types and texture reads. */
export function woodFieldShader(gpu: boolean): string {
  const vec2 = gpu ? "vec2f" : "vec2",
    vec3 = gpu ? "vec3f" : "vec3",
    vec4 = gpu ? "vec4f" : "vec4";
  const scalar = gpu ? "let" : "float",
    v2 = gpu ? "let" : "vec2",
    v3 = gpu ? "let" : "vec3",
    v4 = gpu ? "let" : "vec4";
  const header = gpu
    ? `fn woodP(i:i32)->f32 {
    let a=vec3u(round(textureLoad(mapTexture,vec2i(i,0),0).rgb*255.0));
    let b=u32(round(textureLoad(mapTexture,vec2i(i,1),0).r*255.0));
    return bitcast<f32>(a.x|(a.y<<8u)|(a.z<<16u)|(b<<24u));
  }
  fn woodAlbedo(local:vec3f,dist:f32)->vec3f {`
    : `uniform vec3 woodEye;
  float woodP(int i) {
    uvec3 a=uvec3(round(texelFetch(map,ivec2(i,0),0).rgb*255.0));
    uint b=uint(round(texelFetch(map,ivec2(i,1),0).r*255.0));
    return uintBitsToFloat(a.x|(a.y<<8u)|(a.z<<16u)|(b<<24u));
  }
  vec3 woodAlbedo(vec3 local,float dist) {`;
  return (
    (gpu ? WGSL : GLSL) +
    header +
    `
    ${v4} h=${vec4}(local,1.0);
    ${v3} p=${vec3}(dot(h,${vec4}(woodP(0),woodP(1),woodP(2),woodP(3))),
      dot(h,${vec4}(woodP(4),woodP(5),woodP(6),woodP(7))),
      dot(h,${vec4}(woodP(8),woodP(9),woodP(10),woodP(11))));
    ${v2} large=woodWarp(p,clamp(length(p.xy),0.0,1.0)*woodP(12),woodP(13),woodP(14));
    ${v2} mainWarp=woodWarp(${vec3}(large,0),woodP(15),woodP(16),0.17);
    ${v2} fine=woodWarp(${vec3}(mainWarp,0),woodP(17),woodP(18),0.17);
    ${scalar} r=length(fine);
    ${scalar} phase=((woodNoise(${vec3}(${vec2}(r*woodP(22)),0),0u,true)*0.5+0.5)*woodP(21)+r)/woodP(19);
    ${scalar} sharp=clamp(fract(phase)*woodP(23)/woodP(20),0.0,1.0);
    ${scalar} t=0.5+(sharp-0.5)/(2.0*max(dist/10.0,1.0));
    ${scalar} rings=0.5+0.5*smoothstep(0.0,1.0,t);
    ${scalar} angle=(${gpu ? "atan2" : "atan"}(fine.y,fine.x)+3.14159265)*3.0;
    ${scalar} detail=0.5+0.5*woodNoise(${vec3}(sin(angle)*0.1,r*1.19,cos(angle)*p.z*0.05)*woodP(24),0u,false);
    ${scalar} scale=woodP(26);
    ${v2} warped=woodWarp(${vec3}(mainWarp*scale/50.0,0),scale/1000.0,0.1,1.77);
    ${scalar} cells=clamp((woodCells(warped*75.0)-woodP(27)/max(dist*10.0,1.0))/0.21,0.0,1.0);
    ${v3} base=mix(${vec3}(woodP(28),woodP(29),woodP(30)),${vec3}(woodP(31),woodP(32),woodP(33)),rings);
    ${v3} porous=base+0.407*base*(1.0-base)*(2.0*cells-1.0);
    return porous+woodP(25)*porous*(1.0-porous)*(2.0*detail-1.0);
  }`
  );
}
