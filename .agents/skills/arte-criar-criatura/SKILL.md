---
name: arte-criar-criatura
description: Use ao conceber, descrever, modelar ou revisar monstros, fauna, pets, montarias e chefes do jogo. Garante família anatômica, tier de ameaça, 3 traços, acento de cor e anti-clone, produzindo a ficha de criatura.
---

# Criar criatura (Atlas)

Leia `docs/direcao-de-arte/privado/04-bestiario-sistema-de-criaturas.md` e `03-formas-silhuetas-proporcoes-e-contorno.md`.

## Passos

1. **Ecologia:** bioma, dieta, função (Doc 08 §6: monstros nunca dropam moedas; valem pelos materiais).
2. **Família** (quadrúpede, bípede, alado, rastejante, aquático, articulado, amorfo, mineral) → rig e animações compartilhados; sockets `Head/Back/Tail/Mouth`.
3. **Tier T0–T4** → forma dominante (T0 círculo · T2 triângulo · T3–T4 silhueta não padrão) e telégrafo.
4. **Mash-up** de 2–3 biologias improváveis (nunca "mais um dragão/lobo/aranha").
5. **3 traços** + **1 dominante / 1 interrupção**; máximo 1 elemento assimétrico.
6. **Cor:** 60% corpo (famílias do bioma) · 30% secundária · 10% acento no ponto de leitura (`ambar-3` fogo, `agua-3`, `madeira-3`, `linho-3`, `arcano-3`, `ouro-sagrado`). **Nunca** corpo inteiro na cor do elemento.
7. **Classe de tamanho** (célula de sprite) e orçamento de tris (T0–T2 ≤ 4.500/1.800; T3–T4 ≤ 12.000/4.000).
8. Preencha a **ficha YAML** (doc 04 §5) e rode o **anti-clone** (doc 04 §7).

## Saída obrigatória

Ficha YAML + 3 miniaturas de silhueta descritas + lista de animações mínimas + resultado do Teste do Estranho (pendente até 3 pessoas verem a silhueta).

## Anti-clone (reprova se verdadeiro)

Silhueta lembra criatura existente · fórmula "mascote cabeçudo + olhos grandes + elemento na cauda/orelha" · corpo todo na cor do elemento · deriva de sprites ou arte de terceiros · nome/`speciesKey` remetem a marca registrada.
