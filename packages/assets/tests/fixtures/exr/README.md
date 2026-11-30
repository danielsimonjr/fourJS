These small test images were generated for fourJS with the Academy Software
Foundation's OpenEXR 3.5.5 Python writer. Each is nine pixels wide by nineteen
rows, so the final ZIP block spans three rows. Coordinates below refer to the
top-left of the data window.

The four mixed files store half R = x − 4 + y/2 and B = y/4 − 2, float
G = 1000x − y/8 and A = ((x + y) mod 8)/8, plus unsigned integer
depth = x + y. They use decreasing scanline order, data window (−3, 7) to
(5, 25), and display window (−7, 0) to (20, 40). Their compression modes
are none, RLE, ZIPS and ZIP. The named-layer fixture stores float beauty.Y =
(x + y)/4 and half beauty.A = x mod 2 under ZIPS compression.

The same mixed-channel image is also supplied with PIZ storage. The Academy OpenEXR 3.5.5 writer produced two larger PIZ fixtures. `piz-odd` uses mixed HALF, FLOAT, and UINT planes at 65 × 35, including an odd partial block. `piz-wide` stores 1,025 × 33 half luminance samples with bit patterns cycling across 20,000 values to exercise the 16-bit modular wavelet.

`mixed-pxr24` stores the same channels and windows as `mixed-none`, recompressed with OpenEXR 3.5.5 PXR24. Its samples are exactly representable at the codec's reduced float precision.

OpenEXR 3.5.5 generated the 21×35 B44 and B44A tile fixtures with flat regions, signed HALF samples, a perceptually linear HALF channel, FLOAT color and an auxiliary UINT channel. The ZIP reference contains the samples decoded by OpenEXR itself.

The 31×19 tiled fixtures use 8×7 tiles and a data window starting at (−5, 7). OpenEXR 3.5.5 wrote the ZIP, PIZ and B44A fixtures. The ZIP scanline reference contains OpenEXR’s decoded B44A samples. OpenEXR 3.2.12 exrmaketiled generated the round-up and round-down mip pyramids from the reference.

OpenEXR 3.5.5 wrote the yca scanline images. Y and A are full-resolution HALF channels, while RY and BY are sampled at 2×2 with varying positive and negative values. The lossless RGBA reference contains the B44A samples decoded by OpenEXR, expanded at the encoded sample grid and converted with Rec. 709 luminance weights.

OpenEXR 3.5.5 generated the 48×69 PIZ and PXR24 phase fixtures with 2×3 chroma sampling at a data-window origin of (−6, −9). Their samples cross 32- and 16-row chunk boundaries. The PXR24 fixture declares Display P3 chromaticities.

OpenEXR 3.5.5 wrote the 6×6 raw grayscale fixture with one FLOAT channel sampled at 3×3, including zero-byte scanlines.

OpenEXR 3.5.5 wrote the DWA fixtures and their lossless ZIP references. The 23×37 DWAA and 17×265 DWAB images span multiple scanline chunks with independent HALF/FLOAT RGB colors, HALF alpha, UINT depth and a second luminance layer. A 41×35 tiled DWAA image uses a perceptually linear luminance channel and partial edge tiles. The DWAB unknown-channel fixture stores a lossless HALF auxiliary plane labeled Y after compression. OpenEXR independently decoded the relabeled file.

`multipart-scan-tile.exr` was written and reopened with OpenEXR 3.5.5. It contains 7×5 half-float images. The first part stores a ZIPS luminance ramp, (7y+x)/16. The second stores RGB with offsets 1, 2 and 3 on the same ramp, using PIZ and 3×2 tiles.

OpenEXR 3.5.5 wrote and independently decoded the deep scanline fixtures. The 19×4 data window begins at (−3, 7), includes an empty line and has zero to four samples per pixel with mixed HALF/FLOAT color and alpha, an auxiliary UINT ID and FLOAT depth, plus a separate grayscale layer. The ZIP reference stores independently composited premultiplied RGBA. The multipart fixture includes its flat reference and a ZIPS deep part. The two small edge fixtures exercise per-layer alpha in sampled luminance/chroma and an opaque sample with missing color components.

OpenEXR 3.5.5 wrote and reread the deep tiled variants of the same image. Tiles are 8×3, leaving partial tiles at the right edge, bottom edge and corner. Uncompressed edge tiles carry a padded count buffer. RLE and ZIPS files use compact counts there. The multipart variant combines the flat reference with a deep tiled RLE part.
