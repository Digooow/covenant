"""Junta as fotos dos cartazes das plantas num atlas WebP e escreve o mapa para o jogo.

Uso: python3 pack-plant-card-atlas.py <pasta-das-fotos> <atlas.webp> <mapa.json> <arquivo>...
Cada planta ocupa três células de 128 px (frente, lado e de cima) com 4 px de margem transparente; a cor
das bordas é espalhada para fora da folha, para o mipmap não escurecer o contorno.
"""

import json
import sys

import numpy as np
from PIL import Image

TILE = 128
GUTTER = 4
COLS = 8
VIEWS = 3


def bleed(rgba, rounds=12):
    rgb = rgba[..., :3].astype(np.float32)
    known = rgba[..., 3] > 8
    for _ in range(rounds):
        total = np.zeros_like(rgb)
        count = np.zeros(known.shape, np.float32)
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            shifted_known = np.roll(known, (dy, dx), (0, 1))
            total += np.roll(rgb, (dy, dx), (0, 1)) * shifted_known[..., None]
            count += shifted_known
        grow = (~known) & (count > 0)
        rgb[grow] = total[grow] / count[grow][:, None]
        known = known | grow
    out = rgba.copy()
    out[..., :3] = rgb.clip(0, 255).astype(np.uint8)
    return out


def main(photo_dir, atlas_path, map_path, *names):
    frames = json.load(open(f'{photo_dir}/frames.json'))
    cells = len(names) * VIEWS
    rows = -(-cells // COLS)
    atlas = Image.new('RGBA', (COLS * TILE, rows * TILE), (0, 0, 0, 0))
    cards = {}
    for index, name in enumerate(names):
        views = []
        for view in range(VIEWS):
            cell = index * VIEWS + view
            col, row = cell % COLS, cell // COLS
            photo = Image.open(f'{photo_dir}/{name}_{view}.png').convert('RGBA')
            atlas.paste(photo, (col * TILE + GUTTER, row * TILE + GUTTER))
            views.append(cell)
        cards[name] = {'cells': views, 'halfRatio': round(frames[name]['halfM'] / frames[name]['heightM'], 4)}
    bled = Image.fromarray(bleed(np.array(atlas)))
    bled.save(atlas_path, 'WEBP', quality=92, method=6)
    data = {'tilePx': TILE, 'gutterPx': GUTTER, 'cols': COLS, 'rows': rows, 'cards': cards}
    json.dump(data, open(map_path, 'w'), indent=2)
    open(map_path, 'a').write('\n')


if __name__ == '__main__':
    main(*sys.argv[1:])
