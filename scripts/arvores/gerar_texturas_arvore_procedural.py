"""Gera as texturas das árvores procedurais (doc 36): folhas em cards, flores, folhas soltas,
folhas no chão e casca.

Tudo é desenhado aqui, sem foto nem banco de imagens, então a licença é do projeto.
Saída em apps/web/public/assets/game/textures/env/:

- tex_env_arvore-folhas_atlas.webp: 2048x2048, 4x4 células de 512 com fundo transparente.
  Linha 0: raminhos de carvalho (0, 1) e de ipê (2, 3). Linha 1: cachos de ipê-amarelo
  (4, 5) e de ipê-rosa (6, 7). Linha 2: folha solta de carvalho verde (8) e de outono (9),
  folíolo de ipê (10) e flor de ipê caída (11). Linha 3: folhas no chão de carvalho no
  outono (12), de carvalho no verão (13), de ipê com flores (14) e de ipê (15).
  O pé de cada raminho fica no meio da borda de baixo da célula.
- tex_env_arvore-casca_carvalho.webp e tex_env_arvore-casca_ipe.webp: 512x512, repetem nos
  dois eixos.

Uso: python3 -I scripts/arvores/gerar_texturas_arvore_procedural.py [pasta-de-saida]
O resultado é sempre o mesmo para a mesma semente.
"""

from __future__ import annotations

import colorsys
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

SEED = 2026
CELL = 512
SUPER = 3
ATLAS_GRID = 4
BARK_SIZE = 512
OUT_DEFAULT = (
    Path(__file__).resolve().parents[2] / "apps/web/public/assets/game/textures/env"
)

LEAF_BASE = {
    "carvalho": (0.25, 0.62, 0.46),
    "ipe": (0.27, 0.6, 0.5),
}
AUTUMN_HUES = (0.02, 0.05, 0.08, 0.11, 0.14)
YELLOW = ((255, 222, 40), (255, 186, 10), (176, 72, 18))
PINK = ((246, 150, 196), (222, 96, 160), (130, 40, 86))
TWIG_COLOR = (84, 62, 44)


def hsv(h, s, v):
    r, g, b = colorsys.hsv_to_rgb(h % 1.0, min(max(s, 0), 1), min(max(v, 0), 1))
    return (r * 255, g * 255, b * 255)


def leaf_color(rng, species, autumn=False):
    """Cor de uma folha: tom da espécie com variação de matiz, saturação e brilho."""
    h, s, v = LEAF_BASE[species]
    if autumn:
        h = AUTUMN_HUES[int(rng.integers(0, len(AUTUMN_HUES)))]
        s, v = 0.78, 0.72
    young = rng.uniform() < 0.18
    return hsv(
        h + rng.normal(0, 0.018) + (0.035 if young else 0),
        s + rng.normal(0, 0.08) - (0.1 if young else 0),
        v + rng.normal(0, 0.1) + (0.12 if young else 0),
    )


def rgba(rgb, inside):
    alpha = np.where(inside, 255, 0)
    return Image.fromarray(np.dstack([np.clip(rgb, 0, 255), alpha]).astype(np.uint8), "RGBA")


def leaf_sprite(rng, length, width, lobes, color):
    """Folha no próprio eixo (u da base à ponta), com nervuras, borda clara e brilho."""
    h = int(length) + 4
    w = int(width * 2) + 4
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float32)
    u = 1.0 - ys / max(length, 1.0)
    v = (xs - w / 2.0) / max(width, 1.0)
    profile = np.maximum(np.sin(np.clip(u, 0, 1) * math.pi), 0.0) ** 0.8
    profile *= 0.9 + 0.1 * np.clip(1.4 - u, 0, 1)
    if lobes:
        profile *= 0.74 + 0.26 * np.abs(np.sin(u * lobes * math.pi + 0.4))
    inside = (np.abs(v) < profile) & (u > 0.0) & (u < 1.0)
    edge = np.clip(1.0 - np.abs(v) / np.maximum(profile, 1e-3), 0, 1)
    tone = 0.72 + 0.3 * u + 0.12 * np.sign(v) * rng.uniform(-1, 1)
    tone += 0.22 * (1.0 - edge) ** 3
    midrib = np.abs(xs - w / 2.0) < max(1.0, width * 0.045)
    veins = np.abs(np.sin((u * 7.0 - np.abs(v) * 1.6) * math.pi)) < 0.09
    tone = np.where(midrib, tone * 1.22, tone)
    tone = np.where(veins & ~midrib, tone * 1.08, tone)
    sheen = np.clip(1.0 - np.abs(v - 0.35) * 2.5, 0, 1) * np.clip(u * 1.5, 0, 1) * 0.12
    tone = (tone + sheen) * rng.normal(1.0, 0.03, size=tone.shape)
    rgb = np.stack([np.full_like(tone, c) for c in color], axis=-1) * tone[..., None]
    return rgba(rgb, inside)


