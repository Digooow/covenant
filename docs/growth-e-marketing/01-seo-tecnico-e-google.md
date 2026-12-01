# 01 — SEO Técnico e Previews Sociais — Covenant Engine

> **Escopo:** tornar rotas públicas (`/`, `/inicio`, `/personagem`) rastreáveis e compartilháveis sem expor telas autenticadas (`/devkit`, `/mundo`, `/combate`).

## 1. Diretivas por Rota

| Rota | Visibilidade | Meta `robots` |
| :--- | :---: | :--- |
| `/` | Pública | `index,follow` |
| `/inicio` | Pública | `index,follow` |
| `/personagem` | Pública (Prévia 3D livre) | `index,follow` |
| `/devkit` | Privada (`authGuard`) | `noindex,nofollow` |
| `/mundo` | Privada (`authGuard`) | `noindex,nofollow` |
| `/combate` | Privada (`authGuard`) | `noindex,nofollow` |

## 2. Checklist de Entrega (`MEL-07`)

1. Publicar `robots.txt` e `sitemap.xml` em `apps/web/public/` listando apenas `/`, `/inicio` e `/personagem`.
2. Configurar serviço Angular para atualizar `<title>`, `<meta name="description">`, `og:*` e `twitter:*` sem scripts inline externos (mantendo CSP estrita em `apps/web/public/_headers`).
3. Validar Search Console e previews Open Graph após vincular o domínio definitivo de produção.
