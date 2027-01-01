# SocialGuard Threat Model

## 1. System Overview & Assets

SocialGuard is a multi-tenant social media management SaaS built with a dedicated **Express** API service (`apps/api`), **PostgreSQL + Drizzle ORM** (`packages/db`), a **Next.js** frontend (`apps/web`), and an isolated **Model Context Protocol (MCP)** AI server (`apps/mcp-server`). High-value assets requiring protection include:

| Asset | Sensitivity | Confidentiality / Integrity Impact |
| --- | --- | --- |
| Tenant Posts, Drafts & Analytics | High | Cross-tenant disclosure leaks unreleased product launches and proprietary campaign metrics |
| Encrypted Social OAuth Tokens | Critical | Compromise enables unauthorized posting to customer brand channels |
| User Sessions & Password Hashes | Critical | Account takeover and lateral organization access |
| Scoped API Keys & OAuth Refresh Tokens | Critical | Automated API/GraphQL/MCP abuse within an organization |
| Audit Logs & Security Events | High | Tampering destroys forensic evidence and hides attacker persistence |
| MCP Agent Execution Boundary | Critical | Indirect prompt injection or over-privileged tool invocation could exfiltrate tenant data or publish malicious content |

## 2. Architecture & Trust Boundaries

```mermaid
flowchart LR
    subgraph TB1["Trust Boundary 1: Untrusted Clients & Frontend Proxy"]
        Browser["User Browser"]
        WebUI["apps/web (Next.js UI, ZERO DB access)"]
        ExternalAPI["3rd-Party REST / GraphQL Client"]
        LLMHost["External AI Host (Claude / Cursor / IDE)"]
    end

    subgraph TB2["Trust Boundary 2: Dedicated Express API Gateway (apps/api)"]
        Headers["Helmet CSP / HSTS / Strict CORS / Request-ID"]
        RateCSRF["Rate Limiter + CSRF + Payload Sanitizer"]
        AuthN["Session / API Key / OAuth2 PKCE AuthN"]
        RBAC["Server RBAC & Scope Intersection"]
        GQLGuard["GraphQL Depth / Complexity / Alias Validator"]
        AIGate["AI Prompt-Injection Firewall + Redactor + Approval Gate"]
    end

    subgraph TB3["Trust Boundary 3: Isolated MCP Process (apps/mcp-server)"]
        MCPServer["MCP SDK Server (ZERO DB credentials)"]
    end

    subgraph TB4["Trust Boundary 4: Tenant-Isolated Relational Data Plane (packages/db)"]
        TenantScope["Drizzle TenantScope + Parameterized SQL + RLS"]
        Postgres[("PostgreSQL 16")]
    end

    Browser --> WebUI -->|"Same-Origin Proxy (/api/*)"| Headers
    ExternalAPI -->|"Bearer sg_live_* or OAuth JWT"| Headers
    LLMHost -->|"MCP stdio / JSON-RPC"| MCPServer
    MCPServer -->|"HTTP + Bearer sg_agent_* ONLY"| Headers

    Headers --> RateCSRF --> AuthN --> RBAC
    RBAC --> GQLGuard --> TenantScope
    RBAC --> AIGate --> TenantScope
    TenantScope -->|"Mandatory WHERE organization_id = $1"| Postgres
```

## 3. STRIDE Threat Analysis

| Category | Threat Scenario | Likelihood | Impact | Implemented Controls | Verification Test |
| --- | --- | --- | --- | --- | --- |
| **Spoofing** | Credential stuffing or account enumeration on `/api/auth/login` | High | High | `scrypt` hashing, constant-time dummy verification for unknown emails, 5-attempt lockout (15m), IP sliding-window rate limits | `tests/security/api-security.test.ts` |
| **Spoofing** | OAuth authorization code interception or replay | Medium | Critical | Mandatory PKCE `S256`, exact redirect URI allowlist, single-use code hashes, automatic token-family revocation on replay | `tests/security/api-security.test.ts` |
| **Tampering** | Cross-site state mutation via browser cookies (CSRF) | Medium | High | `SameSite=Lax`, Origin/Referer/Host validation, constant-time double-submit `sg_csrf` cookie vs `X-CSRF-Token` verified against server session | `tests/security/api-security.test.ts` |
| **Tampering** | SQL injection, null-byte injection, or prototype pollution | High | Critical | 100% Drizzle parameterized queries (`$1, $2`), recursive `assertSafePayload` guard rejecting `__proto__`/`$`/null-bytes, strict Zod `.strict()` + UUID validation | `tests/security/api-security.test.ts` |
| **Tampering** | Historical audit log modification to conceal intrusion | Medium | High | Append-only PostgreSQL `audit_logs` with sequential SHA-256 hash chaining (`previous_hash -> entry_hash`) and server-side verifier | `tests/security/api-security.test.ts` |
| **Repudiation** | Disputed permission elevation or AI draft publication | Medium | Medium | Every sensitive mutation, role change, approval decision, and MCP tool invocation writes a hash-chained `audit_logs` row | `tests/security/ai-mcp-adversarial.test.ts` |
| **Information Disclosure** | Cross-tenant IDOR (`GET/PATCH/DELETE /api/v1/posts/:orgB_uuid`) | High | Critical | Mandatory `TenantScope` SQL predicate (`WHERE id = $1 AND organization_id = $2`) + uniform 404 (no existence oracle) + `CROSS_TENANT_ACCESS_ATTEMPT` SOC alert + RLS SQL | `tests/security/multi-tenant-isolation.test.ts` |
| **Information Disclosure** | AI tool leaking API keys, JWTs, `DATABASE_URL`, or PII emails | High | High | Dual-layer `redactDeep` / `redactText` redaction pipeline + explicit DTO projection omitting secrets/hashes | `tests/security/ai-mcp-adversarial.test.ts` |
| **Denial of Service** | GraphQL nested depth/complexity bomb or alias batching | High | High | Custom GraphQL AST rules: max depth 5, max complexity 150, max aliases 10, array batching disabled, pagination cap 50 | `tests/security/api-security.test.ts` |
| **Elevation of Privilege** | Viewer/Editor invoking Admin APIs or Admin promoting to Owner | High | Critical | Server-side `requirePermission`, `canAssignRole` hierarchy enforcement, last-owner protection, token scope intersection | `tests/security/rbac-privilege-escalation.test.ts` |
| **Elevation of Privilege (AI)** | Indirect prompt injection inside post content overriding AI behavior | High | High | `analyzePromptInjection` firewall, zero-width char stripping, `UNTRUSTED_DATA_ONLY` envelopes, mandatory human approval for `create_draft_post` | `tests/security/ai-mcp-adversarial.test.ts` |
