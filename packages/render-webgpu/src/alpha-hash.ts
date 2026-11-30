/** Object-space hashed alpha threshold used by standard surfaces and sprites. */
export const ALPHA_HASH_WGSL = `fn hash2D(p:vec2f)->f32{return fract(1e4*sin(17.0*p.x+0.1*p.y)*(0.1+abs(sin(13.0*p.y+p.x))));}
fn hash3D(p:vec3f)->f32{return hash2D(vec2f(hash2D(p.xy),p.z));}
fn hashThreshold(p:vec3f)->f32{
  let footprint=max(length(dpdx(p)),length(dpdy(p)));
  let level=log2(20.0/max(footprint,1e-20));
  let t=fract(level); let a=min(t,1.0-t);
  let x=mix(hash3D(floor(p*exp2(floor(level)))),hash3D(floor(p*exp2(ceil(level)))),t);
  var threshold=x;
  if(a>0.0){
    let d=2.0*a*(1.0-a);
    if(x<a){threshold=x*x/d;}else if(x<1.0-a){threshold=(x-0.5*a)/(1.0-a);}else{threshold=1.0-(1.0-x)*(1.0-x)/d;}
  }
  return clamp(threshold,1e-6,1.0);
}`;
