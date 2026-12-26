"""Gera o atlas de folhagem das copas (folhas, flores e agulhas em cachos) do Covenant.

Pedido do Rodrigo (2026-12-26): "algumas arvores estão peladas de folhas, outras as folhas
parecem um tufo de algodão... a gente vai precisar de muitas folhas, folhas no chão, folhas em
plantas, em arvores". O atlas não tem cor: a cor vem da textura do próprio modelo (Tripo) no
ponto onde o cacho nasce, então a mesma folha serve para jacarandá roxo, flamboyant vermelho
e carvalho verde. Tudo é desenhado aqui, sem foto nem banco de imagens.

Saída em apps/web/public/assets/game/textures/env/tex_env_folhagem_atlas.webp:
2048x2048, 4x4 células de 512, cada célula um cacho centrado (o meio da célula é o ponto
onde o cacho prende na copa). Canais:

- R: sombreado da peça (base escura, ponta clara, nervura, borda e as de trás mais escuras).
- G: sorteio por peça (0 a 1), para o shader variar o tom folha a folha.
- B: 255 na folha/pétala e 0 no raminho (o raminho sai marrom no shader).
- A: recorte.

Células: 0-1 folha larga, 2-3 folha de carvalho, 4-5 folha miúda composta (jacarandá,
flamboyant), 6-7 agulhas (pinheiro), 8-9 flor de cinco pétalas (cerejeira), 10-11 flor de
trombeta (ipê, jacarandá), 12-13 cacho pendente (glicínia), 14-15 flor de flamboyant.

Uso: python3 -I scripts/arvores/gerar_atlas_folhagem.py [pasta-de-saida]
O resultado é sempre o mesmo para a mesma semente.
"""

from __future__ import annotations

import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

SEED = 2612
CELL = 512
SUPER = 3
GRID = 4
SIZE = CELL * SUPER
OUT_NAME = "tex_env_folhagem_atlas.webp"
OUT_DEFAULT = Path(__file__).resolve().parents[2] / "apps/web/public/assets/game/textures/env"


class Layer:
    """Camadas da célula em ponto flutuante: sombreado, sorteio, folha/raminho e recorte."""

    def __init__(self):
        self.shade = np.zeros((SIZE, SIZE), dtype=np.float32)
        self.pick = np.zeros((SIZE, SIZE), dtype=np.float32)
        self.leaf = np.zeros((SIZE, SIZE), dtype=np.float32)
        self.alpha = np.zeros((SIZE, SIZE), dtype=np.float32)

    def stamp(self, piece, center, angle_deg, depth):
        """Cola uma peça (sombreado + recorte) girada, com o centro dela no ponto dado."""
        shade_img, alpha_img = piece
        rot_s = shade_img.rotate(angle_deg, resample=Image.BICUBIC, expand=True)
        rot_a = alpha_img.rotate(angle_deg, resample=Image.BICUBIC, expand=True)
        x0 = int(center[0] - rot_a.width / 2)
        y0 = int(center[1] - rot_a.height / 2)
        self._blend(np.asarray(rot_s, np.float32) / 255, np.asarray(rot_a, np.float32) / 255,
                    (x0, y0), depth)

    def _blend(self, shade, alpha, origin, depth):
        x0, y0 = origin
        h, w = alpha.shape
        sx0, sy0 = max(0, -x0), max(0, -y0)
        dx0, dy0 = max(0, x0), max(0, y0)
        dx1, dy1 = min(SIZE, x0 + w), min(SIZE, y0 + h)
        if dx1 <= dx0 or dy1 <= dy0:
            return
        a = alpha[sy0:sy0 + dy1 - dy0, sx0:sx0 + dx1 - dx0]
        s = shade[sy0:sy0 + dy1 - dy0, sx0:sx0 + dx1 - dx0] * (0.62 + 0.38 * depth[0])
        region = (slice(dy0, dy1), slice(dx0, dx1))
        self.shade[region] = self.shade[region] * (1 - a) + s * a
        self.pick[region] = self.pick[region] * (1 - a) + depth[1] * a
        self.leaf[region] = self.leaf[region] * (1 - a) + a
        self.alpha[region] = np.maximum(self.alpha[region], a)

    def stroke(self, points, width, tone):
        """Raminho: linha marrom (folha = 0 no canal B)."""
        mask = Image.new("L", (SIZE, SIZE), 0)
        draw = ImageDraw.Draw(mask)
        for i in range(len(points) - 1):
            w = max(2, int(width * (1.0 - 0.6 * i / len(points))))
            draw.line([points[i], points[i + 1]], fill=255, width=w)
        a = np.asarray(mask, np.float32) / 255
        self.shade = self.shade * (1 - a) + tone * a
        self.leaf = self.leaf * (1 - a)
        self.alpha = np.maximum(self.alpha, a)

    def image(self):
        rgba = np.dstack([self.shade, self.pick, self.leaf, self.alpha]) * 255
        return Image.fromarray(np.clip(rgba, 0, 255).astype(np.uint8), "RGBA")


