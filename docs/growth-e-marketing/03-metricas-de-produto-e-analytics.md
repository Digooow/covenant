# 03 — Métricas de Produto e Analytics — Covenant Engine

> **Objetivo:** medir ativação e retenção do **Covenant Engine** em conformidade com LGPD (`REQ-SEC-18`), sem PII em labels de métricas ou eventos.

## 1. Funil AARRR

| Etapa | Sinal Principal | Rota / Evento |
| :--- | :--- | :--- |
| **Aquisição** | Visitantes únicos e origem de tráfego | `/` e `/inicio` |
| **Ativação** | Experimentação real no Estúdio 3D | `/personagem` (criação de rascunho / prática de skill) |
| **Conversão** | Contas criadas (`Account`) e e-mail verificado | `POST /api/v1/auth/register` -> `POST /api/v1/auth/verify-email` (modal de conta) |
| **Retenção** | Retorno recorrente, alocação de atributos e uso do `/devkit` | `covenant_auth_sync`, `/api/v1/characters`, `/api/v1/devkit-agent/runs` |

## 2. Métricas de Negócio Implementadas (`MEL-08` — Concluído)

- `business_account_registrations_total` (`method=password|google`)
- `business_account_logins_total` (`method=password|google|passkey`, `mfa=true|false`)
- `business_character_created_total` (`origin`)
- `business_devkit_runs_total` (`status=COMPLETED|AWAITING_APPROVAL|REJECTED|FAILED`, status da thread)
- `world.perf.fps_avg` / `world.perf.frame_p99` (`POST /api/v1/telemetry/world-perf`, `MEL-27`)
