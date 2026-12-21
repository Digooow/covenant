---
name: arte-prompts-ia
description: Use para montar prompts de geração de imagem (conceito, mood, ícones, UI, ambientes) que mantenham o estilo Atlas Vivo Estilizado, usando o bloco de estilo fixo, o bloco negativo e modelos de assunto, e registrando o prompt. IA é só conceito; nunca asset final.
---

# Prompts de IA — Trilha B (Assets In-Game Atlas)

> **Roteamento rápido:** se o pedido for **Key Art cinematográfica, background de site ou tela inicial fotorrealista AAA**, **NÃO** use esta skill — roteie imediatamente para `arte-keyart-aaa`.

Leia `docs/direcao-de-arte/privado/09-ia-generativa-prompts-e-travas-de-consistencia.md`.

## Procedimento

1. Defina o **assunto** (criatura/personagem/ícone/UI/ambiente) com o modelo da §4 do doc 09.
2. Monte: `BLOCO DE ESTILO (doc 09 §2, inalterado)` + `ASSUNTO` + `BLOCO NEGATIVO (doc 09 §3, inalterado)`. **Mude apenas o assunto** entre variações.
3. Anexe 1–2 imagens âncora de `docs/direcao-de-arte/privado/style-tiles/`.
4. Gere (subagente `image-generator` ou skill `gemini-api-cli`) e salve em `docs/direcao-de-arte/privado/conceitos/`.
5. Registre prompt completo, data e arquivo em `conceitos/registro.md`.
6. Revise com a rubrica do doc 09 §6 (Teste do Estranho, 3 traços, luz, contorno, sem texto).

## Regras

- **Nunca** use nomes de franquias, personagens ou artistas vivos no prompt; evite "estilo de X".
- Saída de IA **não** vai ao jogo: serve de referência para modelagem 3D (doc 06).
- Respeite a paleta ATLAS; o desvio residual é corrigido por quantização (`magick … -remap atlas-remap.png`) **ou** descartado.
