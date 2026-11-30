/** Fragment-stage interpolation of cell-centered, world-oriented radiance coefficients. */
export const probeGridWgsl = `@group(1) @binding(6) var<storage,read> gridData:array<vec4f>;
fn gridIrradiance(position:vec3f, n:vec3f)->vec3f {
  let basis = array<f32,9>(0.282095,0.325735*n.y,0.325735*n.z,0.325735*n.x,
    0.273137*n.x*n.y,0.273137*n.y*n.z,0.078848*(3.0*n.z*n.z-1.0),
    0.273137*n.x*n.z,0.136569*(n.x*n.x-n.y*n.y));
  for(var i=0;i<i32(gridData[0].x);i++){
    let h=1+6*i;
    let inverse=mat4x4f(gridData[h],gridData[h+1],gridData[h+2],gridData[h+3]);
    let dims=gridData[h+4]; let layoutData=gridData[h+5]; let res=layoutData.xyz;
    let direction=(inverse*vec4f(n,0.0)).xyz;
    let bias=direction/max(length(direction),1e-20)*0.5;
    let p=((inverse*vec4f(position,1.0)).xyz/dims.xyz+0.5)*res+bias;
    if(any(p<vec3f(-0.01)) || any(p>res+0.01)){continue;}
    let cell=clamp(p-0.5,vec3f(0),res-1.0);
    let f=fract(cell); var sum=vec3f(0);
    for(var corner=0;corner<8;corner++){
      let d=vec3i(corner&1,(corner>>1)&1,(corner>>2)&1);
      let xyz=min(vec3i(cell)+d,vec3i(res)-1);
      let w=select(vec3f(1)-f,f,d!=vec3i(0));
      let offset=i32(layoutData.w)+9*(xyz.x+i32(res.x)*(xyz.y+i32(res.y)*xyz.z));
      for(var c=0;c<9;c++){sum+=gridData[offset+c].xyz*(basis[c]*w.x*w.y*w.z);}
    }
    return max(sum*dims.w,vec3f(0));
  }
  return vec3f(0);
}`;
