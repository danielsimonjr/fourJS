/** Packed local centers, symmetric covariance entries xx,xy,xz,yy,yz,zz and sRGB/opacity bytes. */
export interface GaussianRasterSource {
  readonly positions: Float32Array;
  readonly covariances: Float32Array;
  readonly colors: Uint8Array;
  readonly harmonics?: Uint8Array;
  readonly harmonicDegree?: number;
}
