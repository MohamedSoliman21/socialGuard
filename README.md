# SocialGuard — Secure AI-Powered Multi-Tenant Social Media SaaS

SocialGuard is a production-quality, security-focused multi-tenant social media management platform engineered as an **Application Security Engineering** portfolio showcase. Built as a TypeScript **monorepo** with a dedicated **Express** backend API, **PostgreSQL + Drizzle ORM**, **Next.js** frontend, and standalone **Model Context Protocol (MCP)** AI server, it enforces strict package-level trust boundaries, multi-tenant isolation, server-enforced RBAC, OAuth 2.0/OIDC with PKCE, GraphQL hardening, and tamper-evident audit logging.

---

## Monorepo Architecture

```text
socialGuard/
├── apps/
│   ├── api/                 # @socialguard/api — Dedicated Express REST, OAuth 2.0/OIDC, GraphQL & MCP API (ONLY service with PostgreSQL access!)
│   ├── web/                 # @socialguard/web — Pure Next.js App Router frontend UI (ZERO DB deps; proxies /api/* to Express)
│   └── mcp-server/          # @socialguard/mcp-server — Standalone MCP SDK server (ZERO DB deps; calls Express API with scoped Bearer keys)
├── packages/
│   ├── shared/              # @socialguard/shared — Zod UUID schemas, RBAC matrix, OAuth scopes, prompt-injection & redaction engine
│   ├── security/            # @socialguard/security — Scrypt, AES-256-GCM, PKCE S256, HS256 JWT, CSRF, rate limiter, payload sanitizer
│   └── db/                  # @socialguard/db — PostgreSQL Drizzle ORM schema, migrations, TenantScope enforcer, RLS SQL & SHA-256 audit chain
├── security/                # Threat model, security architecture, RBAC, API security, AI/MCP security, VA & IR runbooks
├── scripts/                 # Deterministic multi-tenant PostgreSQL seed script
├── tests/                   # Vitest + Supertest multi-tenant IDOR, RBAC escalation, API & AI adversarial tests (real PostgreSQL)
├── e2e/                     # Playwright end-to-end tests (Express + PostgreSQL + Next.js)
├── .semgrep/                # Custom SAST rules enforcing zero DB imports in web/mcp & preventing raw SQL interpolation
└── .github/                 # GitHub Actions security pipeline (Semgrep, Gitleaks, Vitest, Playwright) & Dependabot
```

---

## Key Security Engineering Highlights

- **Strict Package-Level Trust Boundaries**: Only `@socialguard/api` depends on `@socialguard/db` and holds `DATABASE_URL` and cryptographic secrets. Both `@socialguard/web` and `@socialguard/mcp-server` have **zero** PostgreSQL drivers or credentials (enforced via automated tests and Semgrep SAST).
- **PostgreSQL Multi-Tenant Isolation & Anti-IDOR**: Every tenant-owned table enforces foreign keys and indexed `organization_id` UUID predicates through `TenantScope` (plus defense-in-depth PostgreSQL Row-Level Security policies in `packages/db/sql/rls-policies.sql`). Cross-tenant probes receive a uniform `404` (zero existence oracle) while logging a `CRITICAL` `CROSS_TENANT_ACCESS_ATTEMPT` alert.
- **4-Tier Server-Enforced RBAC + Scope Intersection**: `OWNER`, `ADMIN`, `EDITOR`, `VIEWER` roles enforced on every Express REST route, GraphQL resolver, and MCP tool. API key and OAuth permissions always compute `RolePermissions ∩ TokenScopes` against the creator's live membership.
- **Hardened Express & OAuth 2.0/OIDC**: Helmet security headers, strict CORS allowlist, `scrypt` password hashing, constant-time login timing protection, 5-attempt lockout, SHA-256 hashed opaque HttpOnly sessions, double-submit CSRF + Origin/Host checks, PKCE `S256`, single-use auth codes with replay revocation, and rotating refresh tokens.
- **Hardened GraphQL API (`/api/graphql`)**: AST max depth (5), weighted complexity budget (150), alias abuse cap (10), pagination cap (50), array batching disabled, production introspection toggle, and per-resolver RBAC.
- **AI & MCP Security**: Exposes `list_scheduled_posts`, `create_draft_post`, `get_analytics`, and `suggest_post_improvements` behind explicit scope checks, prompt-injection firewalling, `UNTRUSTED_DATA_ONLY` content envelopes, dual-layer secret/PII redaction, and a **Human-in-the-Loop Approval Queue**.
- **Tamper-Evident Audit Logging**: Sequential SHA-256 hash-chained PostgreSQL `audit_logs` with cryptographic integrity verification in the **Security Center**.

