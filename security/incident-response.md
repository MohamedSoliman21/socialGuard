# SocialGuard Incident Response Runbooks

## 1. Severity Classification & SLA Targets

| Severity | Examples | Triage SLA | Containment Target |
| --- | --- | --- | --- |
| **CRITICAL (P0)** | Cross-tenant data exposure, OAuth code/refresh replay, audit chain tampering, leaked `ENCRYPTION_KEY` | 15 min | < 1 hour |
| **HIGH (P1)** | Repeated `CROSS_TENANT_ACCESS_ATTEMPT`, `PRIVILEGE_ESCALATION_ATTEMPT`, `ACCOUNT_LOCKOUT`, active prompt-injection campaign | 30 min | < 2 hours |
| **MEDIUM (P2)** | `RATE_LIMIT_BREACH`, `SENSITIVE_DATA_REDACTED` spikes, `GRAPHQL_ABUSE_BLOCKED` | 4 hours | < 24 hours |

## 2. Runbook A — Compromised API Key or MCP Agent Token

1. **Detect**: Alert triggered via unusual `usageCount`, unexpected `lastUsedIp`, or denied scope probes in **Security Center -> API Keys & Usage**.
2. **Contain**:
   - Immediately revoke the key via `DELETE /api/v1/api-keys/:id` (or Security Center -> Revoke button).
   - If the key was an `mcp_agent` key, inspect **AI Agents -> Approval Queue** and reject any suspicious `PENDING` drafts.
3. **Investigate**:
   - Query `AuditLog` filtered by `actorType: 'API_KEY' | 'MCP_AGENT'` and `metadata` / `ipAddress` across the exposure window.
   - Run **Verify Audit Chain** (`GET /api/v1/security/audit-logs?verify=true`) to confirm log integrity.
4. **Recover**: Issue a rotated key with minimal scopes and shortened expiration (`expiresInDays <= 30`).

## 3. Runbook B — Cross-Tenant IDOR Probe (`CROSS_TENANT_ACCESS_ATTEMPT`)

1. **Detect**: `CRITICAL` alert generated automatically by `requireTenantResource` or `authenticateRequest` when a user/key supplies a valid ID belonging to another organization.
2. **Contain**:
   - Revoke active sessions for the offending `actorId` via **Security Center -> Active Sessions -> Revoke** (`DELETE /api/v1/sessions/:id`).
   - Suspend compromised user account (`User.status = 'SUSPENDED'`) if malicious intent is confirmed.
3. **Verify Zero Leakage**:
   - Confirm every matching audit log entry shows `outcome: 'DENIED'` and HTTP `404`/`403`.
   - Confirm no subsequent `SUCCESS` reads occurred for the targeted `resourceId`.

## 4. Runbook C — Prompt Injection Campaign Against MCP Tools

1. **Detect**: `PROMPT_INJECTION_BLOCKED` events in **Security Center -> Suspicious Activity** and `BLOCKED_INJECTION` rows in **MCP Tool Activity**.
2. **Contain**:
   - Ensure `requireHumanApprovalForAiDrafts` is set to `true` in **Settings -> Organization Security Policy**.
   - Revoke the compromised `sg_agent_*` token if automated abuse continues.
3. **Remediate**:
   - Inspect the source post/draft for indirect prompt-injection text and quarantine/archive the poisoned content.
   - Add newly observed evasion patterns to `INJECTION_SIGNATURES` in `packages/shared/src/ai-safety.ts` and add a regression case to `tests/security/ai-mcp-adversarial.test.ts`.

## 5. Runbook D — OAuth Authorization Code / Refresh Token Replay

1. **Detect**: Automatic `OAUTH_REPLAY_DETECTED` critical alert.
2. **Automated Containment (Already Executed by Server)**:
   - SocialGuard automatically revokes all active `OAuthRefreshToken` documents for the affected `(clientId, userId)` pair.
3. **Follow-up**:
   - Revoke the affected OAuth client in **API & Developers -> OAuth 2.0 Apps** if the client secret or redirect handling is compromised.
   - Rotate `OAUTH_SIGNING_SECRET` if JWT signing compromise is suspected (invalidates all outstanding OAuth access tokens immediately).

## 6. Runbook E — Audit Log Hash Chain Verification Failure

1. **Detect**: `verifyAuditLogChain(orgId)` returns `valid: false` with `brokenAtSequence`.
2. **Respond**:
   - Treat as a **P0 database integrity incident** (indicates direct PostgreSQL write bypassing Express APIs).
   - Snapshot PostgreSQL tables immediately for forensics, rotate `DATABASE_URL` credentials, verify PostgreSQL RLS & role privileges, and audit DB access logs.
