float early(vec2 pixel) {
  for(int i=0;i<3;i++){
    if(pixel.y < 0.5) break;
    if(float(i) < 1.0) continue;
    return 0.75;
  }
  return 0.25;
}
vec4 shade(vec2 pixel) {
  float marks=0.0;
  for(int outer=0;outer<3;outer++){
    marks+=0.0625;
    for(int inner=0;inner<3;inner++){
      if(float(inner)==1.0) continue;
      marks+=0.0625;
      if(pixel.y < 0.5) break;
      marks+=0.0625;
    }
    if(pixel.y < 0.5) continue;
    marks+=0.0625;
  }
  return vec4(marks*0.5,early(pixel),0.0,1.0);
}
