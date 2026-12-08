"""
Bake REAL Mount Cameroon terrain for the Sismo dashboard.

Downloads free AWS Terrarium elevation tiles (no API key) once, stitches them,
and writes two files used by dashboard.html:
    assets/terrain/dem.png     -> heights (metres, 16-bit packed in R,G)
                                  then run tools/make_dem_bin.ps1 to rebuild dem.bin, which the pages load
    assets/terrain/relief.jpg  -> dark shaded relief texture (gold roads, red veins)

Run from the sismo-web folder (PowerShell, one line):
    python tools/make_dem.py

Needs: pip install numpy scipy pillow
Optional: --tiles-dir PATH  to read terrarium tiles from disk instead of internet.
"""
import argparse, io, math, os, urllib.request
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage

LON0, LON1, LAT0, LAT1 = 8.94, 9.46, 3.97, 4.42   # must match dashboard.html
Z = 12
URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
OUT = os.path.join("assets", "terrain")
CACHE = os.path.join("tools", ".tile-cache")

ap = argparse.ArgumentParser()
ap.add_argument("--tiles-dir", default=None)
ap.add_argument("--zoom", type=int, default=Z)
args = ap.parse_args()
Z = args.zoom
os.makedirs(OUT, exist_ok=True); os.makedirs(CACHE, exist_ok=True)

