The RG16F volume comes from the Three.js r187 KTX2Exporter. Its sixteen binary16 bit patterns run from 0x3c00 to 0x3c0f. The Zstandard variant uses the same data with left/up/out orientation. The 2×2 cube array was written with r187’s ktx-parse library. It has two layers, six faces, two zlib-compressed mip levels, and left/up orientation. Level zero stores bytes 0–47 and level one stores 100–111 in standard layer/face order.

The ASTC cube array was independently written with r187’s ktx-parse using solid-color ASTC void-extent blocks. Each array image has its own red value, each mip level its own green value, and each block its own blue value. Its metadata specifies left/down orientation.

The BC3 fallback fixture is a 5×3 two-layer array written with r187 ktx-parse. Each row spans a red block and one column of a green block. Their alpha endpoints vary by layer and block.

The 12×12 ASTC 6×6 fixture uses independently written ktx-parse levels at 12×12, 6×6 and 3×3. Each void-extent block encodes the block and mip indices in its red endpoint.
