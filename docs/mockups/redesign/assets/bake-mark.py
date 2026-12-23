# Bakes the brand mark's lighting (a fine bevel lit from the top left, a faint cool light from the bottom right) into images.
# Run from docs/mockups/redesign: python assets/bake-mark.py   (needs Chrome and Pillow)
# The geometry comes from EM in src/kit.js. Chrome renders the lit drop at twice its size on a transparent
# background, then Pillow writes WebP files at the sizes appIcon() uses:
#   mark-cut.webp    the drop with the crescent cut through it (its walls lit too), 368x584
#   mark-whole.webp  the drop before the crescent opens, 368x584
#   mark-small.webp  the cut drop for marks under 32px, 84x133 (downscaled here, so small marks stay crisp)
# SVG lighting filters live in the page pixelate below ~150px, so the light is baked once at full size instead.
import os, re, subprocess, tempfile
from PIL import Image

here = os.path.dirname(os.path.abspath(__file__))
kit = open(os.path.join(here, "..", "src", "kit.js"), encoding="utf8").read()
geo = {k: re.search(rf'\b{k}: "([^"]+)"', kit).group(1) for k in ("outer", "counter", "split")}
W, H, S = 368, 584, 2
# MARK_STOPS (three CSS colors, ';'-separated) and MARK_OUT (a folder) let you bake trial versions elsewhere
# the default ink is light lavender at the top turning violet-blue at the bottom (approved 2026-12-03)
STOPS = os.environ.get("MARK_STOPS", "oklch(0.9 0.06 312);oklch(0.75 0.13 292);oklch(0.56 0.15 270)").split(";")
# a faint cool light from the bottom right gives the drop more volume; MARK_RIM=0 leaves it out
RIM = os.environ.get("MARK_RIM", "1") == "1"
CHROME = os.environ.get("CHROME", r"C:\Program Files\Google\Chrome\Application\chrome.exe")

def page(cut):
    mask = f'mask="url(#m)"' if cut else ""
    rim = """<feSpecularLighting in="b" surfaceScale="6" specularConstant=".55" specularExponent="18" lighting-color="#a9c2ff" result="r"><feDistantLight azimuth="40" elevation="22"/></feSpecularLighting>
 <feComposite in="r" in2="SourceAlpha" operator="in" result="rp"/>""" if RIM else ""
    return f'''<!doctype html><html><head><style>html,body{{margin:0;background:transparent;overflow:hidden}}svg{{display:block}}</style></head><body>
<svg viewBox="0 0 {W} {H}" width="{W}" height="{H}"><defs>
<linearGradient id="g" x1="0" y1="0" x2=".5" y2="1"><stop offset="0" stop-color="{STOPS[0]}"/><stop offset=".5" stop-color="{STOPS[1]}"/><stop offset="1" stop-color="{STOPS[2]}"/></linearGradient>
<filter id="f" x="-5%" y="-5%" width="110%" height="110%" color-interpolation-filters="sRGB">
 <feGaussianBlur in="SourceAlpha" stdDeviation="3.5" result="b"/>
 <feSpecularLighting in="b" surfaceScale="6" specularConstant="1.25" specularExponent="32" lighting-color="#f1ecff" result="s"><feDistantLight azimuth="225" elevation="34"/></feSpecularLighting>
 <feComposite in="s" in2="SourceAlpha" operator="in" result="sp"/>
 <feDiffuseLighting in="b" surfaceScale="6" diffuseConstant="1" lighting-color="#fff" result="d"><feDistantLight azimuth="225" elevation="44"/></feDiffuseLighting>
 <feComposite in="SourceGraphic" in2="d" operator="arithmetic" k1=".4" k2=".6" result="lit"/>
 <feComposite in="lit" in2="SourceAlpha" operator="in" result="lit2"/>
 {rim}
 <feMerge><feMergeNode in="lit2"/><feMergeNode in="sp"/>{'<feMergeNode in="rp"/>' if RIM else ""}</feMerge>
</filter>
<mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="{W}" height="{H}"><rect width="{W}" height="{H}" fill="#fff"/><path d="{geo["split"]}"/></mask>
</defs>
<g filter="url(#f)"><path {mask} fill="url(#g)" fill-rule="evenodd" d="{geo["outer"] + geo["counter"]}"/></g>
</svg></body></html>'''

def render(cut, tmp):
    html, png = os.path.join(tmp, "p.html"), os.path.join(tmp, "p.png")
    open(html, "w", encoding="utf8").write(page(cut))
    subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars", f"--force-device-scale-factor={S}",
                    "--default-background-color=00000000", f"--window-size={W},{H}", f"--screenshot={png}",
                    "file:///" + html.replace("\\", "/")], check=True, capture_output=True)
    return Image.open(png).convert("RGBA")

with tempfile.TemporaryDirectory() as tmp:
    cut, whole = render(True, tmp), render(False, tmp)
out = lambda name: os.path.join(os.environ.get("MARK_OUT", here), name)
save = dict(format="WEBP", quality=92, alpha_quality=100, method=6)
cut.resize((W, H), Image.LANCZOS).save(out("mark-cut.webp"), **save)
whole.resize((W, H), Image.LANCZOS).save(out("mark-whole.webp"), **save)
cut.resize((84, 133), Image.LANCZOS).save(out("mark-small.webp"), **save)
for n in ("mark-cut.webp", "mark-whole.webp", "mark-small.webp"):
    print(n, os.path.getsize(out(n)), "bytes")