def tx(lon): return (lon + 180) / 360 * 2**Z
def ty(lat): return (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * 2**Z

def tile(x, y):
    if args.tiles_dir:
        return Image.open(os.path.join(args.tiles_dir, str(Z), str(x), f"{y}.png")).convert("RGB")
    cp = os.path.join(CACHE, f"{Z}_{x}_{y}.png")
    if not os.path.exists(cp):
        req = urllib.request.Request(URL.format(z=Z, x=x, y=y), headers={"User-Agent": "sismo-hackathon"})
        with urllib.request.urlopen(req, timeout=30) as r, open(cp, "wb") as f:
            f.write(r.read())
    return Image.open(cp).convert("RGB")

x0, x1 = int(tx(LON0)), int(tx(LON1))
y0, y1 = int(ty(LAT1)), int(ty(LAT0))
print(f"zoom {Z}: {(x1-x0+1)*(y1-y0+1)} tiles")
mos = np.zeros(((y1 - y0 + 1) * 256, (x1 - x0 + 1) * 256), np.float32)
for x in range(x0, x1 + 1):
    for y in range(y0, y1 + 1):
        a = np.asarray(tile(x, y), np.float32)
        mos[(y - y0) * 256:(y - y0 + 1) * 256, (x - x0) * 256:(x - x0 + 1) * 256] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768

def height(LON, LAT):
    px = (np.vectorize(tx)(LON) - x0) * 256 - 0.5
    py = (np.vectorize(ty)(LAT) - y0) * 256 - 0.5
    return ndimage.map_coordinates(mos, [py, px], order=1, mode="nearest")

def grid(w, h):
    lon = LON0 + (np.arange(w) + 0.5) / w * (LON1 - LON0)
    lat = LAT1 - (np.arange(h) + 0.5) / h * (LAT1 - LAT0)
    return np.meshgrid(lon, lat)

# ---------- heightmap for the 3D mesh ----------
W, H = 520, 450
LON, LAT = grid(W, H)
Hm = np.maximum(height(LON, LAT), 0)
v = np.clip(Hm, 0, 6000).round().astype(np.int32)
img = np.zeros((H, W, 3), np.uint8); img[..., 0] = v >> 8; img[..., 1] = v & 255
Image.fromarray(img).save(os.path.join(OUT, "dem.png"), optimize=True)
print("dem.png  max height", int(Hm.max()), "m")

# ---------- relief texture ----------
TW, TH = 2080, 1800
LON, LAT = grid(TW, TH)
Ht = height(LON, LAT)
sea = Ht <= 0
Ht = np.maximum(Ht, 0)
kx = 111.32 * math.cos(math.radians(4.2)) * 1000 * (LON1 - LON0) / TW
ky = 110.6 * 1000 * (LAT1 - LAT0) / TH
gy, gx = np.gradient(Ht * 1.6, ky, kx)
nx, ny, nz = -gx, gy, np.ones_like(gx)
nl = np.sqrt(nx**2 + ny**2 + nz**2); nx, ny, nz = nx / nl, ny / nl, nz / nl
def light(az, alt):
    a, b = math.radians(az), math.radians(alt)
    return np.clip(nx * math.sin(a) * math.cos(b) + ny * math.cos(a) * math.cos(b) + nz * math.sin(b), 0, 1)
big = ndimage.gaussian_filter(Ht, 18)
gby, gbx = np.gradient(big * 1.6, ky, kx)
bigshade = np.clip((-gbx * math.sin(math.radians(315)) * .7 + gby * math.cos(math.radians(315)) * .7 + .72) / np.sqrt(gbx**2 + gby**2 + 1), 0, 1)
shade = 0.55 * (0.5 * light(315, 32) + 0.25 * light(250, 45) + 0.13 * light(20, 60)) + 0.45 * bigshade
rng = np.random.default_rng(3)
grain = ndimage.gaussian_filter(rng.random((TH, TW)), 0.7); grain = (grain - grain.mean()) / grain.std()
s = np.clip(shade, 0, 1) ** 1.35
rgb = np.clip(0.02 + 0.46 * s**1.2 + 0.010 * grain, 0, 1)[..., None] * np.array([1.0, 0.95, 0.86])
rgb = rgb * (0.62 + 0.7 * np.clip(Ht / 4000, 0, 1)[..., None] ** 0.6)
fine = ndimage.gaussian_filter(Ht, 1.0); lapf = ndimage.laplace(fine)
thr = np.percentile(lapf[Ht > 250], 96.5)
val = np.clip((lapf - thr) / (abs(thr) * 1.5 + 1e-6), 0, 1)
mask = ((Ht > 350) & (Ht < 2600)).astype(float); mask[:40] = 0; mask[-40:] = 0; mask[:, :40] = 0; mask[:, -40:] = 0
mask = ndimage.gaussian_filter(mask, 6)
vn = ndimage.gaussian_filter(rng.random((TH // 8, TW // 8)), 1.5)
vn = np.kron(vn, np.ones((8, 8)))[:TH, :TW]; vn = np.clip((vn - vn.mean()) / vn.std(), 0, None)
vein = np.clip(val * mask * np.clip(vn - 0.2, 0, None) * 2.2, 0, 1)
rgb = rgb * (1 - 0.5 * vein[..., None]) + vein[..., None] * np.array([0.95, 0.18, 0.08]) * 0.8
rgb[sea] = np.array([0.045, 0.047, 0.05]) + 0.008 * grain[sea, None]
im = Image.fromarray((np.clip(rgb, 0, 1) * 255).astype(np.uint8)).convert("RGBA")

def P(lon, lat): return ((lon - LON0) / (LON1 - LON0) * TW, (LAT1 - lat) / (LAT1 - LAT0) * TH)
ov = Image.new("RGBA", (TW, TH)); d = ImageDraw.Draw(ov)
for g in np.arange(8.95, 9.46, 0.05): d.line([P(g, LAT0), P(g, LAT1)], fill=(255, 255, 255, 10))
for g in np.arange(3.975, 4.42, 0.05): d.line([P(LON0, g), P(LON1, g)], fill=(255, 255, 255, 10))
ROADS = [  # approximate main roads
    [(9.206, 4.016), (9.24, 4.05), (9.29, 4.08), (9.31, 4.09), (9.27, 4.12), (9.241, 4.155), (9.286, 4.157), (9.33, 4.20), (9.41, 4.29)],
    [(9.31, 4.09), (9.36, 4.075), (9.45, 4.06)],
    [(9.206, 4.016), (9.15, 4.03), (9.10, 4.05), (9.06, 4.09), (9.03, 4.14), (9.00, 4.20), (8.99, 4.24)],
]
for r in ROADS: d.line([P(*p) for p in r], fill=(214, 170, 72, 120), width=3, joint="curve")
FLOWS = [  # historic lava flows, approximate and stylised
    [(9.13, 4.19), (9.10, 4.15), (9.08, 4.11), (9.06, 4.08), (9.045, 4.06)],   # 1999
    [(9.20, 4.20), (9.24, 4.22), (9.28, 4.24), (9.30, 4.255)],               # 2000
]
fl = Image.new("RGBA", (TW, TH)); fd = ImageDraw.Draw(fl)
for f in FLOWS:
    pts = []
    for (a, b), (c, e) in zip(f[:-1], f[1:]):
        for t in np.linspace(0, 1, 14, endpoint=False):
            pts.append((a + (c - a) * t + rng.normal(0, .0006), b + (e - b) * t + rng.normal(0, .0006)))
    pts.append(f[-1]); fd.line([P(*p) for p in pts], fill=(255, 70, 25, 150), width=7, joint="curve")
im = Image.alpha_composite(im, fl.filter(ImageFilter.GaussianBlur(7)))
im = Image.alpha_composite(im, fl.filter(ImageFilter.GaussianBlur(1.5)))
im = Image.alpha_composite(im, ov.filter(ImageFilter.GaussianBlur(0.6)))
edge = sea ^ ndimage.binary_erosion(sea, iterations=2)
e = np.zeros((TH, TW, 4), np.uint8); e[edge] = (214, 170, 72, 90)
im = Image.alpha_composite(im, Image.fromarray(e).filter(ImageFilter.GaussianBlur(1.2)))
im.convert("RGB").save(os.path.join(OUT, "relief.jpg"), quality=86, optimize=True, progressive=True)
print("relief.jpg done ->", OUT)