def trumpet_sprite(rng, length, colors):
    """Flor de ipê de lado: tubo que abre em lobos redondos, garganta com riscos finos."""
    light, mid, throat = (np.array(c, dtype=np.float32) for c in colors)
    width = length * 0.46
    h = int(length) + 4
    w = int(width * 2) + 4
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float32)
    u = 1.0 - ys / max(length, 1.0)
    v = (xs - w / 2.0) / max(width, 1.0)
    tube = 0.14 + 0.36 * np.clip(u / 0.62, 0, 1) ** 1.6
    bell = 0.5 + 0.5 * np.sqrt(np.clip((u - 0.62) / 0.3, 0, 1))
    mouth = np.where(u > 0.62, bell, tube)
    notch = 1.0 - 0.07 * (1.0 - np.cos(v * 2.5 * math.pi) ** 2)
    inside = (np.abs(v) < mouth) & (u > 0.0) & (u < notch)
    t = np.clip(u * 1.3, 0, 1)[..., None]
    rgb = mid * (1 - t) + light * t
    lines = (np.abs(np.sin(v * 7.0)) < 0.07) & (u > 0.5) & (u < 0.74)
    rgb = np.where(lines[..., None], throat * 0.35 + rgb * 0.65, rgb)
    roundness = 0.8 + 0.28 * np.sqrt(np.clip(1 - (v / np.maximum(mouth, 1e-3)) ** 2, 0, 1))
    shade = roundness * rng.normal(1, 0.025, size=u.shape)
    return rgba(rgb * shade[..., None], inside)


def front_flower_sprite(rng, radius, colors):
    """Flor de ipê de frente: cinco pétalas crespas e a garganta alaranjada com riscos."""
    light, mid, throat = (np.array(c, dtype=np.float32) for c in colors)
    size = int(radius * 2.4)
    ys, xs = np.mgrid[0:size, 0:size].astype(np.float32)
    dx, dy = xs - size / 2, ys - size / 2
    r = np.sqrt(dx * dx + dy * dy) / radius
    theta = np.arctan2(dy, dx) + rng.uniform(0, math.pi)
    petal = (0.58 + 0.42 * np.abs(np.cos(theta * 2.5)) ** 0.7) * (0.95 + 0.05 * np.sin(theta * 23))
    mix = np.clip(r / petal, 0, 1)[..., None]
    rgb = light * (1 - mix * 0.25) + mid * (mix * 0.25)
    rgb = np.where((r < 0.32)[..., None], throat * 0.5 + light * 0.5, rgb)
    lines = (np.abs(np.sin(theta * 5)) < 0.1) & (r < 0.6)
    rgb = np.where(lines[..., None], throat * 0.7 + rgb * 0.3, rgb)
    return rgba(rgb * rng.normal(1.0, 0.03, size=r.shape)[..., None], r < petal)


def paste_rotated(canvas, sprite, base_xy, angle_deg, shade=1.0):
    """Cola a peça girada com a base (meio da borda de baixo) no ponto dado."""
    if not math.isclose(shade, 1.0):
        arr = np.asarray(sprite).astype(np.float32)
        arr[..., :3] *= shade
        sprite = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGBA")
    rotated = sprite.rotate(angle_deg, resample=Image.BICUBIC, expand=True)
    half = sprite.size[1] / 2.0
    rad = math.radians(angle_deg)
    cx = base_xy[0] - half * math.sin(rad)
    cy = base_xy[1] - half * math.cos(rad)
    canvas.alpha_composite(rotated, (int(cx - rotated.width / 2), int(cy - rotated.height / 2)))


def polyline(start, angle_deg, reach, bend, steps=8):
    pts = []
    for j in range(steps):
        f = j / (steps - 1)
        a = math.radians(angle_deg + bend * f)
        pts.append((start[0] - math.sin(a) * reach * f, start[1] - math.cos(a) * reach * f))
    return pts


def draw_twig(canvas, pts, width):
    draw = ImageDraw.Draw(canvas)
    for i in range(len(pts) - 1):
        w = max(2, int(width * (1.0 - 0.7 * i / len(pts))))
        draw.line([pts[i], pts[i + 1]], fill=TWIG_COLOR + (255,), width=w)


def spray_twigs(rng, size):
    """Talo principal e raminhos laterais: a célula vira um galhinho aberto e irregular."""
    main = polyline(
        (size * 0.5, size * 0.99), rng.uniform(-8, 8), size * 0.78, rng.uniform(-25, 25), 14
    )
    twigs = [main]
    for k, t in enumerate((0.22, 0.36, 0.5, 0.63, 0.76)):
        start = main[int(t * (len(main) - 1))]
        side = -1 if k % 2 == 0 else 1
        reach = size * rng.uniform(0.2, 0.32) * (1.15 - 0.6 * t)
        twigs.append(polyline(start, side * rng.uniform(38, 62), reach, side * rng.uniform(5, 25)))
    return twigs


