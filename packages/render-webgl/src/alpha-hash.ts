/** Wyman and McGuire hashed alpha testing blends adjacent grid frequencies and corrects the distribution of their weighted sum. */
export const ALPHA_HASH_GLSL = `float hash2D(vec2 p){
  return fract(1e4*sin(17.0*p.x+0.1*p.y)*(0.1+abs(sin(13.0*p.y+p.x))));
}
float hash3D(vec3 p){return hash2D(vec2(hash2D(p.xy),p.z));}
float hashThreshold(vec3 p){
  float footprint=max(length(dFdx(p)),length(dFdy(p)));
  float level=log2(20.0/max(footprint,1e-20));
  float t=fract(level), a=min(t,1.0-t);
  float x=mix(hash3D(floor(p*exp2(floor(level)))),hash3D(floor(p*exp2(ceil(level)))),t);
  float tail=min(x,1.0-x);
  float threshold=(x-0.5*a)/(1.0-a);
  if(tail<a){
    float probability=tail*tail/(2.0*a*(1.0-a));
    threshold=x<0.5?probability:1.0-probability;
  }
  return clamp(threshold,1e-6,1.0);
}`;
