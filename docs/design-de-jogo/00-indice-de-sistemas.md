# Índice de Sistemas do Jogo

> Atualizado: 2026-12-25. Cada sistema tem um GDD próprio nesta pasta, escrito com a skill `jogo-design-sistema`. Quando um GDD e outro documento do repositório discordarem sobre **como o jogo funciona**, vale o GDD; o resto do repositório deve ser corrigido.

| Sistema | Camada | Prioridade | Depende de | Status | Doc |
| :--- | :--- | :---: | :--- | :--- | :--- |
| Loop principal do jogo | Núcleo | P0 | — | Em design | [loop-principal.md](loop-principal.md) |
| Combate em tempo real no mundo | Gameplay | P1 | Loop principal, Personagem, Mundo sincronizado | Em design (plano pronto) | [combate-em-tempo-real.md](combate-em-tempo-real.md) |
| Relevo, biomas e estruturas | Mundo | Alta | — | Em design | [catalogo-de-relevo-e-estruturas.md](catalogo-de-relevo-e-estruturas.md) |
| Escala real da natureza | Mundo | Alta | Relevo e biomas | Parcial (árvores 0,5–100 m implementadas; falta resto do `MEL-44`) | [escala-real-da-natureza.md](escala-real-da-natureza.md) |
| Biomas e ecologia | Mundo | Alta | Escala, Relevo | Aprovado (código pendente) | [biomas-e-ecologia.md](biomas-e-ecologia.md) |
| Coerência bioma, relevo, clima e mares | Mundo | Alta | Biomas, Relevo, Estações | Parcial (planeta `200×200 km`, tectônica e fundo do mar `300 m` entregues) | [coerencia-bioma-relevo-clima.md](coerencia-bioma-relevo-clima.md) |
| Gerador procedural do mundo | Mundo | Alta | Biomas e ecologia, Escala | Parcial (`MEL-45` tectônica/planeta `200×200 km` e `MEL-73` fundo do mar entregues; falta hidrologia/rios/lagos) | [gerador-procedural-do-mundo.md](gerador-procedural-do-mundo.md) |
| Raridade e qualidade | Economia e Mundo | Alta | Gerador, Combate em tempo real | Aprovado (código pendente) | [raridade-e-qualidade.md](raridade-e-qualidade.md) |
| Lifeskills e coleta | Gameplay | P1 | Raridade, Gerador, Personagem e progressão | Aprovado (código pendente) | [lifeskills-e-coleta.md](lifeskills-e-coleta.md) |
| Mundo vivo: incoerências, impacto e backend | Mundo, Economia | Alta | Todos acima | Aprovado (código pendente) | [mundo-vivo-impacto-e-backend.md](mundo-vivo-impacto-e-backend.md) |
| Itens e inventário | Economia | P1 | Raridade, Personagem | Em implementação (`MEL-46` parte 1: regras, tabelas, leitura e HUD) | [itens-e-inventario.md](itens-e-inventario.md) |
| Criação e receitas | Economia | P1 | Itens e inventário, Lifeskills, Raridade | Em implementação (`MEL-46` parte 2 + `MEL-74` concluídos no backend; falta UI) | [criacao-e-receitas.md](criacao-e-receitas.md) |
| Vento | Mundo | P1 | Biomas e ecologia, Escala | Em implementação | [vento.md](vento.md) |
| Estações e duração real do tempo | Mundo | Alta | Céu e clima reais, Biomas e ecologia | Implementado (`worldSeasonAt`, clima 30 dias e tom das plantas) | [estacoes-e-duracao-real.md](estacoes-e-duracao-real.md) |
| Céu e clima reais | Mundo | P1 | Vento, Gerador, Biomas e ecologia | Em implementação (`MEL-75` concluído; ajustes em **`MEL-76`–`MEL-78`** e **`MEL-80`**) | [ceu-e-clima-real.md](ceu-e-clima-real.md) |
| Colisão e física do mundo | Mundo e Gameplay | P1 | Gerador, Escala, Vento, Combate em tempo real | Em implementação | [colisao-e-fisica.md](colisao-e-fisica.md) |
