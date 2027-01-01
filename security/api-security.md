# API Security Design (Express REST, OAuth 2.0/OIDC & GraphQL)

## 1. Authentication & Authorization Pipeline

Every Express API endpoint (`apps/api`) passes through a unified server-side middleware chain (`apps/api/src/app.ts` and `apps/api/src/lib/context.ts`):

1. **Transport Hardening**: Helmet security headers, strict CORS origin allowlist, `512 KB` JSON body cap, `X-Request-Id` correlation, and `Cache-Control: no-store`.
2. **Rate Limiting**: Enforces per-policy sliding-window quotas (`auth`: 15/min, `api`: 120/min, `graphql`: 60/min, `mcp`: 40/min, `invite`: 20/5min) returning `429 Too Many Requests`, `Retry-After`, and `X-RateLimit-*` headers.
3. **Credential Resolution**:
   - `Authorization: Bearer sg_live_* | sg_agent_*` -> SHA-256 lookup in PostgreSQL `api_keys`, expiry/revocation check, creator membership check, scope intersection.
   - `Authorization: Bearer <JWT>` -> Pinned HS256 verification (`token_type === 'access_token'`), org membership check, scope intersection.
   - Cookie `sg_session` -> SHA-256 lookup in PostgreSQL `sessions`, user active check, CSRF verification on state-changing HTTP verbs.
4. **Input Validation & Injection Filtering**:
   - 100% Drizzle ORM parameterized PostgreSQL queries (`$1, $2, ...`) eliminate SQL injection structurally.
   - Recursive `assertSafePayload` rejects prototype pollution (`__proto__`, `constructor`, `prototype`), operator-shaped keys (`$...`), and UTF-8 null-byte injection (`\0`).
   - Strict Zod schemas (`.strict()`) reject unexpected fields and validate RFC 4122 UUID formats.
   - Pagination `limit` strictly bounded to `[1, 50]` across REST and GraphQL.
   - CSV analytics exports neutralize spreadsheet formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`).

## 2. CSRF Defense

All state-changing cookie-authenticated requests (`POST`, `PUT`, `PATCH`, `DELETE`) enforce three layered checks:
1. `SameSite=Lax` on session cookie.
2. `Origin` / `Referer` header matched against an explicit allowlist of application origins.
3. Double-submit `sg_csrf` cookie matched in constant time against `X-CSRF-Token` header **and** verified against the server-side `session.csrfToken`.

Bearer-authenticated API requests are exempt from CSRF because browsers never auto-attach `Authorization` headers, and cookies are ignored whenever `Authorization` is supplied.

## 3. OAuth 2.0 & OIDC Hardening

- **Discovery**: `GET /.well-known/openid-configuration` exposes supported endpoints, scopes, and `S256` PKCE.
- **PKCE Mandatory (`S256`)**: Plain PKCE challenges are rejected; `code_verifier` is verified via `timingSafeEqual(SHA256(verifier), challenge)`.
- **Exact Redirect URI Matching**: Prevents open redirects and authorization code exfiltration.
- **Single-Use Auth Codes with Replay Detection**: Reusing a redeemed code immediately revokes all active refresh tokens for that `(clientId, userId)` pair and raises a `CRITICAL` `OAUTH_REPLAY_DETECTED` alert.
- **Refresh Token Rotation**: Every `refresh_token` grant rotates the token; replaying an already-rotated refresh token triggers token-family revocation.

## 4. GraphQL Security Controls (`/api/graphql`)

| Attack Vector | Control Implemented (`apps/api/src/lib/graphql-security.ts`) | Limit |
| --- | --- | --- |
| Deeply nested cyclic DoS | Custom AST Depth Validator (fragment-aware) | Max depth `5` |
| Expensive field/list amplification | Weighted Complexity Analyzer multiplying collection cost by `limit` | Max complexity `150` |
| Alias-based query batching DoS | Alias counter across operation selections | Max aliases `10` |
| HTTP array batching DoS | Rejects JSON array bodies | Disabled |
| Oversized query / lexer DoS | `parse(query, { maxTokens: 500 })` + 16 KB body limit | `500` tokens / `16 KB` |
| Schema reconnaissance in prod | Introspection AST rule blocking `__schema` / `__type` | Disabled in production |
| Over-fetching pagination | Per-resolver `clampLimit(limit, 50)` | Max `50` items |
| Field-level data leakage | Explicit DTO projection; password hashes, key hashes, & encrypted OAuth tokens omitted from schema | Always enforced |
| Resolver auth bypass | Every Query & Mutation resolver calls `requirePermission` + `ctx.tenant` | 100% coverage |

## 5. Secure Error Handling

All unhandled and validation errors pass through `toSafeErrorResponse(err, requestId)` (`packages/security/src/errors.ts`):
- Never leaks stack traces, PostgreSQL constraint names, or internal schema details (`23505` mapped cleanly to `409 DUPLICATE_RESOURCE`, `22P02` to `400 INVALID_IDENTIFIER`).
- Returns consistent JSON `{ error: { code, message, requestId } }` with `Cache-Control: no-store`.
