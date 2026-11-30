The 43 × 31 RGB fixtures were generated with Pillow and libtiff. Pixel values follow the coordinate formula in the test. LZW and Deflate include horizontal prediction. PackBits stores the original samples.

The fax fixtures store a 181 × 17 bilevel pattern using libtiff CCITT RLE, Group 3, mixed-mode Group 3 with reversed bit fill order, and Group 4.

Pillow/libtiff encoded the same RGB source in YCbCr as `jpeg.tif`. The JPEG strip uses the TIFF directory’s shared quantization and Huffman tables.
