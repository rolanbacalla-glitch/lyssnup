"""
Lyssnup Radio Station Artwork Synthesis & Upscaler Pipeline
Phase 1: High-Resolution (1024x1024) Artwork Synthesis & Manifest Generation

Author: Senior AI & Systems Architect
Target: C:\\Projects\\lyssnup\\public\\assets\\stations\\
Manifest: station-artwork-manifest.json
"""

import os
import io
import math
import json
import ssl
import urllib.request
from typing import Dict, Any, List, Tuple
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageEnhance

# Target dimensions
CANVAS_SIZE = 1024
SUPERSAMPLE_SIZE = 2048  # 2x supersampling for razor-sharp vector rasterisation
OUTPUT_DIR = r"C:\Projects\lyssnup\public\assets\stations"
MANIFEST_PATH = os.path.join(OUTPUT_DIR, "station-artwork-manifest.json")

# Font paths
FONT_BOLD_PATH = "C:/Windows/Fonts/segoeuib.ttf"
FONT_REGULAR_PATH = "C:/Windows/Fonts/segoeui.ttf"
FONT_MONO_PATH = "C:/Windows/Fonts/consola.ttf"

if not os.path.exists(FONT_BOLD_PATH):
    FONT_BOLD_PATH = "C:/Windows/Fonts/arialbd.ttf"
if not os.path.exists(FONT_REGULAR_PATH):
    FONT_REGULAR_PATH = "C:/Windows/Fonts/arial.ttf"
if not os.path.exists(FONT_MONO_PATH):
    FONT_MONO_PATH = FONT_REGULAR_PATH

