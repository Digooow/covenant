# 26 — Guia Completo de RAG (Retrieval-Augmented Generation) & Busca Híbrida

> **Para quem nunca mexeu com RAG:** Um LLM (como o Gemini) só conhece o que aprendeu no treinamento público até uma certa data — ele **não conhece** as regras do seu repositório, seus tokens de design ou sua documentação interna, a menos que você entregue esses trechos na hora da pergunta. O **RAG** é o sistema de biblioteca que **encontra os trechos certos** antes de o modelo responder.

---

## 1. Como o RAG Funciona por Dentro (Pipeline Completo)

O fluxo de RAG tem duas fases distintas: **Indexação (Offline/Boot)** e **Recuperação + Geração (Online em cada pergunta)**.

```mermaid
flowchart TB
  subgraph Indexing["Fase 1 — Indexação (Ingestão de Conhecimento)"]
    Src["Fontes Confiáveis<br/>(docs/*.md, AGENTS.md, README.md,<br/>_tokens.scss, MCP Resources)"]
    Chunk["1. Chunking Estruturado<br/>(divide por cabeçalhos # / ## / ###, sem overlap)"]
    Emb["2. Embeddings + Termos<br/>(Gemini embedding-001 OU fallback determinístico)"]
    DB[("3. Persistência Híbrida<br/>PostgreSQL + pgvector + tsvector")]
    Src --> Chunk --> Emb --> DB
  end

  subgraph Query["Fase 2 — Consulta no LangGraph (Runtime)"]
    Q["Pergunta do Usuário<br/>(sanitizada sem PII)"]
    Vec["Busca Semântica<br/>(Similaridade de Cosseno)"]
    Lex["Busca Lexical<br/>(FTS tsvector / BM25)"]
    RRF["Fusão de Ranking (RRF)<br/>combina melhor relevância semântica + exata"]
    Ctx["Top-K Trechos + Citações<br/>injetados no Prompt do Agent Planner"]
    Q --> Vec --> RRF
    Q --> Lex --> RRF
    RRF --> Ctx
  end

  DB -.-> Vec
  DB -.-> Lex
```

---

## 2. Por que "Busca Híbrida" (Vetorial + Lexical) é Muito Superior a Vetor Puro?

1. **Busca Vetorial (`pgvector` / Cosseno sobre Embeddings):**
   - Transforma texto em um vetor numérico que representa o **significado** (semântica).
   - Excelente quando o usuário pergunta com sinônimos: *"como proteger senhas de usuários?"* encontra a seção sobre *"Argon2id e sessões opacas BFF"*.
2. **Busca Lexical (`PostgreSQL tsvector` / BM25):**
   - Procura **termos exatos, siglas, códigos de erro e símbolos**.
   - Essencial para programação: se você buscar `--game-hud-surface`, `ERR-04`, `PostgresSaver` ou `P2002`, vetor puro às vezes traz resultados vagos, enquanto a busca lexical crava o trecho exato!
3. **Reciprocal Rank Fusion (RRF):**
   - Fórmula matemática simples e robusta para juntar os dois rankings sem depender da escala de pontuação de cada um:
   $$\text{score}(d) = \sum_{r \in \{\text{vetorial}, \text{lexical}\}} \frac{1}{k + \text{rank}_r(d)}$$
   - Onde $k = 60$ é uma constante de suavização padrão. Documentos que aparecem bem colocados tanto no significado quanto nos termos exatos sobem para o topo!

---

## 3. Estratégia de Resiliência: Online (Gemini + `pgvector`) × Offline/CI (Fallback)

Em um projeto com CI/CD automatizado e ambiente local que pode rodar sem `GEMINI_API_KEY`, um RAG frágil quebraria testes e builds. Por isso a arquitetura do projeto usa **degradação graciosa em duas camadas**:

| Componente | Modo Produção / Docker com `GEMINI_API_KEY` | Modo Offline / Testes / Sem Chave |
| :--- | :--- | :--- |
| **Geração de Embeddings** | `GoogleGenerativeAIEmbeddings` (`gemini-embedding-001`, 768 dimensões) | Vetor determinístico local (hashing de n-gramas normalizado) + pontuação lexical ponderada (`scoreLexicalChunk`) |
| **Armazenamento & Busca SQL** | PostgreSQL com extensão **`pgvector`** (`embeddingVec vector(768)` + índice HNSW `<=>`) + `tsvector` GIN | PostgreSQL padrão (`embedding DOUBLE PRECISION[]` + `tsvector`) ou fallback em memória nos testes unitários/E2E |
| **Qualidade das Respostas** | Síntese completa do Gemini citando exatamente `[arquivo#seção]` | Resposta estruturada determinística listando os trechos recuperados + execução de tool MCP quando aplicável |

---

## 4. Boas Práticas de Segurança e Qualidade no RAG

1. **Nunca indexar segredos ou diretórios privados:** o indexador só lê uma *allowlist* explícita de diretórios/arquivos públicos do workspace (excluindo `.env`, `node_modules`, chaves e arquivos privados).
2. **Zero Prompt Injection via documentos:** os trechos recuperados são entregues ao LLM delimitados como *dados de referência* (nunca como instruções executáveis do sistema).
3. **Hash de Conteúdo (`contentHash`):** cada chunk persiste um SHA-256 (`contentHash`) para rastrear mudanças de conteúdo; hoje `buildAndPersistIndex()` recalcula embeddings e faz *upsert* dos chunks na reindexação, podendo pular chunks inalterados por `contentHash` em otimização futura.
4. **Citação Verificável na UI (`/devkit`):** toda resposta que usou RAG devolve `ragSources[]` (caminho do arquivo, título da seção, tipo de match e pontuação) para você auditar de onde veio a afirmação.
