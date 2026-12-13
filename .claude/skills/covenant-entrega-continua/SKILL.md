---
name: covenant-entrega-continua
description: Use ao finalizar qualquer entrega de código, configuração, regra, skill ou documentação no Covenant para fechar o ciclo automaticamente com validação dos portões P0-CI, git commit atômico e git push (ou abertura/atualização de Pull Request em branch de feature), disparando o CI e o deploy sem esperar um segundo pedido do usuário.
---

# Entrega Contínua Automática (Commit + Push / Pull Request) — Covenant Engine

Skill obrigatória de encerramento de tarefas neste repositório. Garante que toda entrega concluída e aprovada nos portões `P0-CI` seja publicada automaticamente no GitHub para disparar CI e deploy (Azure Container Apps + Cloudflare Pages) sem exigir uma segunda rodada de espera do usuário.

## 1. Regra de Fechamento

- **Sempre publicar ao concluir:** toda tarefa que altere arquivos versionados do repositório deve terminar com `git commit` + `git push` (ou abertura/atualização de Pull Request quando executada em branch de feature), **sem perguntar antes** se pode subir.
- **Exceções legítimas (não dar push):**
  1. Consultas, diagnósticos ou perguntas que não modificaram arquivos.
  2. Pedido explícito do usuário para manter as alterações apenas locais (ex.: "não faça commit/push ainda").
  3. Qualquer falha nos portões `P0-CI` (`verify:commit`, `verify:push`, `audit:sonar`, `audit:ui`, `audit:boundaries` ou `audit:secrets`) — corrija antes de subir.
  4. Conflito com alterações pré-existentes não relacionadas no working tree — faça `git add` apenas dos arquivos da entrega atual ou reporte o conflito antes de misturar escopos.

## 2. Travas Inegociáveis de Segurança Git

- **Proibido** `--no-verify` em `git commit` ou `git push`. Os hooks `.githooks/pre-commit` e `.githooks/pre-push` devem executar integralmente.
- **Proibido** `git push --force` ou reescrita de histórico em `main`.
- **Proibido** incluir `.env`, credenciais, logs temporários, caches locais ou arquivos em `art-source/` no stage.

## 3. Procedimento Padrão de Encerramento

1. **Sincronizar documentação (`AGENTS.md §4`):** atualizar `README.md`, `docs/14-status-e-changelog-implementacao.md` e os guias em `docs/` impactados (além de `docs/00-fila-prioritaria-melhorias.md` quando um item da fila mudar de estado).
2. **Validar portões `P0-CI`:**
   - Executar `npm run verify:push` (execução paralela por ondas com cache por tree SHA limpo) e, quando `SONAR_TOKEN` estiver configurado no `.env`/shell, `npm run audit:sonar`.
   - Em alterações de UI, garantir validação visual em `1440×900` e `375×812` antes do push.
3. **Inspecionar o escopo:** rodar `git status -s` e `git diff --stat`, e adicionar apenas os arquivos da entrega com `git add <caminhos>`.
4. **Criar commit atômico:** usar Conventional Commits (`feat(...)`, `fix(...)`, `docs(...)`, `refactor(...)`, `chore(...)`, `test(...)`) com mensagem clara e objetiva.
5. **Subir ao GitHub (Push ou PR):**
   - **Na branch `main`:** verificar se o remoto avançou (`git fetch origin main`; usar `git pull --rebase origin main` se necessário e limpo) e executar `git push origin main`.
   - **Em branch de feature (`feat/*`, `fix/*`, `chore/*`, `claude/*`, etc.):** executar `git push -u origin <branch>` e abrir (ou confirmar já aberto) o Pull Request para `main` via `gh pr view` / `gh pr create --base main --fill`.
6. **Confirmar disparo de CI e Deploy:** executar `npm run audit:ci` para conferir os workflow runs gerados (`CI Verification`, `Docs & Agent Skills Gate`, `Cloud Deploy`) e informar na resposta final o **hash do commit**, a **branch/URL do PR** e o **status atual do CI/deploy**.