def to_piece(shade, inside):
    """Peça pronta para colar: sombreado 0 a 1 e recorte booleano viram duas imagens L."""
    s = Image.fromarray(np.clip(shade * 255, 0, 255).astype(np.uint8), "L")
    a = Image.fromarray(np.where(inside, 255, 0).astype(np.uint8), "L")
    return s, a


def leaf_piece(rng, length, width, lobes=0, point=1.0):
    """Folha deitada no eixo y (base embaixo), com nervuras, borda e brilho; centro no meio."""
    h, w = int(length) + 6, int(width * 2) + 6
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float32)
    u = 1.0 - (ys - 3) / max(length, 1.0)
    v = (xs - w / 2.0) / max(width, 1.0)
    uc = np.clip(u, 0, 1)
    profile = np.maximum(np.sin(uc * math.pi), 0.0) ** (0.65 * point) * (0.85 + 0.15 * (1 - uc))
    if lobes:
        profile *= 0.7 + 0.3 * np.abs(np.sin(uc * lobes * math.pi + 0.35))
    inside = (np.abs(v) < profile) & (u > 0.0) & (u < 1.0)
    edge = np.clip(1.0 - np.abs(v) / np.maximum(profile, 1e-3), 0, 1)
    tone = 0.5 + 0.42 * uc + 0.1 * np.sign(v) * rng.uniform(-1, 1)
    tone -= 0.22 * (1.0 - edge) ** 4
    midrib = np.abs(xs - w / 2.0) < max(1.2, width * 0.05)
    veins = (np.abs(np.sin((uc * 6.0 - np.abs(v) * 1.8) * math.pi)) < 0.1) & (edge > 0.15)
    tone = np.where(midrib, tone + 0.18, tone)
    tone = np.where(veins & ~midrib, tone + 0.07, tone)
    sheen = np.clip(1.0 - np.abs(v - 0.3) * 2.4, 0, 1) * np.clip(uc * 1.4, 0, 1) * 0.1
    return to_piece(np.clip(tone + sheen, 0, 1), inside)


def petal_flower_piece(rng, radius, petals=5, notch=0.0):
    """Flor de frente com pétalas redondas, miolo escuro e riscos finos."""
    size = int(radius * 2.4)
    ys, xs = np.mgrid[0:size, 0:size].astype(np.float32)
    dx, dy = xs - size / 2, ys - size / 2
    r = np.sqrt(dx * dx + dy * dy) / radius
    theta = np.arctan2(dy, dx) + rng.uniform(0, math.pi)
    lobe = np.abs(np.cos(theta * petals / 2.0))
    outline = (0.45 + 0.55 * lobe ** 0.6) * (1.0 - notch * np.exp(-((lobe - 1) ** 2) * 400))
    inside = r < outline
    tone = 0.62 + 0.38 * np.clip(r / np.maximum(outline, 1e-3), 0, 1) ** 0.7
    tone = np.where(r < 0.2, 0.35, tone)
    lines = (np.abs(np.sin(theta * petals)) < 0.08) & (r < 0.55) & (r > 0.2)
    tone = np.where(lines, tone - 0.12, tone)
    return to_piece(tone * rng.normal(1.0, 0.02, size=r.shape), inside)