def place_leaf(rng, canvas, kind, base, pose):
    species, leaf_px, lobes = kind
    angle, shade = pose
    color = leaf_color(rng, species)
    if species == "carvalho":
        length = leaf_px * rng.uniform(0.8, 1.2)
        sprite = leaf_sprite(rng, length, length * 0.34, lobes, color)
        paste_rotated(canvas, sprite, base, angle, shade)
        return
    stalk = leaf_px * 0.3
    rad = math.radians(angle)
    tip = (base[0] - math.sin(rad) * stalk, base[1] - math.cos(rad) * stalk)
    for k in range(5):
        length = leaf_px * rng.uniform(0.6, 0.8) * (1.0 - 0.18 * abs(k - 2))
        spread = angle + (k - 2) * rng.uniform(24, 34)
        paste_rotated(canvas, leaf_sprite(rng, length, length * 0.25, 0, color), tip, spread, shade)


def leaf_spray(rng, species, leaf_px, lobes):
    """Raminho com folhas soltas e espaço entre elas; as de trás ficam mais escuras."""
    size = CELL * SUPER
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    spots = []
    for n, twig in enumerate(spray_twigs(rng, size)):
        draw_twig(canvas, twig, size * (0.014 if n == 0 else 0.007))
        for i in range(3 if n == 0 else 2, len(twig)):
            if rng.uniform() < 0.25:
                continue
            spots.extend((rng.uniform(), twig, i, side) for side in (-1, 1))
        spots.append((rng.uniform(), twig, len(twig) - 1, 0))
    spots.sort(key=lambda spot: spot[0])
    for depth, twig, i, side in spots:
        a, b = twig[max(i - 1, 0)], twig[i]
        along = math.degrees(math.atan2(-(b[0] - a[0]), -(b[1] - a[1])))
        pose = (along + side * rng.uniform(35, 80), 0.62 + 0.42 * depth)
        place_leaf(rng, canvas, (species, leaf_px, lobes), b, pose)
    return canvas


def flower_cluster_cell(rng, colors):
    """Cachos de flores de ipê na ponta do raminho, de lado e de frente."""
    size = CELL * SUPER
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    main = polyline((size * 0.5, size * 0.99), rng.uniform(-6, 6), size * 0.45, rng.uniform(-15, 15))
    draw_twig(canvas, main, size * 0.013)
    tip = main[-1]
    centers = [tip] + [
        (tip[0] + rng.normal(0, size * 0.13), tip[1] - abs(rng.normal(size * 0.1, size * 0.08)))
        for _ in range(2)
    ]
    blooms = []
    for cx, cy in centers:
        for _ in range(20):
            angle = rng.uniform(-160, 160)
            reach = size * rng.uniform(0.0, 0.05)
            rad = math.radians(angle)
            blooms.append((rng.uniform(), (cx - math.sin(rad) * reach, cy - math.cos(rad) * reach), angle))
    blooms.sort(key=lambda bloom: bloom[0])
    for depth, base, angle in blooms:
        shade = 0.72 + 0.32 * depth
        if rng.uniform() < 0.55:
            sprite = trumpet_sprite(rng, size * rng.uniform(0.1, 0.13), colors)
        else:
            sprite = front_flower_sprite(rng, size * rng.uniform(0.05, 0.065), colors)
        paste_rotated(canvas, sprite, base, angle, shade)
    return canvas


def single_cell(sprite_fn):
    size = CELL * SUPER
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    paste_rotated(canvas, sprite_fn(size), (size * 0.5, size * 0.92), 0)
    return canvas


def litter_cell(rng, pieces):
    """Folhas caídas deitadas: mais densas no meio, borda irregular."""
    size = CELL * SUPER
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    for _ in range(420):
        theta = rng.uniform(0, 2 * math.pi)
        radius = size * 0.38 * math.sqrt(rng.uniform()) * (0.85 + 0.15 * math.sin(theta * 3))
        base = (size / 2 + math.cos(theta) * radius, size / 2 + math.sin(theta) * radius)
        sprite = pieces[int(rng.integers(0, len(pieces)))](size)
        paste_rotated(canvas, sprite, base, rng.uniform(0, 360), rng.uniform(0.55, 1.0))
    return canvas


def leaf_maker(rng, species, autumn, scale):
    lobes = 7 if species == "carvalho" else 0
    ratio = 0.34 if lobes else 0.25

    def make(size):
        color = leaf_color(rng, species, autumn)
        return leaf_sprite(rng, size * scale, size * scale * ratio, lobes, color)

    return make