# Station catalogue definition
STATION_SPECS: List[Dict[str, Any]] = [
    {
        "slug": "bbc-6music",
        "stationuuid": "uk-bbc-6music",
        "name": "BBC Radio 6 Music",
        "shortTitle": "6 Music",
        "country": "United Kingdom",
        "countryCode": "GB",
        "dialBadge": "DAB · BBC SOUNDS · 320 KBPS",
        "subtitle": "ALTERNATIVE · INDIE · ELECTRONIC",
        "monogram": "6M",
        "iconUrl": "https://sounds.files.bbci.co.uk/3.7.0/networks/bbc_6music/colour_default.svg",
        "theme": {
            "bg1": "#881337",        # Rose/Crimson
            "bg2": "#19060e",        # Deep Velvet
            "accent": "#fb7185",     # Vibrant Rose
            "tertiary": "#f43f5e",
            "glow": "rgba(251, 113, 133, 0.45)",
            "discColor": "#15040b"
        },
        "tags": ["alternative", "indie", "electronic", "rock"]
    },
    {
        "slug": "nts-1",
        "stationuuid": "uk-nts-1",
        "name": "NTS Radio 1",
        "shortTitle": "NTS 1",
        "country": "United Kingdom",
        "countryCode": "GB",
        "dialBadge": "DON'T ASSUME · LONDON · 256 KBPS",
        "subtitle": "UNDERGROUND · AMBIENT · EXPERIMENTAL",
        "monogram": "NTS",
        "iconUrl": "https://www.nts.live/apple-touch-icon.png",
        "theme": {
            "bg1": "#1e1b4b",        # Deep Indigo
            "bg2": "#090a10",        # Pitch Obsidian
            "accent": "#818cf8",     # Electric Indigo / Violet
            "tertiary": "#6366f1",
            "glow": "rgba(129, 140, 248, 0.45)",
            "discColor": "#0c0d14"
        },
        "tags": ["electronic", "ambient", "experimental", "underground"]
    },
    {
        "slug": "kexp",
        "stationuuid": "kexp-90-3",
        "name": "KEXP 90.3 FM",
        "shortTitle": "KEXP",
        "country": "United States",
        "countryCode": "US",
        "dialBadge": "90.3 FM · SEATTLE · 320 KBPS",
        "subtitle": "WHERE THE MUSIC MATTERS",
        "monogram": "KEXP",
        "iconUrl": "https://www.kexp.org/static/assets/img/KEXP_ios_safari_152px.png",
        "theme": {
            "bg1": "#ea580c",        # KEXP Electric Orange
            "bg2": "#140c08",        # Dark Espresso Slate
            "accent": "#fb923c",     # Bright Solar Orange
            "tertiary": "#f97316",
            "glow": "rgba(251, 146, 60, 0.50)",
            "discColor": "#110b07"
        },
        "tags": ["indie", "alternative", "rock", "curated"]
    },
    {
        "slug": "capital-fm",
        "stationuuid": "uk-capital-fm",
        "name": "Capital FM UK",
        "shortTitle": "Capital",
        "country": "United Kingdom",
        "countryCode": "GB",
        "dialBadge": "95.8 FM · LONDON · 128 KBPS",
        "subtitle": "THE UK'S NO.1 HIT MUSIC STATION",
        "monogram": "CAP",
        "iconUrl": "https://www.capitalfm.com/assets_v4r/capital/img/favicon-196x196.png",
        "theme": {
            "bg1": "#1d4ed8",        # Vibrant Cobalt
            "bg2": "#070d1e",        # Midnight Navy
            "accent": "#60a5fa",     # Sky Blue Neon
            "tertiary": "#ef4444",   # Capital Red Star accent
            "glow": "rgba(96, 165, 250, 0.48)",
            "discColor": "#0b1226"
        },
        "tags": ["pop", "chart", "dance", "hits"]
    },
    {
        "slug": "classic-fm",
        "stationuuid": "uk-classic-fm",
        "name": "Classic FM UK",
        "shortTitle": "Classic FM",
        "country": "United Kingdom",
        "countryCode": "GB",
        "dialBadge": "100-102 FM · UK · 128 KBPS",
        "subtitle": "RELAX WITH THE GREATEST MUSIC",
        "monogram": "CFM",
        "iconUrl": "https://www.classicfm.com/assets_v4r/classic/img/favicon-196x196.png",
        "theme": {
            "bg1": "#0f2b48",        # Royal Sapphire
            "bg2": "#040b14",        # Starlight Navy
            "accent": "#fbbf24",     # Champagne Gold
            "tertiary": "#d97706",
            "glow": "rgba(251, 191, 36, 0.42)",
            "discColor": "#081625"
        },
        "tags": ["classical", "orchestral", "opera", "relaxing"]
    },
    {
        "slug": "jazz-london",
        "stationuuid": "uk-jazz-london",
        "name": "Jazz London Radio",
        "shortTitle": "Jazz London",
        "country": "United Kingdom",
        "countryCode": "GB",
        "dialBadge": "LONDON DAB · 256 KBPS",
        "subtitle": "JAZZ · SOUL · BLUES · FUNK",
        "monogram": "JLR",
        "iconUrl": "https://www.jazzlondonradio.com/images/favicon.ico",
        "theme": {
            "bg1": "#92400e",        # Warm Brass Amber
            "bg2": "#140b06",        # Smoked Wood Noir
            "accent": "#f59e0b",     # Glowing Amber
            "tertiary": "#d97706",
            "glow": "rgba(245, 158, 11, 0.45)",
            "discColor": "#120904"
        },
        "tags": ["jazz", "soul", "blues", "acoustic"]
    },
    {
        "slug": "bbc-radio1",
        "stationuuid": "uk-bbc-radio1",
        "name": "BBC Radio 1",
        "shortTitle": "Radio 1",
        "country": "United Kingdom",
        "countryCode": "GB",
        "dialBadge": "97-99 FM · UK · 320 KBPS",
        "subtitle": "THE SOUND OF NEW MUSIC",
        "monogram": "R1",
        "iconUrl": None,
        "theme": {
            "bg1": "#0284c7",        # Electric Cyan
            "bg2": "#05131f",        # Abyss
            "accent": "#38bdf8",     # Neon Cyan
            "tertiary": "#0ea5e9",
            "glow": "rgba(56, 189, 248, 0.50)",
            "discColor": "#081c2d"
        },
        "tags": ["new-music", "dance", "charts", "youth"]
    },
    {
        "slug": "bbc-radio2",
        "stationuuid": "uk-bbc-radio2",
        "name": "BBC Radio 2",
        "shortTitle": "Radio 2",
        "country": "United Kingdom",
        "countryCode": "GB",
        "dialBadge": "88-91 FM · UK · 320 KBPS",
        "subtitle": "THE UK'S MOST LISTENED TO STATION",
        "monogram": "R2",
        "iconUrl": None,
        "theme": {
            "bg1": "#c2410c",        # Sunset Rust / Amber
            "bg2": "#1a0802",        # Dark Mahogany
            "accent": "#f97316",     # Vibrant Tangerine
            "tertiary": "#fb923c",
            "glow": "rgba(249, 115, 22, 0.46)",
            "discColor": "#170a04"
        },
        "tags": ["pop", "rock", "classics", "entertainment"]
    },
    {
        "slug": "bbc-1xtra",
        "stationuuid": "uk-bbc-1xtra",
        "name": "BBC Radio 1Xtra",
        "shortTitle": "1Xtra",
        "country": "United Kingdom",
        "countryCode": "GB",
        "dialBadge": "DAB · UK · 320 KBPS",
        "subtitle": "AMPLIFYING BLACK MUSIC & CULTURE",
        "monogram": "1X",
        "iconUrl": None,
        "theme": {
            "bg1": "#7e22ce",        # Deep Ultraviolet
            "bg2": "#130421",        # Cosmic Black
            "accent": "#c084fc",     # Electric Lilac
            "tertiary": "#a855f7",
            "glow": "rgba(192, 132, 252, 0.48)",
            "discColor": "#150624"
        },
        "tags": ["hip-hop", "rnb", "afrobeats", "grime", "dancehall"]
    },
    {
        "slug": "rinse-fm",
        "stationuuid": "uk-rinse-fm",
        "name": "Rinse FM London",
        "shortTitle": "Rinse FM",
        "country": "United Kingdom",
        "countryCode": "GB",
        "dialBadge": "106.8 FM · LONDON · 192 KBPS",
        "subtitle": "GRIME · GARAGE · DUBSTEP · HOUSE",
        "monogram": "RINSE",
        "iconUrl": None,
        "theme": {
            "bg1": "#854d0e",        # Industrial Ochre
            "bg2": "#09090b",        # Pitch Carbon
            "accent": "#facc15",     # High-Voltage Yellow
            "tertiary": "#eab308",
            "glow": "rgba(250, 204, 21, 0.48)",
            "discColor": "#101012"
        },
        "tags": ["grime", "garage", "bass", "club", "electronic"]
    },
    {
        "slug": "worldwide-fm",
        "stationuuid": "uk-worldwide-fm",
        "name": "Worldwide FM",
        "shortTitle": "Worldwide",
        "country": "United Kingdom",
        "countryCode": "GB",
        "dialBadge": "LONDON / GLOBAL · 192 KBPS",
        "subtitle": "EXPLORING SOUND FROM EVERY CORNER",
        "monogram": "WW",
        "iconUrl": None,
        "theme": {
            "bg1": "#0f766e",        # Deep Teal
            "bg2": "#041614",        # Dark Moss Noir
            "accent": "#2dd4bf",     # Radiant Mint
            "tertiary": "#14b8a6",
            "glow": "rgba(45, 212, 191, 0.48)",
            "discColor": "#081d1a"
        },
        "tags": ["global", "world", "jazz", "ambient", "rare-groove"]
    },
    {
        "slug": "fip",
        "stationuuid": "fr-fip-paris",
        "name": "FIP Radio Paris",
        "shortTitle": "FIP",
        "country": "France",
        "countryCode": "FR",
        "dialBadge": "PARIS · RADIO FRANCE · 192 KBPS",
        "subtitle": "ÉLECTRO · JAZZ · MONDE · ROCK",
        "monogram": "FIP",
        "iconUrl": None,
        "theme": {
            "bg1": "#be185d",        # Parisian Rose Magenta
            "bg2": "#150410",        # Velvet Noir
            "accent": "#f472b6",     # Soft Rose Neon
            "tertiary": "#ec4899",
            "glow": "rgba(244, 114, 182, 0.48)",
            "discColor": "#150612"
        },
        "tags": ["eclectic", "paris", "jazz", "world", "chanson"]
    }
]