def trumpet_piece(rng, length):
    """Flor de trombeta de lado (ipê, jacarandá): tubo que abre em lobos."""
    width = length * 0.45
    h, w = int(length) + 6, int(width * 2) + 6
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float32)
    u = 1.0 - (ys - 3) / max(length, 1.0)
    v = (xs - w / 2.0) / max(width, 1.0)
    tube = 0.13 + 0.35 * np.clip(u / 0.6, 0, 1) ** 1.6
    bell = 0.48 + 0.52 * np.sqrt(np.clip((u - 0.6) / 0.3, 0, 1))
    mouth = np.where(u > 0.6, bell, tube)
    lip = 1.0 - 0.08 * (1.0 - np.cos(v * 2.5 * math.pi) ** 2)
    inside = (np.abs(v) < mouth) & (u > 0.0) & (u < lip)
    tone = 0.5 + 0.5 * np.clip(u * 1.2, 0, 1)
    round_ = 0.85 + 0.2 * np.sqrt(np.clip(1 - (v / np.maximum(mouth, 1e-3)) ** 2, 0, 1))
    return to_piece(tone * round_ * rng.normal(1, 0.02, size=u.shape), inside)


def spoon_petal_piece(rng, length):
    """Pétala de flamboyant: haste fina que abre numa colher crespa."""
    width = length * 0.42
    h, w = int(length) + 6, int(width * 2) + 6
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float32)
    u = 1.0 - (ys - 3) / max(length, 1.0)
    v = (xs - w / 2.0) / max(width, 1.0)
    claw = 0.08 + 0.9 * np.clip((u - 0.25) / 0.45, 0, 1) ** 0.8
    blade = np.where(u > 0.7, np.sqrt(np.clip(1 - ((u - 0.7) / 0.3) ** 2, 0, 1)), claw)
    frill = 1.0 + 0.06 * np.sin(v * 9.0 + rng.uniform(0, 6))
    inside = (np.abs(v) < blade * frill) & (u > 0.0) & (u < 1.0)
    tone = 0.55 + 0.45 * np.clip(u, 0, 1)
    streak = (np.abs(np.sin(v * 6.0)) < 0.1) & (u > 0.35)
    return to_piece(np.where(streak, tone - 0.1, tone), inside)


def needle_piece(rng, length):
    """Agulha de pinheiro: risco fino com ponta."""
    h, w = int(length) + 4, 11
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float32)
    u = 1.0 - ys / max(length, 1.0)
    inside = np.abs(xs - w / 2.0) < 3.2 * (1.0 - 0.6 * u) + 0.6
    tone = 0.45 + 0.5 * u
    return to_piece(tone * rng.normal(1, 0.03, size=u.shape), inside)


def curve(start, angle_deg, reach, bend, steps=10):
    """Linha que entorta aos poucos (ângulo 0 = para cima)."""
    pts = []
    for j in range(steps):
        f = j / (steps - 1)
        a = math.radians(angle_deg + bend * f)
        pts.append((start[0] + math.sin(a) * reach * f, start[1] - math.cos(a) * reach * f))
    return pts


def heading(points, i):
    a, b = points[max(i - 1, 0)], points[min(i, len(points) - 1)]
    return math.degrees(math.atan2(b[0] - a[0], -(b[1] - a[1])))


def stems(rng, count, reach):
    """Raminhos que saem de perto do meio da célula em todas as direções (cacho redondo)."""
    hub = (SIZE / 2 + rng.normal(0, SIZE * 0.02), SIZE / 2 + SIZE * 0.06)
    out = []
    for k in range(count):
        angle = -150 + 300 * (k + rng.uniform(0.2, 0.8)) / count
        out.append(curve(hub, angle, reach * rng.uniform(0.75, 1.0), rng.uniform(-30, 30)))
    return out


def scatter_on_stems(rng, layer, twigs, make_piece, spread):
    """Peças ao longo dos raminhos, de trás para a frente (as de trás mais escuras)."""
    spots = []
    for twig in twigs:
        for i in range(1, len(twig)):
            for side in (-1, 1):
                spots.append((rng.uniform(), twig, i, side))
        spots.append((rng.uniform(), twig, len(twig) - 1, 0))
    spots.sort(key=lambda spot: spot[0])
    for depth, twig, i, side in spots:
        piece = make_piece()
        angle = heading(twig, i) + side * rng.uniform(*spread)
        lift = piece[1].height * 0.42
        rad = math.radians(angle)
        center = (twig[i][0] + math.sin(rad) * lift, twig[i][1] - math.cos(rad) * lift)
        layer.stamp(piece, center, -angle, (depth, rng.uniform(0.05, 1.0)))


