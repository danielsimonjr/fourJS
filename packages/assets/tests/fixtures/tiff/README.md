The 43 × 31 RGB fixtures were generated with Pillow and libtiff. Pixel values follow the coordinate formula in the test. LZW and Deflate include horizontal prediction. PackBits stores the original samples.

The fax fixtures store a 181 × 17 bilevel pattern using libtiff CCITT RLE, Group 3, mixed-mode Group 3 with reversed bit fill order, and Group 4.

Pillow/libtiff encoded the same RGB source in YCbCr as `jpeg.tif`. The JPEG strip uses the TIFF directory’s shared quantization and Huffman tables.

The five float TIFF fixtures were written with libtiff 4.5. Each image is 3 × 2. The grayscale values are 0, 0.25, 0.75, 0.125, 0.5 and 1. The uncompressed RGB source and its Deflate-predicted counterpart encode the same six linear colors. The big-endian RGBA fixture stores one Deflate-predicted strip per scanline per plane, with associated alpha values 0, 0.5, 1, 0.25, 0.75 and 1. The big-endian grayscale fixture uses the same alpha values with white-is-zero photometry.

The ThunderScan files contain manually packed four-bit white-is-zero scanlines. Independent libtiff decoding produced the even-width packed rows `787798888852` and `99999aaa8888` and the odd-width rows `fffff0` and `222220`.

The three old-JPEG TIFF fixtures wrap one Pillow-encoded 16 × 8 RGB gradient. The files respectively contain a complete JPEG strip, entropy data with component-table offsets, and two equal strips using a TIFF 6.0 JPEG interchange header.
