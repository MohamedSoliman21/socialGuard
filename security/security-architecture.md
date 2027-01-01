# SocialGuard Security Architecture

## 1. Monorepo Package & Service Boundary Isolation

SocialGuard enforces security boundaries directly at the **monorepo package dependency graph** and **runtime process** layers:

```mermaid
flowchart TD
    Web["apps/web (@socialguard/web)<br/>Next.js UI Only (ZERO DB Access)"]
    MCP["apps/mcp-server (@socialguard/mcp-server)<br/>Standalone MCP SDK Server (ZERO DB Access)"]
    API["apps/api (@socialguard/api)<br/>Express REST + OAuth + GraphQL + MCP Gateway"]
    DB["packages/db (@socialguard/db)<br/>PostgreSQL Drizzle ORM + TenantScope + RLS"]
    Sec["packages/security (@socialguard/security)<br/>Crypto, CSRF, Rate Limit, Payload Sanitizer"]
    Shared["packages/shared (@socialguard/shared)<br/>Zod UUID Schemas, RBAC, AI Safety"]

    Web --> Shared
    Web -. "HTTP Proxy (/api/*)" .-> API
    MCP --> Shared
    MCP -. "HTTP Bearer sg_agent_* Only" .-> API
    API --> DB
    API --> Sec
    API --> Shared
    DB --> Sec
    DB --> Shared
    Sec --> Shared
```

- **Only `@socialguard/api` (Express)** depends on `@socialguard/db` and holds `DATABASE_URL`, `SESSION_SECRET`, `ENCRYPTION_KEY`, and `OAUTH_SIGNING_SECRET`.
- **`@socialguard/web` (Next.js)** has **zero** database drivers or backend API route handlers; it renders the SaaS UI and proxies `/api/*` and `/.well-known/*` to Express.
- **`@socialguard/mcp-server`** has **zero** dependency on `@socialguard/db`, `drizzle-orm`, or `pg`, eliminating database credential blast radius.

## 2. Cryptographic Controls

| Use Case | Algorithm / Construction | Implementation |
| --- | --- | --- |
| Password Hashing | `scrypt` (`N=16384, r=8, p=1`, 64-byte derived key, 16-byte random salt) + `crypto.timingSafeEqual` | `packages/security/src/crypto.ts` |
| Session / API Key / Invite / OAuth Code Storage | SHA-256 hex digest of 256-bit CSPRNG token (raw tokens never persisted) | `packages/security/src/crypto.ts` |
| Social OAuth Tokens at Rest | AES-256-GCM authenticated encryption (96-bit random IV + 128-bit auth tag) | `packages/security/src/crypto.ts` |
| OAuth 2.0 PKCE | RFC 7636 `S256` (`BASE64URL(SHA256(code_verifier))`) with constant-time compare | `packages/security/src/crypto.ts` |
| OAuth Access & ID Tokens | HS256 JWT with strict header algorithm pinning (`alg === 'HS256'`, rejects `alg: none`) | `packages/security/src/crypto.ts` |
| Audit Log Tamper Evidence | Sequential SHA-256 hash chaining (`H_n = SHA256(H_{n-1} || canonical(entry_n))`) | `packages/db/src/tenant.ts` |

## 3. PostgreSQL Relational Integrity & Defense-in-Depth

- **Parameterized Queries Everywhere**: All database access uses Drizzle ORM's typed PostgreSQL query builders (`$1, $2, ...` parameter binding). Semgrep flags any dynamic `sql.raw()` inside `apps/api`.
- **UUID Primary Keys**: Non-sequential UUID v4 identifiers prevent sequential resource enumeration.
- **Foreign Key & Unique Constraints**: Enforce relational integrity across organizations, memberships, accounts, posts, API keys, and OAuth tokens (`ON DELETE CASCADE` / `RESTRICT`).
- **Row-Level Security (RLS)**: `packages/db/sql/rls-policies.sql` provides PostgreSQL RLS policies as a database-enforced backstop to application-level `TenantScope`.

## 4. Express Transport & Session Hardening

- **Helmet Security Headers** (`apps/api/src/app.ts`) + **Next.js CSP Headers** (`apps/web/next.config.ts`): `Content-Security-Policy`, `Strict-Transport-Security`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `COOP`, `CORP`, `Cache-Control: no-store`, and `x-powered-by` disabled.
- **Strict CORS Allowlist**: Express CORS permits only explicitly configured frontend origins with `credentials: true`.
- **Opaque PostgreSQL Sessions**: SHA-256 hashed in `sessions` table, sent in `HttpOnly`, `SameSite=Lax`, `Secure` (prod) cookies, rotated on login & password change, and individually revocable from Security Center.