def build_cells(rng):
    big = CELL * SUPER
    oak_green = leaf_maker(rng, "carvalho", False, 0.075)
    oak_autumn = leaf_maker(rng, "carvalho", True, 0.075)
    ipe_green = leaf_maker(rng, "ipe", False, 0.06)
    ipe_dry = leaf_maker(rng, "ipe", True, 0.06)

    def flower(size):
        return trumpet_sprite(rng, size * 0.09, YELLOW)

    return [
        leaf_spray(rng, "carvalho", big * 0.1, 7),
        leaf_spray(rng, "carvalho", big * 0.09, 7),
        leaf_spray(rng, "ipe", big * 0.11, 0),
        leaf_spray(rng, "ipe", big * 0.1, 0),
        flower_cluster_cell(rng, YELLOW),
        flower_cluster_cell(rng, YELLOW),
        flower_cluster_cell(rng, PINK),
        flower_cluster_cell(rng, PINK),
        single_cell(leaf_maker(rng, "carvalho", False, 0.8)),
        single_cell(leaf_maker(rng, "carvalho", True, 0.8)),
        single_cell(leaf_maker(rng, "ipe", False, 0.8)),
        single_cell(lambda size: trumpet_sprite(rng, size * 0.8, YELLOW)),
        litter_cell(rng, [oak_autumn] * 4 + [oak_green]),
        litter_cell(rng, [oak_green] * 3 + [oak_autumn] * 2),
        litter_cell(rng, [flower] * 3 + [ipe_dry, ipe_green]),
        litter_cell(rng, [ipe_dry] * 2 + [ipe_green] * 3),
    ]


def build_atlas(rng):
    atlas = Image.new("RGBA", (CELL * ATLAS_GRID, CELL * ATLAS_GRID), (0, 0, 0, 0))
    for index, cell in enumerate(build_cells(rng)):
        small = cell.resize((CELL, CELL), Image.LANCZOS)
        atlas.paste(small, ((index % ATLAS_GRID) * CELL, (index // ATLAS_GRID) * CELL))
    return dilate_rgb(atlas)


def dilate_rgb(img, passes=24):
    """Espalha a cor das bordas no fundo transparente: sem franja escura nos mipmaps."""
    arr = np.asarray(img).astype(np.float32)
    rgb = arr[..., :3].copy()
    known = arr[..., 3] > 8
    for _ in range(passes):
        acc = np.zeros_like(rgb)
        cnt = np.zeros(known.shape, dtype=np.float32)
        for sy, sx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            shifted_known = np.roll(known, (sy, sx), axis=(0, 1))
            acc += np.roll(rgb, (sy, sx), axis=(0, 1)) * shifted_known[..., None]
            cnt += shifted_known
        grow = (~known) & (cnt > 0)
        rgb[grow] = acc[grow] / cnt[grow][..., None]
        known = known | grow
    rgb[~known] = rgb[known].mean(axis=0)
    out = np.dstack([rgb, arr[..., 3]])
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), "RGBA")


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
    fissure = np.abs(np.sin(math.pi * ridges * (xs + warp))) ** (0.35 + roughness)
    cross = periodic_noise(rng, size, (6, 10), 3)
    plates = np.clip(fissure * (0.85 + 0.15 * cross), 0, 1)
    grain = periodic_noise(rng, size, (24, 6), 2) * 0.08
    tone = np.clip(plates + grain, 0, 1)[..., None]
    rgb = np.array(dark, dtype=np.float32) * (1 - tone) + np.array(base, dtype=np.float32) * tone
    rgb *= rng.normal(1.0, 0.03, size=(size, size))[..., None]
    img = Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8), "RGB")
    return img.filter(ImageFilter.GaussianBlur(0.6))


def main():
    out_dir = Path(sys.argv[1]) if len(sys.argv) > 1 else OUT_DEFAULT
    out_dir.mkdir(parents=True, exist_ok=True)
    bark_rng = np.random.default_rng(SEED)
    bark_texture(bark_rng, (118, 100, 84), (44, 34, 28), 9, 0.25).save(
        out_dir / "tex_env_arvore-casca_carvalho.webp", quality=90, method=6
    )
    bark_texture(bark_rng, (150, 140, 124), (70, 62, 54), 14, 0.05).save(
        out_dir / "tex_env_arvore-casca_ipe.webp", quality=90, method=6
    )
    build_atlas(np.random.default_rng(SEED + 1)).save(
        out_dir / "tex_env_arvore-folhas_atlas.webp", quality=90, alpha_quality=100, method=6
    )
    print(f"Texturas gravadas em {out_dir}")


if __name__ == "__main__":
    main()
