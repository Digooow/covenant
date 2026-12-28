#!/usr/bin/env python3
"""Desenha o capinzal visto de cima que o terreno e a grama leem de longe.

R guarda o claro e escuro das folhas; G e B, para que lado cada tufo se inclina, para o
sol acender um lado e escurecer o outro (`world-meadow-top.ts`). Repete sem emenda e a
semente é fixa, então rodar de novo dá o mesmo arquivo.

Uso: python3 scripts/arvores/gerar_textura_campo_de_cima.py [saida.webp]
"""

import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

SAIDA = (
    Path(__file__).resolve().parents[2]
    / "apps/web/public/assets/game/textures/campo/tex_campo_de-cima.webp"
)
SEMENTE = 20261228
LADO_PX = 512
AMOSTRAS = 4
LADO_M = 20.0
PX_POR_M = LADO_PX * AMOSTRAS / LADO_M
VENTO_RAD = 0.9
TRECHOS = 3
# Espaço entre tufos (m), comprimento da folha (m) e folhas por tufo, do miúdo ao alto.
CAMADAS = ((0.34, 0.34, 8), (0.46, 0.46, 12), (0.8, 0.62, 15))


class Campo:
    """Folhas desenhadas em duas imagens: o tom e a altura."""

    def __init__(self) -> None:
        lado = LADO_PX * AMOSTRAS
        self.rng = np.random.default_rng(SEMENTE)
        self.tom = Image.new("F", (lado, lado), 0.16)
        self.altura = Image.new("F", (lado, lado), 0.0)
        self.traco_tom = ImageDraw.Draw(self.tom)
        self.traco_altura = ImageDraw.Draw(self.altura)

    def pontos(self, passo: float) -> np.ndarray:
        """Um tufo por célula, fora do centro e em ordem sorteada."""
        n = int(LADO_M / passo)
        grade = np.stack(np.meshgrid(np.arange(n), np.arange(n)), -1).reshape(-1, 2)
        soltos = (grade + self.rng.uniform(0, 1, (n * n, 2))) * LADO_M / n
        return soltos[self.rng.permutation(len(soltos))]

    def risca(self, inicio: tuple, fim: tuple, tom: float, altura: float, px: int) -> None:
        """Um trecho da folha, repetido nas bordas para a textura emendar."""
        voltas = (-LADO_M, 0, LADO_M)
        for ox in (v for v in voltas if -1 < inicio[0] + v < LADO_M + 1):
            for oy in (v for v in voltas if -1 < inicio[1] + v < LADO_M + 1):
                linha = [((x + ox) * PX_POR_M, (y + oy) * PX_POR_M) for x, y in (inicio, fim)]
                self.traco_tom.line(linha, fill=tom, width=px)
                self.traco_altura.line(linha, fill=altura, width=px)

    def folha(self, pe: tuple, rumo: float, medidas: tuple, tom: float, altura: float) -> None:
        """Curva em três trechos que afina: pé escuro e ponta clara."""
        comprimento, largura = medidas
        pontos = [pe]
        for _ in range(TRECHOS):
            rumo += self.rng.normal(0, 0.22)
            x, y = pontos[-1]
            passo = comprimento / TRECHOS
            pontos.append((x + np.cos(rumo) * passo, y + np.sin(rumo) * passo))
        for k in range(TRECHOS):
            t = (k + 0.5) / TRECHOS
            px = max(1, int(largura * (1.15 - 0.85 * t) * PX_POR_M))
            claro = float(tom * (0.42 + 0.75 * t))
            self.risca(pontos[k], pontos[k + 1], claro, float(altura * (1 - 0.45 * t)), px)

    def tufo(self, pe: tuple, comprimento: float, folhas: int) -> None:
        """Folhas em volta do pé, puxadas para o lado do vento."""
        rng = self.rng
        porte = rng.uniform(0.7, 1.3)
        tom = np.clip(rng.normal(0.74, 0.13), 0.4, 1.0)
        altura = porte * (comprimento / 0.46)
        for _ in range(folhas):
            solto = rng.uniform(0, 2 * np.pi)
            rumo = np.arctan2(
                np.sin(solto) + 0.45 * np.sin(VENTO_RAD),
                np.cos(solto) + 0.45 * np.cos(VENTO_RAD),
            )
            medidas = (
                comprimento * porte * rng.uniform(0.7, 1.15),
                0.035 * porte * rng.uniform(0.8, 1.5),
            )
            self.folha(pe, rumo, medidas, tom * rng.uniform(0.85, 1.12), altura)

    def desenha(self) -> None:
        for passo, comprimento, folhas in CAMADAS:
            for x, y in self.pontos(passo):
                self.tufo((x, y), comprimento, folhas)


def reduz(imagem: Image.Image) -> np.ndarray:
    return np.asarray(imagem).reshape(LADO_PX, AMOSTRAS, LADO_PX, AMOSTRAS).mean((1, 3))


def borra(valores: np.ndarray, raio: float) -> np.ndarray:
    """Desfoque que dá a volta na borda, para não criar emenda."""
    freq = np.fft.fftfreq(LADO_PX)
    peso = np.exp(-2 * np.pi**2 * raio * raio * (freq[:, None] ** 2 + freq[None] ** 2))
    return np.fft.ifft2(np.fft.fft2(valores) * peso).real


def gera() -> np.ndarray:
    campo = Campo()
    campo.desenha()
    tom, altura = reduz(campo.tom), reduz(campo.altura)
    moitas = borra(campo.rng.normal(size=(LADO_PX, LADO_PX)), 22)
    moitas /= moitas.std()
    altura = borra(altura, 1.6) + borra(altura, 5) * 2.2 + moitas * 0.10
    dx = np.roll(altura, -1, 1) - np.roll(altura, 1, 1)
    dy = np.roll(altura, -1, 0) - np.roll(altura, 1, 0)
    escala = np.percentile(np.hypot(dx, dy), 96)
    tom = tom * 0.8 + (borra(altura, 2) - borra(altura, 9)) * 0.18 + moitas * 0.018
    tom = (tom - tom.mean()) / tom.std()
    canais = (0.5 + tom * 0.17, 0.5 - dx / escala * 0.42, 0.5 - dy / escala * 0.42)
    return (np.clip(np.stack(canais, -1), 0, 1) * 255 + 0.5).astype("uint8")


if __name__ == "__main__":
    destino = Path(sys.argv[1]) if len(sys.argv) > 1 else SAIDA
    Image.fromarray(gera()).save(destino, quality=88, method=6)
