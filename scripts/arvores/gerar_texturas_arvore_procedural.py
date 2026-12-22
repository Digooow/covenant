"""Gera as texturas das árvores procedurais (doc 36): folhas em cards e casca.

Tudo é desenhado aqui, sem foto nem banco de imagens, então a licença é do projeto.
Saída em apps/web/public/assets/game/textures/env/:

- tex_env_arvore-folhas_atlas.webp: 1024x1024, 2x2 células com fundo transparente
  (0 raminho de carvalho, 1 raminho de ipê, 2 flores de ipê-amarelo, 3 flores de ipê-rosa).
  O pé de cada raminho fica no meio da borda de baixo da célula.
- tex_env_arvore-casca_carvalho.webp e tex_env_arvore-casca_ipe.webp: 512x512, repetem nos
  dois eixos.

Uso: python3 -I scripts/arvores/gerar_texturas_arvore_procedural.py [pasta-de-saida]
O resultado é sempre o mesmo para a mesma semente.
"""

from __future__ import annotations

import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

SEED = 2026
CELL = 512
SUPER = 3
ATLAS_GRID = 2
BARK_SIZE = 512
OUT_DEFAULT = (
    Path(__file__).resolve().parents[2] / "apps/web/public/assets/game/textures/env"
)

LEAF_GREENS = {
    "carvalho": [(70, 104, 38), (86, 122, 44), (60, 92, 36), (98, 128, 52)],
    "ipe": [(64, 108, 42), (78, 124, 50), (56, 96, 40), (92, 136, 58)],
}
FLOWER_COLORS = {
    "amarelo": ((247, 206, 52), (226, 160, 24), (150, 70, 20)),
    "rosa": ((236, 128, 178), (204, 84, 146), (120, 40, 80)),
}
TWIG_COLOR = (88, 66, 46)


def leaf_sprite(rng, length, width, lobes, color, shade):
    """Folha desenhada no próprio eixo: u ao longo da nervura (0 base, 1 ponta)."""
    h = int(length) + 4
    w = int(width * 2) + 4
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float32)
    u = 1.0 - ys / max(length, 1.0)
    v = (xs - w / 2.0) / max(width, 1.0)
    profile = np.maximum(np.sin(np.clip(u, 0, 1) * math.pi), 0.0) ** 0.75
    if lobes:
        profile = profile * (0.78 + 0.22 * np.abs(np.sin(u * lobes * math.pi)))
    inside = (np.abs(v) < profile) & (u > 0) & (u < 1)
    edge = np.clip(1.0 - np.abs(v) / np.maximum(profile, 1e-3), 0, 1)
    tone = (0.78 + 0.28 * edge**0.6) * (0.86 + 0.2 * u) * shade
    vein = np.abs(xs - w / 2.0) < max(1.2, width * 0.05)
    tone = np.where(vein & inside, tone * 1.18, tone)
    side_veins = np.abs(np.sin((u * 9.0 + np.abs(v) * 2.2) * math.pi)) < 0.08
    tone = np.where(side_veins & inside & ~vein, tone * 1.07, tone)
    noise = rng.normal(1.0, 0.035, size=tone.shape)
    rgb = np.stack([np.full_like(tone, c) for c in color], axis=-1)
    rgb = np.clip(rgb * (tone * noise)[..., None], 0, 255)
    alpha = np.where(inside, 255, 0)
    return Image.fromarray(np.dstack([rgb, alpha]).astype(np.uint8), "RGBA")


def paste_rotated(canvas, sprite, base_xy, angle_deg):
    """Cola a folha girada com a base (meio da borda de baixo) no ponto dado."""
    rotated = sprite.rotate(angle_deg, resample=Image.BICUBIC, expand=True)
    bw, bh = sprite.size
    rad = math.radians(angle_deg)
    bx, by = 0.0, bh / 2.0
    rx = bx * math.cos(rad) + by * math.sin(rad)
    ry = -bx * math.sin(rad) + by * math.cos(rad)
    cx = base_xy[0] - rx
    cy = base_xy[1] - ry
    canvas.alpha_composite(
        rotated,
        (int(cx - rotated.width / 2), int(cy - rotated.height / 2)),
    )


def twig_points(rng, size, count):
    """Raminho saindo do meio de baixo, com curva leve, de 0 a 1 da altura útil."""
    bend = rng.uniform(-0.12, 0.12)
    pts = []
    for i in range(count):
        t = i / (count - 1)
        x = size * (0.5 + bend * t * t)
        y = size * (0.98 - 0.7 * t)
        pts.append((x, y))
    return pts


def draw_twig(canvas, pts, width):
    draw = ImageDraw.Draw(canvas)
    for i in range(len(pts) - 1):
        w = max(2, int(width * (1.0 - 0.7 * i / len(pts))))
        draw.line([pts[i], pts[i + 1]], fill=TWIG_COLOR + (255,), width=w)


