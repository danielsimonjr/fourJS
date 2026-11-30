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