def leaf_cluster(rng, length, width, lobes=0):
    layer = Layer()
    twigs = stems(rng, 10, SIZE * 0.4)
    scatter_on_stems(rng, layer, twigs,
                     lambda: leaf_piece(rng, length * rng.uniform(0.75, 1.15),
                                        width * rng.uniform(0.85, 1.1), lobes),
                     (30, 70))
    return layer


def compound_cluster(rng):
    """Folha composta miúda (bipinada): eixos com dezenas de folíolos pequenos."""
    layer = Layer()
    twigs = stems(rng, 12, SIZE * 0.43)
    for twig in twigs:
        layer.stroke(twig[3:], SIZE * 0.004, 0.32)
    scatter_on_stems(rng, layer, twigs,
                     lambda: leaf_piece(rng, SIZE * rng.uniform(0.045, 0.06),
                                        SIZE * 0.012, point=0.7),
                     (55, 85))
    scatter_on_stems(rng, layer, twigs,
                     lambda: leaf_piece(rng, SIZE * rng.uniform(0.035, 0.05),
                                        SIZE * 0.01, point=0.7),
                     (40, 75))
    return layer


def needle_cluster(rng):
    layer = Layer()
    twigs = stems(rng, 9, SIZE * 0.4)
    for twig in twigs:
        layer.stroke(twig[2:], SIZE * 0.012, 0.28)
    for _ in range(5):
        scatter_on_stems(rng, layer, twigs,
                         lambda: needle_piece(rng, SIZE * rng.uniform(0.07, 0.1)), (20, 60))
    return layer


def blossom_cluster(rng, make_piece, leaves):
    """Bolo de flores com algumas folhas atrás (as flores ficam por cima)."""
    layer = Layer()
    twigs = stems(rng, 8, SIZE * 0.32)
    for twig in twigs:
        layer.stroke(twig[5:], SIZE * 0.006, 0.3)
    if leaves:
        scatter_on_stems(rng, layer, twigs[::2],
                         lambda: leaf_piece(rng, SIZE * 0.11, SIZE * 0.035), (35, 70))
    blooms = []
    for twig in twigs:
        tip = twig[-1]
        for _ in range(14):
            offset = (rng.normal(0, SIZE * 0.06), rng.normal(0, SIZE * 0.06))
            blooms.append((rng.uniform(), (tip[0] + offset[0], tip[1] + offset[1])))
    blooms.sort(key=lambda bloom: bloom[0])
    for depth, center in blooms:
        layer.stamp(make_piece(), center, rng.uniform(0, 360), (depth, rng.uniform(0.05, 1.0)))
    return layer


def raceme_cluster(rng):
    """Cacho pendente de glicínia: cones de florzinhas penduradas, largos em cima."""
    layer = Layer()
    for k in range(5):
        top = (SIZE * (0.2 + 0.15 * k) + rng.normal(0, SIZE * 0.02), SIZE * rng.uniform(0.12, 0.2))
        length = SIZE * rng.uniform(0.55, 0.72)
        axis = curve(top, 180 + rng.uniform(-10, 10), length, rng.uniform(-12, 12), 16)
        layer.stroke(axis[:4], SIZE * 0.006, 0.3)
        for i, point in enumerate(axis):
            girth = SIZE * 0.07 * (1.0 - i / len(axis)) + SIZE * 0.012
            for _ in range(6):
                center = (point[0] + rng.normal(0, girth * 0.5), point[1] + rng.normal(0, SIZE * 0.01))
                piece = petal_flower_piece(rng, SIZE * rng.uniform(0.016, 0.024), petals=4)
                layer.stamp(piece, center, rng.uniform(0, 360), (rng.uniform(), rng.uniform(0.05, 1.0)))
    return layer