---

## Quick Start (Local Development)

### Prerequisites
- Node.js 22+
- PostgreSQL 16 (`DATABASE_URL=postgresql://...`) **or** zero-setup embedded PostgreSQL via PGlite (`DATABASE_URL=pglite://./.pgdata`, pre-configured in `.env.local`)

### 1. Install & Configure Environment
```bash
npm install
cp .env.example .env.local
```
Set `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/socialguard` (with Docker/Postgres) or `DATABASE_URL=pglite://./.pgdata` for instant embedded PostgreSQL.

### 2. Seed Demo Data
Seeds two isolated organizations (**Acme Cloud Corp** and **Helios Fintech**):
```bash
npm run seed
```

### 3. Run Express API + Next.js Frontend Together
```bash
npm run dev
```
- **Web App**: [http://localhost:3000](http://localhost:3000)
- **Express API**: [http://localhost:4000/api/v1/health](http://localhost:4000/api/v1/health)

### Demo Credentials (Password: `SocialGuard!2026`)
| Persona | Email | Organization | Role |
| --- | --- | --- | --- |
| Alice Chen | `alice@acmecloud.io` | Acme Cloud Corp | `OWNER` |
| Bob Martinez | `bob@acmecloud.io` | Acme Cloud Corp | `ADMIN` |
| Carol Patel | `carol@acmecloud.io` | Acme Cloud Corp | `EDITOR` |
| Dave Okafor | `dave@acmecloud.io` | Acme Cloud Corp | `VIEWER` |
| Eve Lindqvist | `eve@heliosfintech.io` | Helios Fintech (Tenant B) | `OWNER` |

---

## Running via Docker Compose (PostgreSQL 16 + Express API + Next.js Web)

```bash
docker compose up --build -d
# Seed the containerized PostgreSQL database
DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/socialguard npm run seed
```

---

## Running the Standalone MCP Server

1. Create an **MCP Agent Key** (`sg_agent_*`) in **API & Developers -> Create API Key** (or copy the key printed by `npm run seed`).
2. Start the MCP stdio server pointing directly at the Express API:
```bash
SOCIALGUARD_API_URL=http://127.0.0.1:4000 \
SOCIALGUARD_MCP_API_KEY=sg_agent_your_scoped_key \
npm run mcp:start
```

---

## Testing & Security Verification

Automated tests run via **Supertest** against the real Express app and real in-process **PostgreSQL** (`@electric-sql/pglite` + Drizzle ORM):

```bash
# Strict TypeScript check across all 6 monorepo workspaces
npm run typecheck

# ESLint
npm run lint

# Run all Vitest security & adversarial suites
npm run test:security

# Playwright End-to-End tests (Express API + PostgreSQL + Next.js Web)
npm run test:e2e
```

---

## Security Engineering Documentation

- [Threat Model (STRIDE & Trust Boundaries)](./security/threat-model.md)
- [Security Architecture](./security/security-architecture.md)
- [Access Control & Multi-Tenant Design](./security/access-control-design.md)
- [API Security (Express REST, OAuth 2.0/OIDC & GraphQL)](./security/api-security.md)
- [AI Agent & MCP Security](./security/ai-agent-security.md)
- [Vulnerability Assessment & Test Evidence](./security/vulnerability-assessment.md)
- [Incident Response Runbooks](./security/incident-response.md)
