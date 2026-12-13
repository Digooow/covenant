---
trigger: always_on
description: Garante fechamento automático de toda entrega concluída no Covenant com portões P0-CI verdes, git commit atômico e git push (ou Pull Request em branch de feature) para disparar CI e deploy sem espera extra.
---

# Entrega Contínua Automática (Commit + Push / PR)

Siga a skill [`covenant-entrega-continua`](../skills/covenant-entrega-continua/SKILL.md) ao encerrar qualquer tarefa que modifique arquivos versionados neste repositório:

1. **Nunca encerrar com trabalho concluído parado apenas no disco local** — salvo pedido explícito do usuário para não commitar/pushar ou bloqueio real de portão `P0-CI`.
2. **Validar antes de subir (`P0-CI`):** execute `npm run verify:push` (e `npm run audit:sonar` quando `SONAR_TOKEN` estiver disponível), sincronizando `README.md` e `docs/` no mesmo ciclo. Proibido `--no-verify` e `--force` em `main`.
3. **Publicar automaticamente:** faça `git add` apenas dos arquivos da entrega, crie um commit atômico (Conventional Commits) e publique:
   - em `main`: `git push origin main` (após `git fetch`/`pull --rebase` limpo, se o remoto avançou);
   - em branch de feature: `git push -u origin <branch>` + abrir/atualizar Pull Request contra `main` (`gh pr create --base main --fill`).
4. **Reportar evidência de deploy:** rode `npm run audit:ci` e informe o hash do commit, branch/PR e status dos runs de CI e deploy na resposta final.
