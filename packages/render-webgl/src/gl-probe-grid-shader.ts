/** Interpolates the packed cell-centered probe records at a world-space surface. */
export const probeGridGlsl = `vec3 gridIrradiance(vec3 position, vec3 n) {
  float basis[9] = float[9](0.282095,0.325735*n.y,0.325735*n.z,0.325735*n.x,
    0.273137*n.x*n.y,0.273137*n.y*n.z,0.078848*(3.0*n.z*n.z-1.0),
    0.273137*n.x*n.z,0.136569*(n.x*n.x-n.y*n.y));
  for(int i=0;i<int(gridRead(0).x);i++){
    int h=1+6*i;
    mat4 inverseWorld=mat4(gridRead(h),gridRead(h+1),gridRead(h+2),gridRead(h+3));
    vec4 dims=gridRead(h+4); vec4 layoutData=gridRead(h+5); vec3 res=layoutData.xyz;
    vec3 direction=(inverseWorld*vec4(n,0.0)).xyz;
    vec3 bias=direction/max(length(direction),1e-20)*0.5;
    vec3 p=((inverseWorld*vec4(position,1.0)).xyz/dims.xyz+0.5)*res+bias;
    if(any(lessThan(p,vec3(-0.01))) || any(greaterThan(p,res+0.01))){continue;}
    vec3 cell=clamp(p-0.5,vec3(0),res-1.0);
    vec3 f=fract(cell); vec3 sum=vec3(0);
    for(int corner=0;corner<8;corner++){
      ivec3 d=ivec3(corner&1,(corner>>1)&1,(corner>>2)&1);
      ivec3 xyz=min(ivec3(cell)+d,ivec3(res)-1);
      vec3 w=mix(vec3(1)-f,f,vec3(d));
      int offset=int(layoutData.w)+9*(xyz.x+int(res.x)*(xyz.y+int(res.y)*xyz.z));
      for(int c=0;c<9;c++){sum+=gridRead(offset+c).xyz*(basis[c]*w.x*w.y*w.z);}
    }
    return max(sum*dims.w,vec3(0));
  }
  return vec3(0);
}`;
