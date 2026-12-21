---
name: arte-portao-de-qualidade
description: Use para revisar e aprovar/reprovar qualquer asset visual (sprite, modelo, ícone, UI, criatura, personagem) contra o Portão de Arte G0–G11 do jogo, rodando o verificador de paleta e produzindo o Relatório de Portão. Aciona também após gerar ou importar assets.
---

# Portão de Arte (G0–G11)

Leia `docs/direcao-de-arte/privado/10-portao-de-arte-checklists-nomes-e-licencas.md`.

## Procedimento

1. Identifique a categoria e leia o checklist específico: criatura (doc 04 §7), personagem (doc 05 §9), UI (doc 07 §8), textura/VFX (doc 08 §6).
2. **G2 automático (PNGs):** `node docs/direcao-de-arte/privado/tools/verificar-paleta-png.mjs <arquivo|pasta>` (sprites pixelados: sem `--permitir-alfa`; ícones/retratos suaves: com).
3. Confira G1, G3–G5 inspecionando o asset (descreva evidências: silhueta, luz, contorno, proporção/classe).
4. G6: tris, draw calls, tamanho `.glb`, 128 px/m. G7: nome (`prefixo_grupo_nome_variante_tamanho`), manifesto, licença, créditos.
5. G8: anti-IP/anti-clone. G9: **captura lado a lado** com o Hero Set (se faltar, marque ❌ ou "pendente — exige captura").
6. G10: contraste e forma além da cor. G11: console/rede/FPS no motor.
7. Emita o **Relatório de Portão** (modelo no doc 10 §2). **Qualquer ❌ = reprovado**, citando a lei violada (L1–L7).

## Regras

- Seja específico: *qual* pixel/cor/medida falhou e como corrigir.
- Não aprove por "ficou bonito": o critério é consistência com o Hero Set.
- Se um problema passou despercebido antes, proponha o teste/verificador que o pegaria (e registre em DA-nn).
- Este skill é **somente revisão**: não edite assets nem a paleta.
