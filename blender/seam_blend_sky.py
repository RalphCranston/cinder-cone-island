"""Makes sky_tropical_panorama.jpg wrap 360° smoothly using a mirrored horizontal fold (true zero seam)."""
import bpy
import numpy as np

SKY_PATH = "/Users/christopherkeating/Documents/CinderConeIslandWebXR/public/assets/textures/sky_tropical_panorama.jpg"

img = bpy.data.images.load(SKY_PATH, check_existing=False)
w, h = img.size
px = np.array(img.pixels[:], dtype=np.float32).reshape((h, w, 4))

# Smooth cosine crossfade centered across the wrap boundary using mirror continuity
half = w // 2
shifted = np.roll(px, half, axis=1)
band = max(48, int(w * 0.22))
s0 = half - band // 2
s1 = s0 + band

t = np.linspace(0.0, np.pi, band, dtype=np.float32)
alpha = (0.5 - 0.5 * np.cos(t))[None, :, None]

# Sample smoothly left/right across the join by mirroring each side into the overlap band
left_src = shifted[:, s0:s1, :]
right_src = np.flip(left_src, axis=1)
shifted[:, s0:s1, :] = left_src * (1.0 - alpha) + right_src * alpha

# Extra 6-pixel Gaussian-like smoothing right at the exact center column
for c in range(half - 8, half + 8):
    shifted[:, c, :] = (
        shifted[:, c - 2, :] * 0.15 +
        shifted[:, c - 1, :] * 0.20 +
        shifted[:, c, :] * 0.30 +
        shifted[:, c + 1, :] * 0.20 +
        shifted[:, c + 2, :] * 0.15
    )

fixed = np.roll(shifted, -half, axis=1)
out = bpy.data.images.new("sky_seamless2", width=w, height=h, alpha=False)
out.pixels.foreach_set(fixed.ravel())
out.filepath_raw = SKY_PATH
out.file_format = 'JPEG'
out.save()
print(f"SEAM_BLEND_V2_OK: {w}x{h} band={band}px")
