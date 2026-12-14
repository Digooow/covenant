# 01 — SEO Técnico e Previews Sociais — Covenant Engine

> **Escopo:** tornar rotas públicas (`/`, `/inicio`, `/personagem`) rastreáveis e compartilháveis sem expor telas autenticadas (`/devkit`, `/biblioteca`, `/mundo`, `/mundo/explorar`, `/admin`, `/combate`).

## 1. Diretivas por Rota

| Rota | Visibilidade | Meta `robots` |
| :--- | :---: | :--- |
| `/` | Pública | `index,follow` |
| `/inicio` | Pública | `index,follow` |
| `/personagem` | Pública (Prévia 3D livre) | `index,follow` |
| `/devkit` | Privada (`authGuard` + `devkitGuard`) | `noindex,nofollow` |
| `/biblioteca` | Privada (`authGuard`) | `noindex,nofollow` |
| `/mundo/explorar` | Privada (`authGuard`) | `noindex,nofollow` |
| `/admin` | Privada (`authGuard` + `adminGuard`) | `noindex,nofollow` |
| `/mundo` | Privada (`authGuard`) | `noindex,nofollow` |
| `/combate` | Privada (`authGuard`) | `noindex,nofollow` |

## 2. Checklist de Entrega (`MEL-07`)

1. [x] Publicar `robots.txt` e `sitemap.xml` em `apps/web/public/` listando apenas `/`, `/inicio` e `/personagem`.
2. [x] Configurar [`SeoMetaService`](../../apps/web/src/app/core/seo/seo-meta.service.ts) e meta tags em `index.html` para atualizar `<title>`, `<meta name="description">`, `robots`, `og:*`, `twitter:*` e `<link rel="canonical">` sem scripts inline externos (mantendo CSP estrita em `apps/web/public/_headers`).
3. [ ] Validar Search Console e previews Open Graph após vincular o domínio definitivo de produção.
