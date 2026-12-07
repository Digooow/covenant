---
name: arte-direcao-atlas
description: Use SEMPRE antes de criar, revisar ou integrar qualquer asset visual do jogo (criatura, personagem, item, ícone, textura, sprite, moldura, HUD, fonte, VFX) para manter uma única identidade visual "Atlas Vivo Estilizado". Aplica as 10 regras, a paleta ATLAS e roteia para as skills especializadas.
---

# Direção de Arte Atlas (mestra)

Fonte de verdade: `docs/direcao-de-arte/privado/` (privado, nunca citar em README/docs públicos). Leia o doc indicado **só** quando a tarefa tocar o tema.

## As 10 regras (resumo — detalhes nos docs)

1. **Silhueta primeiro** (preto sólido a 64 px reconhecível) — doc 01/03.
2. **Regra 3-3-3:** 3 valores · 3 traços marcantes · 3 segundos de leitura.
3. **Só a paleta ATLAS** (`paleta/atlas.json`, tokens `--game-*`). Zero cor nova, zero `#000`/`#FFF`. Sombra fria, luz quente.
4. **Luz única** alto-esquerda (key `#ffe5b4`), rim frio atrás-direita — doc 02 §4.
5. **Contorno** `#16121c`; "Linha Única" de 2 px na tela a 1080p; escala **inteira** — doc 03 §4.
6. **Quinas chanfradas 45°**; nunca `border-radius` de SaaS nem aresta viva de 90° na silhueta.
7. **Fonte Única 3D:** sprite, retrato, ícone e moldura são renders do mesmo modelo — doc 06.
8. **Fontes:** Fraunces (nomes/lore) · Inter (UI, `tabular-nums`) · JetBrains Mono (telemetria) — doc 07.
9. **Anti-IP:** zero elemento derivado de franquias; Teste do Estranho — doc 04 §7.
10. **Nada entra sem o Portão** G0–G11 — doc 10.

## Roteamento

| Tarefa | Skill / doc |
| :--- | :--- |
| Key Art / Site / Tela Inicial AAA (fotorrealismo) | `arte-keyart-aaa` (Trilha A, banco `ancoras-aaa/`) |
| Criatura/monstro/pet (in-game) | `arte-criar-criatura` (doc 04) |
| HUD, janela, botão, ícone, fonte (in-game) | `arte-ui-hud-game` (doc 07) |
| Prompt de conceito estilizado (in-game) | `arte-prompts-ia` (doc 09) |
| Revisar/aprovar asset (in-game) | `arte-portao-de-qualidade` (doc 10) |
| Personagem/roupa/arma (in-game) | doc 05 · Textura/item/VFX/animação: doc 08 |

## Procedimento

1. Confirme a categoria, a classe de tamanho (XS–Colossal) e o bioma/ofício.
2. Aplique as regras; peça apenas famílias/degraus da paleta (`--game-ramp-<família>-<1..4>`).
3. **Nunca** substitua ou simplifique silenciosamente um visual existente (Regra Zero de UI do repositório).
4. Antes de dar por pronto, rode o Portão (`arte-portao-de-qualidade`) e, para PNGs: `node docs/direcao-de-arte/privado/tools/verificar-paleta-png.mjs <alvo>`.
5. Registre mudanças de regra no log do doc 10 §6 — não edite cores à mão (use `tools/gerar-paleta.mjs`).

## Proibições

Glassmorphism, gradiente roxo→azul, emoji como ícone, fonte do sistema, texto < 12 px, branco/preto puro, cor como única diferença de estado, texturas fotográficas, qualquer asset de IA direto no jogo.