def flamboyant_flower(rng):
    """Flor de flamboyant: cinco pétalas em colher e estames longos."""
    size = int(SIZE * 0.16)
    canvas_s = Image.new("L", (size, size), 0)
    canvas_a = Image.new("L", (size, size), 0)
    for k in range(5):
        shade_img, alpha_img = spoon_petal_piece(rng, size * 0.48)
        angle = k * 72 + rng.uniform(-12, 12)
        rot_s = shade_img.rotate(-angle, resample=Image.BICUBIC, expand=True)
        rot_a = alpha_img.rotate(-angle, resample=Image.BICUBIC, expand=True)
        rad = math.radians(angle)
        cx = size / 2 + math.sin(rad) * size * 0.2 - rot_a.width / 2
        cy = size / 2 - math.cos(rad) * size * 0.2 - rot_a.height / 2
        canvas_s.paste(rot_s, (int(cx), int(cy)), rot_a)
        canvas_a.paste(255, (int(cx), int(cy)), rot_a)
    draw_s, draw_a = ImageDraw.Draw(canvas_s), ImageDraw.Draw(canvas_a)
    for k in range(7):
        rad = math.radians(rng.uniform(-60, 60) + 180)
        end = (size / 2 + math.sin(rad) * size * 0.45, size / 2 - math.cos(rad) * size * 0.45)
        draw_s.line([(size / 2, size / 2), end], fill=110 + 15 * k % 60, width=2)
        draw_a.line([(size / 2, size / 2), end], fill=255, width=2)
    return canvas_s, canvas_a


def build_cells(rng):
    return [
        leaf_cluster(rng, SIZE * 0.13, SIZE * 0.04),
        leaf_cluster(rng, SIZE * 0.11, SIZE * 0.036),
        leaf_cluster(rng, SIZE * 0.13, SIZE * 0.05, lobes=7),
        leaf_cluster(rng, SIZE * 0.12, SIZE * 0.046, lobes=5),
        compound_cluster(rng),
        compound_cluster(rng),
        needle_cluster(rng),
        needle_cluster(rng),
        blossom_cluster(rng, lambda: petal_flower_piece(rng, SIZE * rng.uniform(0.035, 0.05), 5, 0.25), True),
        blossom_cluster(rng, lambda: petal_flower_piece(rng, SIZE * rng.uniform(0.03, 0.045), 5, 0.25), False),
        blossom_cluster(rng, lambda: trumpet_piece(rng, SIZE * rng.uniform(0.08, 0.1)), True),
        blossom_cluster(rng, lambda: trumpet_piece(rng, SIZE * rng.uniform(0.07, 0.09)), False),
        raceme_cluster(rng),
        raceme_cluster(rng),
        blossom_cluster(rng, lambda: flamboyant_flower(rng), True),
        blossom_cluster(rng, lambda: flamboyant_flower(rng), False),
    ]


def dilate(img, passes=20):
    """Espalha RGB para o fundo transparente: sem franja escura nos mipmaps."""
    arr = np.asarray(img).astype(np.float32)
    rgb = arr[..., :3].copy()
    known = arr[..., 3] > 8
    for _ in range(passes):
        acc = np.zeros_like(rgb)
        cnt = np.zeros(known.shape, dtype=np.float32)
        for shift in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            moved = np.roll(known, shift, axis=(0, 1))
            acc += np.roll(rgb, shift, axis=(0, 1)) * moved[..., None]
            cnt += moved
        grow = (~known) & (cnt > 0)
        rgb[grow] = acc[grow] / cnt[grow][..., None]
        known = known | grow
    rgb[~known] = rgb[known].mean(axis=0)
    return Image.fromarray(np.clip(np.dstack([rgb, arr[..., 3]]), 0, 255).astype(np.uint8), "RGBA")


def build_atlas(rng):
    atlas = Image.new("RGBA", (CELL * GRID, CELL * GRID), (0, 0, 0, 0))
    for index, layer in enumerate(build_cells(rng)):
        cell = layer.image().resize((CELL, CELL), Image.LANCZOS)
        atlas.paste(cell, ((index % GRID) * CELL, (index // GRID) * CELL))
    return dilate(atlas)


def main():
    out_dir = Path(sys.argv[1]) if len(sys.argv) > 1 else OUT_DEFAULT
    out_dir.mkdir(parents=True, exist_ok=True)
    build_atlas(np.random.default_rng(SEED)).save(
        out_dir / OUT_NAME, quality=90, alpha_quality=100, method=6
    )
    print(f"Atlas gravado em {out_dir / OUT_NAME}")


if __name__ == "__main__":
    main()