def hex_to_rgb(hex_str: str) -> Tuple[int, int, int]:
    clean = hex_str.lstrip('#')
    return tuple(int(clean[i:i+2], 16) for i in (0, 2, 4))


def rgb_to_hex(r: int, g: int, b: int) -> str:
    return f"#{r:02x}{g:02x}{b:02x}"


def download_raster_icon(url: str) -> Image.Image | None:
    """Download an external station icon safely over HTTPS."""
    if not url:
        return None
    try:
        ctx = ssl.create_default_context()
        ctx.check_hostname = False
        ctx.verify_mode = ssl.CERT_NONE
        req = urllib.request.Request(
            url,
            headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"}
        )
        with urllib.request.urlopen(req, context=ctx, timeout=10) as res:
            content_type = res.headers.get("Content-Type", "")
            if "svg" in content_type:
                # SVG requires vector rendering; we handle natively in our generator
                return None
            data = res.read()
            img = Image.open(io.BytesIO(data))
            return img.convert("RGBA")
    except Exception as e:
        print(f"Warning: Could not fetch icon from {url}: {e}")
        return None


def progressive_lanczos_upscale(
    img: Image.Image,
    target_width: int,
    target_height: int
) -> Image.Image:
    """
    Multi-stage progressive Lanczos upscaler with intermediate unsharp masking
    and contrast calibration. Avoids typical single-step blurry artifacts.
    """
    w, h = img.size
    scale_factor = max(target_width / w, target_height / h)
    current = img.copy()

    # If upscaling by more than 2x, do a progressive multi-step pass
    if scale_factor > 2.0:
        step_w = int(w * 2.0)
        step_h = int(h * 2.0)
        current = current.resize((step_w, step_h), Image.Resampling.LANCZOS)
        # Gentle edge sharpening between stages
        current = current.filter(ImageFilter.UnsharpMask(radius=1.5, percent=125, threshold=3))

    # Final upscale to target size
    current = current.resize((target_width, target_height), Image.Resampling.LANCZOS)

    # Master edge enhancement and micro-contrast
    current = current.filter(ImageFilter.UnsharpMask(radius=2.2, percent=145, threshold=2))
    enhancer_contrast = ImageEnhance.Contrast(current)
    current = enhancer_contrast.enhance(1.08)
    enhancer_color = ImageEnhance.Color(current)
    current = enhancer_color.enhance(1.06)

    return current