def side_twigs(rng, pts, size):
    """Raminhos laterais saindo do talo principal: a célula vira um galhinho cheio."""
    twigs = [pts]
    for k, t in enumerate((0.28, 0.46, 0.62, 0.78)):
        i = int(t * (len(pts) - 1))
        side = -1 if k % 2 == 0 else 1
        angle = math.radians(side * rng.uniform(40, 58))
        reach = size * rng.uniform(0.26, 0.34) * (1.1 - 0.5 * t)
        start = pts[i]
        branch = []
        for j in range(8):
            f = j / 7
            branch.append(
                (
                    start[0] + math.sin(angle) * reach * f,
                    start[1] - math.cos(angle) * reach * f - reach * 0.15 * f * f,
                )
            )
        twigs.append(branch)
    return twigs


def leaf_spots(rng, twigs):
    spots = []
    for n, twig in enumerate(twigs):
        for i in range(1 if n else 3, len(twig)):
            t = i / (len(twig) - 1)
            for side in (-1, 1):
                spots.append((rng.uniform(0, 1), twig, i, t, side))
    spots.sort(key=lambda item: item[0])
    return spots


def twig_angle(twig, i):
    a = twig[max(i - 1, 0)]
    b = twig[min(i, len(twig) - 1)]
    return math.degrees(math.atan2(-(b[0] - a[0]), -(b[1] - a[1])))


def leaf_cell(rng, species):
    size = CELL * SUPER
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    pts = twig_points(rng, size, 14)
    twigs = side_twigs(rng, pts, size)
    for n, twig in enumerate(twigs):
        draw_twig(canvas, twig, size * (0.016 if n == 0 else 0.008))
    greens = LEAF_GREENS[species]
    for depth, twig, i, t, side in leaf_spots(rng, twigs):
        color = greens[int(rng.integers(0, len(greens)))]
        shade = 0.7 + 0.36 * depth
        angle = twig_angle(twig, i) + side * rng.uniform(40, 75)
        base = twig[i]
        if species == "carvalho":
            length = size * rng.uniform(0.11, 0.15) * (1.05 - 0.3 * t)
            sprite = leaf_sprite(rng, length, length * 0.32, 7, color, shade)
            paste_rotated(canvas, sprite, base, angle)
            continue
        stalk = size * 0.025
        tip = (
            base[0] - math.sin(math.radians(angle)) * stalk,
            base[1] - math.cos(math.radians(angle)) * stalk,
        )
        for k in range(5):
            spread = angle + (k - 2) * rng.uniform(26, 34)
            length = size * rng.uniform(0.075, 0.1) * (1.0 - 0.25 * abs(k - 2) / 2)
            sprite = leaf_sprite(rng, length, length * 0.26, 0, color, shade)
            paste_rotated(canvas, sprite, tip, spread)
    return canvas


def flower_sprite(rng, radius, colors):
    """Flor de ipê vista de frente: cinco pétalas onduladas e a garganta escura."""
    size = int(radius * 2.4)
    ys, xs = np.mgrid[0:size, 0:size].astype(np.float32)
    dx = xs - size / 2
    dy = ys - size / 2
    r = np.sqrt(dx * dx + dy * dy) / radius
    theta = np.arctan2(dy, dx) + rng.uniform(0, math.pi)
    petal = 0.62 + 0.38 * np.abs(np.cos(theta * 2.5))
    inside = r < petal
    light, mid, throat = (np.array(c, dtype=np.float32) for c in colors)
    mix = np.clip(r / petal, 0, 1)[..., None]
    rgb = light * (1 - mix * 0.3) + mid * (mix * 0.3)
    throat_mask = (r < 0.28)[..., None]
    lines = (np.abs(np.sin(theta * 5)) < 0.12) & (r < 0.55)
    rgb = np.where(throat_mask, throat * 0.6 + light * 0.4, rgb)
    rgb = np.where(lines[..., None], throat * 0.7 + rgb * 0.3, rgb)
    rgb = rgb * rng.normal(1.0, 0.04, size=r.shape)[..., None]
    alpha = np.where(inside, 255, 0)
    return Image.fromarray(np.dstack([np.clip(rgb, 0, 255), alpha]).astype(np.uint8), "RGBA")


