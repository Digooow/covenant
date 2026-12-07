---
trigger: model_decision
description: Aplique ao criar, alterar ou revisar qualquer visual do Covenant — roteando entre Trilha A (Key Art / Site / Tela Inicial AAA via arte-keyart-aaa) e Trilha B (Assets In-Game Atlas Vivo Estilizado via arte-direcao-atlas).
---

# Identidade visual do Covenant (2 Trilhas Oficiais)

Antes de produzir ou aprovar qualquer visual do **Covenant**, identifique a trilha correta (privado — nunca citar `docs/direcao-de-arte/privado/` em `README.md`/docs públicos, commits ou issues):

## Trilha A — Key Art, Background de Site e Tela Inicial AAA

- **Quando usar:** imagens promocionais, capas, hero de site e backgrounds cinematográficos em Alta Fantasia Mágica & Luminosa AAA 2026 (castelos de torres esguias com vilas vivas, céus limpos, montanhas nítidas, águas turquesa luminosas, flora vibrante e primeiro plano com propósito).
- **Skill obrigatória:** `arte-keyart-aaa` (consulta `ancoras-aaa/` + `biblioteca-elementos/` e passa por crítica obrigatória do agente `keyart-critic`).

## Trilha B — Assets In-Game ("Atlas Vivo Estilizado")

- **Quando usar:** criaturas, personagens, itens, ícones, texturas, sprites, molduras, HUD e modelos 3D do runtime.
- **Skill obrigatória:** `arte-direcao-atlas` + `arte-prompts-ia` (conceito) + `arte-portao-de-qualidade` (G0–G11):
  1. **Paleta única ATLAS** (`--game-*`): nenhuma cor nova, nada de `#000`/`#FFF`; sombra fria, luz quente alto-esquerda.
  2. **Silhueta + Regra 3-3-3** e quinas chanfradas a 45°; contorno `#16121c`; linha de 2 px na tela; escala inteira.
  3. **Fonte Única 3D:** sprite, retrato, ícone e moldura vêm do mesmo modelo/câmera/luz; IA só para conceito.
  4. **UI isolada em `--game-*`:** material tátil (ferro, latão, couro, pergaminho); sem glassmorphism.
  5. **Anti-IP:** nada derivado de franquias ou propriedade intelectual de terceiros; Teste do Estranho em toda criatura.
  6. **Portão G0–G11** antes de integrar; manifesto e licença para todo asset.

## Regra Comum Inegociável

- **Não substituir nem simplificar** visual existente em `apps/web/public/` sem aprovação explícita (Regra Zero de UI).