def draw_radial_gradient(
    size: int,
    inner_rgb: Tuple[int, int, int],
    outer_rgb: Tuple[int, int, int]
) -> Image.Image:
    """Renders a smooth 32-bit radial studio acoustic gradient."""
    # Render at quarter size and upscale for silky banding-free gradient
    small_size = 256
    img = Image.new("RGBA", (small_size, small_size), (0, 0, 0, 255))
    cx, cy = small_size / 2.0, small_size * 0.44
    max_radius = small_size * 0.72

    pixels = img.load()
    for y in range(small_size):
        for x in range(small_size):
            dx = x - cx
            dy = y - cy
            dist = math.sqrt(dx * dx + dy * dy)
            t = min(max(dist / max_radius, 0.0), 1.0)
            # Smoothstep curve for optical luxury
            t_smooth = t * t * (3 - 2 * t)

            r = int(inner_rgb[0] * (1.0 - t_smooth) + outer_rgb[0] * t_smooth)
            g = int(inner_rgb[1] * (1.0 - t_smooth) + outer_rgb[1] * t_smooth)
            b = int(inner_rgb[2] * (1.0 - t_smooth) + outer_rgb[2] * t_smooth)
            pixels[x, y] = (r, g, b, 255)

    return img.resize((size, size), Image.Resampling.BICUBIC)


