/** Packed local centers, symmetric covariance entries xx,xy,xz,yy,yz,zz and sRGB/opacity bytes. */
export interface GaussianRasterSource {
  /** glTF ellipse clouds sort centers by radial distance to the viewing camera. */
  readonly sortingMethod?: "cameraDistance";
  readonly positions: Float32Array;
  readonly covariances: Float32Array;
  readonly colors: Uint8Array;
  /** Float SH triplets in increasing coefficient order including DC, per splat. */
  readonly sphericalHarmonics?: Float32Array;
  readonly sphericalHarmonicsDegree?: number;
  readonly colorSpace?: "lin_rec709_display" | "srgb_rec709_display";
  readonly harmonics?: Uint8Array;
  readonly harmonicDegree?: number;
}