def flower_cell(rng, colors):
    size = CELL * SUPER
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    pts = twig_points(rng, size, 10)
    draw_twig(canvas, pts[:6], size * 0.016)
    center = np.array((size * 0.5, size * 0.42))
    blooms = []
    for _ in range(46):
        offset = np.clip(rng.normal(0, size * 0.12, size=2), -size * 0.3, size * 0.3)
        offset[1] *= 0.85
        blooms.append((rng.uniform(0, 1), center + offset))
    blooms.sort(key=lambda item: item[0])
    for depth, pos in blooms:
        radius = size * rng.uniform(0.055, 0.075)
        shade = 0.75 + 0.3 * depth
        sprite = flower_sprite(rng, radius, tuple(tuple(c * shade for c in col) for col in colors))
        canvas.alpha_composite(sprite, (int(pos[0] - sprite.width / 2), int(pos[1] - sprite.height / 2)))
    return canvas


def dilate_rgb(img, passes=24):
    """Espalha a cor das bordas no fundo transparente: sem franja escura nos mipmaps."""
    arr = np.asarray(img).astype(np.float32)
    rgb = arr[..., :3].copy()
    alpha = arr[..., 3] > 8
    known = alpha.copy()
    for _ in range(passes):
        acc = np.zeros_like(rgb)
        cnt = np.zeros(known.shape, dtype=np.float32)
        for sy, sx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            shifted_known = np.roll(known, (sy, sx), axis=(0, 1))
            shifted_rgb = np.roll(rgb, (sy, sx), axis=(0, 1))
            acc += shifted_rgb * shifted_known[..., None]
            cnt += shifted_known
        grow = (~known) & (cnt > 0)
        rgb[grow] = acc[grow] / cnt[grow][..., None]
        known = known | grow
    rgb[~known] = rgb[known].mean(axis=0)
    out = np.dstack([rgb, arr[..., 3]])
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), "RGBA")


def build_atlas(rng):
    cells = [
        leaf_cell(rng, "carvalho"),
        leaf_cell(rng, "ipe"),
        flower_cell(rng, FLOWER_COLORS["amarelo"]),
        flower_cell(rng, FLOWER_COLORS["rosa"]),
    ]
    atlas = Image.new("RGBA", (CELL * ATLAS_GRID, CELL * ATLAS_GRID), (0, 0, 0, 0))
    for index, cell in enumerate(cells):
        small = cell.resize((CELL, CELL), Image.LANCZOS)
        atlas.paste(small, ((index % ATLAS_GRID) * CELL, (index // ATLAS_GRID) * CELL))
    return dilate_rgb(atlas)


def periodic_noise(rng, size, freqs, octaves):
    """Ruído que repete nas bordas: soma de senos com frequências inteiras."""
    ys, xs = np.mgrid[0:size, 0:size].astype(np.float32) / size
    total = np.zeros((size, size), dtype=np.float32)
    for octave in range(octaves):
        for _ in range(6):
            fx = int(rng.integers(1, freqs[0] + 1)) * (2**octave)
            fy = int(rng.integers(0, freqs[1] + 1)) * (2**octave)
            phase = rng.uniform(0, 2 * math.pi)
            total += np.sin(2 * math.pi * (fx * xs + fy * ys) + phase) / (2**octave)
    return total / np.abs(total).max()


def bark_texture(rng, base, dark, ridges, roughness):
    size = BARK_SIZE
    xs = np.mgrid[0:size, 0:size][1].astype(np.float32) / size
    warp = periodic_noise(rng, size, (3, 4), 3) * (0.55 / ridges)
    fissure = np.abs(np.sin(math.pi * ridges * (xs + warp)))
    fissure = fissure ** (0.35 + roughness)
    cross = periodic_noise(rng, size, (6, 10), 3)
    plates = np.clip(fissure * (0.85 + 0.15 * cross), 0, 1)
    grain = periodic_noise(rng, size, (24, 6), 2) * 0.08
    tone = np.clip(plates + grain, 0, 1)[..., None]
    base_c = np.array(base, dtype=np.float32)
    dark_c = np.array(dark, dtype=np.float32)
    rgb = dark_c * (1 - tone) + base_c * tone
    rgb *= rng.normal(1.0, 0.03, size=(size, size))[..., None]
    img = Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8), "RGB")
    return img.filter(ImageFilter.GaussianBlur(0.6))


def main():
    out_dir = Path(sys.argv[1]) if len(sys.argv) > 1 else OUT_DEFAULT
    out_dir.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(SEED)
    build_atlas(rng).save(
        out_dir / "tex_env_arvore-folhas_atlas.webp", quality=92, alpha_quality=100, method=6
    )
    bark_texture(rng, (118, 100, 84), (44, 34, 28), 9, 0.25).save(
        out_dir / "tex_env_arvore-casca_carvalho.webp", quality=90, method=6
    )
    bark_texture(rng, (150, 140, 124), (70, 62, 54), 14, 0.05).save(
        out_dir / "tex_env_arvore-casca_ipe.webp", quality=90, method=6
    )
    print(f"Texturas gravadas em {out_dir}")


if __name__ == "__main__":
    main()