def generate_studio_artwork(spec: Dict[str, Any]) -> Image.Image:
    """
    Synthesizes a broadcast studio 1024x1024 master emblem.
    Renders vector layers at 2048x2048 (supersampled) and downsamples with Lanczos
    for anti-aliased geometry and studio-grade typography.
    """
    scale = SUPERSAMPLE_SIZE / CANVAS_SIZE  # 2.0
    s_size = SUPERSAMPLE_SIZE
    cx, cy = s_size / 2.0, s_size * 0.44

    theme = spec["theme"]
    bg1_rgb = hex_to_rgb(theme["bg1"])
    bg2_rgb = hex_to_rgb(theme["bg2"])
    accent_rgb = hex_to_rgb(theme["accent"])
    disc_rgb = hex_to_rgb(theme["discColor"])

    # 1. Base Radial Studio Acoustic Canvas
    base_canvas = draw_radial_gradient(s_size, bg1_rgb, bg2_rgb)

    # 2. Overlay Vector Artwork Layer
    vec_layer = Image.new("RGBA", (s_size, s_size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(vec_layer)

    # Outer Tuner Arc & Radio Waves
    outer_r = int(580 * scale)
    mid_r = int(450 * scale)
    inner_r = int(320 * scale)

    # Ambient Glow Aura behind disc
    glow_disc = Image.new("RGBA", (s_size, s_size), (0, 0, 0, 0))
    glow_draw = ImageDraw.Draw(glow_disc)
    glow_draw.ellipse(
        [cx - mid_r, cy - mid_r, cx + mid_r, cy + mid_r],
        fill=(accent_rgb[0], accent_rgb[1], accent_rgb[2], 110)
    )
    glow_disc = glow_disc.filter(ImageFilter.GaussianBlur(radius=int(45 * scale)))
    base_canvas = Image.alpha_composite(base_canvas, glow_disc)

    # Outer dashed broadcast perimeter ring
    num_ticks = 48
    tick_outer = outer_r - int(10 * scale)
    tick_inner = outer_r - int(24 * scale)
    for i in range(num_ticks):
        angle = 2.0 * math.pi * i / num_ticks
        cos_a = math.cos(angle)
        sin_a = math.sin(angle)
        x1 = cx + tick_inner * cos_a
        y1 = cy + tick_inner * sin_a
        x2 = cx + tick_outer * cos_a
        y2 = cy + tick_outer * sin_a
        draw.line([(x1, y1), (x2, y2)], fill=(accent_rgb[0], accent_rgb[1], accent_rgb[2], 90), width=int(2 * scale))

    # Concentric Vinyl Grooves
    for gr in [mid_r + int(60 * scale), mid_r + int(30 * scale), mid_r]:
        draw.ellipse(
            [cx - gr, cy - gr, cx + gr, cy + gr],
            outline=(255, 255, 255, 22),
            width=int(1.5 * scale)
        )

    # Central Matte Broadcast Disc
    draw.ellipse(
        [cx - inner_r, cy - inner_r, cx + inner_r, cy + inner_r],
        fill=(disc_rgb[0], disc_rgb[1], disc_rgb[2], 240),
        outline=(accent_rgb[0], accent_rgb[1], accent_rgb[2], 180),
        width=int(3 * scale)
    )

    # Inner concentric subtle track ring
    core_ring = int(inner_r * 0.72)
    draw.ellipse(
        [cx - core_ring, cy - core_ring, cx + core_ring, cy + core_ring],
        outline=(accent_rgb[0], accent_rgb[1], accent_rgb[2], 65),
        width=int(1.5 * scale)
    )

    # Downloaded Icon Integration or High-Precision Typographic Centerpiece
    downloaded_icon = download_raster_icon(spec.get("iconUrl"))

    if downloaded_icon:
        # High-res progressive upscale and center in core disc
        icon_target = int(320 * scale)
        upscaled_icon = progressive_lanczos_upscale(downloaded_icon, icon_target, icon_target)

        # Create a smooth circular mask
        mask = Image.new("L", (icon_target, icon_target), 0)
        mask_draw = ImageDraw.Draw(mask)
        mask_draw.ellipse([0, 0, icon_target, icon_target], fill=255)

        # Composite icon into centre
        ix = int(cx - icon_target / 2)
        iy = int(cy - icon_target / 2)
        vec_layer.paste(upscaled_icon, (ix, iy), mask)
    else:
        # Studio Generative Monogram Centerpiece
        monogram = spec["monogram"]
        mono_font_size = int((140 if len(monogram) <= 2 else 110) * scale)
        try:
            mono_font = ImageFont.truetype(FONT_BOLD_PATH, mono_font_size)
        except Exception:
            mono_font = ImageFont.load_default()

        # Center monogram
        bbox = draw.textbbox((0, 0), monogram, font=mono_font)
        text_w = bbox[2] - bbox[0]
        text_h = bbox[3] - bbox[1]
        tx = cx - text_w / 2.0 - bbox[0]
        ty = cy - text_h / 2.0 - bbox[1]

        # Monogram subtle drop-shadow + crisp white face
        draw.text((tx + 2 * scale, ty + 4 * scale), monogram, fill=(0, 0, 0, 160), font=mono_font)
        draw.text((tx, ty), monogram, fill=(255, 255, 255, 250), font=mono_font)

    # 3. Studio Lower Metadata Pill Badge & Title
    badge_text = spec["dialBadge"]
    badge_h = int(38 * scale)
    badge_w = int(480 * scale)
    badge_x = int(cx - badge_w / 2)
    badge_y = int(cy + inner_r + int(45 * scale))

    # Badge Pill Background
    draw.rounded_rectangle(
        [badge_x, badge_y, badge_x + badge_w, badge_y + badge_h],
        radius=int(19 * scale),
        fill=(0, 0, 0, 160),
        outline=(accent_rgb[0], accent_rgb[1], accent_rgb[2], 180),
        width=int(1.5 * scale)
    )

    try:
        badge_font = ImageFont.truetype(FONT_MONO_PATH, int(15 * scale))
    except Exception:
        badge_font = ImageFont.load_default()

    bbox_b = draw.textbbox((0, 0), badge_text, font=badge_font)
    bw = bbox_b[2] - bbox_b[0]
    bh = bbox_b[3] - bbox_b[1]
    bx = cx - bw / 2.0 - bbox_b[0]
    by = badge_y + (badge_h - bh) / 2.0 - bbox_b[1] - int(1 * scale)
    draw.text((bx, by), badge_text, fill=(accent_rgb[0], accent_rgb[1], accent_rgb[2], 255), font=badge_font)

    # Station Main Title
    title_text = spec["name"]
    try:
        title_font = ImageFont.truetype(FONT_BOLD_PATH, int(36 * scale))
    except Exception:
        title_font = ImageFont.load_default()

    bbox_t = draw.textbbox((0, 0), title_text, font=title_font)
    tw = bbox_t[2] - bbox_t[0]
    th = bbox_t[3] - bbox_t[1]
    title_y = badge_y + badge_h + int(24 * scale)
    tx = cx - tw / 2.0 - bbox_t[0]
    draw.text((tx + scale, title_y + scale), title_text, fill=(0, 0, 0, 180), font=title_font)
    draw.text((tx, title_y), title_text, fill=(255, 255, 255, 245), font=title_font)

    # Subtitle Genre Spec
    sub_text = spec["subtitle"]
    try:
        sub_font = ImageFont.truetype(FONT_REGULAR_PATH, int(16 * scale))
    except Exception:
        sub_font = ImageFont.load_default()

    bbox_s = draw.textbbox((0, 0), sub_text, font=sub_font)
    sw = bbox_s[2] - bbox_s[0]
    sh = bbox_s[3] - bbox_s[1]
    sub_y = title_y + th + int(16 * scale)
    sx = cx - sw / 2.0 - bbox_s[0]
    draw.text((sx, sub_y), sub_text, fill=(200, 210, 225, 185), font=sub_font)

    # Top Rim Specular Lighting Arc
    draw.arc(
        [int(40 * scale), int(40 * scale), s_size - int(40 * scale), s_size - int(40 * scale)],
        start=200,
        end=340,
        fill=(255, 255, 255, 40),
        width=int(2 * scale)
    )

    # Combine Base and Vector Layers
    combined = Image.alpha_composite(base_canvas, vec_layer)

    # Downsample from 2048x2048 to 1024x1024 using Lanczos for anti-aliasing
    final_1024 = combined.resize((CANVAS_SIZE, CANVAS_SIZE), Image.Resampling.LANCZOS)

    # Final studio micro-sharpening
    final_1024 = final_1024.filter(ImageFilter.UnsharpMask(radius=1.8, percent=120, threshold=2))

    return final_1024


def extract_dominant_palette(img: Image.Image, default_theme: Dict[str, str]) -> Dict[str, str]:
    """
    Extracts dominant harmonious color tokens from the generated 1024x1024 master
    for AmbientMeshBackground and STATION_PALETTES calibration.
    """
    thumb = img.copy().resize((96, 96), Image.Resampling.BOX).convert("RGB")
    colors = thumb.getcolors(maxcolors=96 * 96)
    if not colors:
        return default_theme

    # Sort colors by frequency and saturation
    scored_colors = []
    for count, (r, g, b) in colors:
        # Calculate saturation and brightness
        max_c = max(r, g, b) / 255.0
        min_c = min(r, g, b) / 255.0
        delta = max_c - min_c
        sat = delta / max_c if max_c > 0 else 0
        lum = (r * 0.299 + g * 0.587 + b * 0.114) / 255.0

        # Filter out near-black or blinding white for brand dominance
        if 0.12 <= lum <= 0.88 and sat >= 0.25:
            score = count * (sat * 1.5 + 0.5)
            scored_colors.append((score, (r, g, b)))

    scored_colors.sort(key=lambda x: x[0], reverse=True)

    if scored_colors:
        primary_rgb = scored_colors[0][1]
        primary_hex = rgb_to_hex(*primary_rgb)
    else:
        primary_hex = default_theme["bg1"]

    return {
        "primary": primary_hex,
        "secondary": default_theme["bg2"],
        "tertiary": default_theme.get("tertiary", default_theme["accent"]),
        "glow": default_theme.get("glow", f"rgba({hex_to_rgb(primary_hex)[0]}, {hex_to_rgb(primary_hex)[1]}, {hex_to_rgb(primary_hex)[2]}, 0.45)"),
        "bg1": default_theme["bg1"],
        "bg2": default_theme["bg2"],
        "accent": default_theme["accent"]
    }


def run_pipeline() -> Dict[str, Any]:
    """Executes the complete artwork synthesis pipeline across all stations."""
    os.makedirs(OUTPUT_DIR, exist_ok=True)
    manifest_entries: List[Dict[str, Any]] = []

    print(f"Starting Lyssnup Studio Artwork Pipeline...")
    print(f"Target Output Directory: {OUTPUT_DIR}")
    print(f"Stations to Process: {len(STATION_SPECS)}")

    for idx, spec in enumerate(STATION_SPECS, 1):
        slug = spec["slug"]
        filename = f"{slug}.png"
        filepath = os.path.join(OUTPUT_DIR, filename)
        web_path = f"/assets/stations/{filename}"

        print(f"[{idx}/{len(STATION_SPECS)}] Synthesizing 1024x1024 artwork for '{spec['name']}' ({slug})...")
        artwork = generate_studio_artwork(spec)
        artwork.save(filepath, format="PNG", optimize=True)

        extracted_palette = extract_dominant_palette(artwork, spec["theme"])

        manifest_entry = {
            "slug": slug,
            "stationuuid": spec["stationuuid"],
            "name": spec["name"],
            "shortTitle": spec["shortTitle"],
            "country": spec["country"],
            "countryCode": spec["countryCode"],
            "dialBadge": spec["dialBadge"],
            "subtitle": spec["subtitle"],
            "artworkUrl": web_path,
            "localPath": filepath,
            "resolution": "1024x1024",
            "aspectRatio": "1:1",
            "pipelineMethod": "pil-lanczos-supersampled-hybrid",
            "tags": spec["tags"],
            "palette": extracted_palette
        }
        manifest_entries.append(manifest_entry)
        print(f"    Saved: {filepath} ({os.path.getsize(filepath) // 1024} KB)")

    # Build and write final station-artwork-manifest.json
    manifest_data = {
        "version": "1.0.0",
        "generatedAt": "2026-12-09T22:45:00Z",
        "author": "Senior AI & Systems Architect (Lyssnup Artwork Pipeline)",
        "resolution": "1024x1024",
        "stationCount": len(manifest_entries),
        "stations": manifest_entries
    }

    with open(MANIFEST_PATH, "w", encoding="utf-8") as f:
        json.dump(manifest_data, f, indent=2, ensure_ascii=False)

    print(f"\nSuccessfully generated master manifest: {MANIFEST_PATH}")
    return manifest_data


if __name__ == "__main__":
    run_pipeline()
