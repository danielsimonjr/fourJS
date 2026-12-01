/** Emits the lookup3 hash used by MaterialX noise and wood, wrapping signed lattice coordinates to uint32. */
export function materialXHashSource(gpu: boolean): string {
  return gpu
    ? `
fn woodRotate(x:u32,n:u32)->u32 { return (x << n) | (x >> (32u-n)); }
fn mxFinal(v:vec3u)->u32 {
  var q=v;
  q.z=(q.z^q.y)-woodRotate(q.y,14u);
  q.x=(q.x^q.z)-woodRotate(q.z,11u);
  q.y=(q.y^q.x)-woodRotate(q.x,25u);
  q.z=(q.z^q.y)-woodRotate(q.y,16u);
  q.x=(q.x^q.z)-woodRotate(q.z,4u);
  q.y=(q.y^q.x)-woodRotate(q.x,14u);
  return (q.z^q.y)-woodRotate(q.y,24u);
}
fn woodHash(p:vec3i,planar:bool)->u32 {
  return mxFinal(bitcast<vec3u>(p)+(0xdeadbeefu+select(25u,21u,planar)));
}
`
    : `
uint woodRotate(uint x, uint n) { return (x << n) | (x >> (32u - n)); }
uint mxFinal(uvec3 q) {
  q.z = (q.z ^ q.y) - woodRotate(q.y,14u);
  q.x = (q.x ^ q.z) - woodRotate(q.z,11u);
  q.y = (q.y ^ q.x) - woodRotate(q.x,25u);
  q.z = (q.z ^ q.y) - woodRotate(q.y,16u);
  q.x = (q.x ^ q.z) - woodRotate(q.z,4u);
  q.y = (q.y ^ q.x) - woodRotate(q.x,14u);
  return (q.z ^ q.y) - woodRotate(q.y,24u);
}
uint woodHash(ivec3 p, bool planar) {
  return mxFinal(uvec3(p) + (0xdeadbeefu + (planar ? 21u : 25u)));
}
`;
}
/** Emits scalar gradient evaluation over a planar or volume lattice. */
export function materialXGradientSource(gpu: boolean): string {
  return gpu
    ? `fn woodNoise(p:vec3f,channel:u32,planar:bool)->f32 {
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
`
    : `float woodNoise(vec3 p, uint channel, bool planar) {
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
`;
}
