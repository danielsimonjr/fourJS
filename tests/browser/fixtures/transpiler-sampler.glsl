uniform sampler2D image;
vec4 shade(vec2 uv) {
  vec4 direct = texture(image, uv);
  vec4 lod = textureLod(image, uv, 0.0);
  return (direct + lod) * 0.5;
}
