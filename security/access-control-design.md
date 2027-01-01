# Access Control & Multi-Tenant Isolation Design

## 1. Organization-Scoped RBAC Model

Authorization in SocialGuard is **strictly evaluated on the server** for every REST route, GraphQL resolver, and MCP tool invocation. Frontend visibility helpers (`can(...)`) are UX-only and are never trusted as a security boundary.

### Role Hierarchy

| Role | Rank | Intended Persona |
| --- | --- | --- |
| `OWNER` | 4 | Organization founder / security executive; full tenant lifecycle control including deletion and Owner assignment |
| `ADMIN` | 3 | Security & operations administrator; manages team (non-Owner), API keys, OAuth apps, Security Center, AI approvals |
| `EDITOR` | 2 | Social media manager; connects channels, authors/schedules/publishes posts, invokes read/draft AI tools |
| `VIEWER` | 1 | Read-only stakeholder / auditor; views posts, channels, analytics, and AI status without mutating state |

### Permission Matrix (`packages/shared/src/rbac.ts`)

| Permission | VIEWER | EDITOR | ADMIN | OWNER |
| --- | :---: | :---: | :---: | :---: |
| `org:read`, `posts:read`, `accounts:read`, `analytics:read`, `members:read`, `ai:read` | Yes | Yes | Yes | Yes |
| `accounts:write`, `posts:write`, `posts:publish`, `posts:delete`, `ai:invoke` | No | Yes | Yes | Yes |
| `members:invite`, `members:update_role`, `members:remove` | No | No | Yes (non-Owner) | Yes |
| `api_keys:read`, `api_keys:write`, `api_keys:revoke`, `oauth:read`, `oauth:write` | No | No | Yes | Yes |
| `security:read`, `security:manage`, `sessions:read`, `sessions:revoke` | No | No | Yes | Yes |
| `ai:approve`, `ai:configure`, `org:update` | No | No | Yes | Yes |
| `org:delete` | No | No | No | Yes |

## 2. Least-Privilege Scope Intersection

API keys (`sg_live_*`, `sg_agent_*`) and OAuth 2.0 Bearer tokens do **not** bypass RBAC. Effective permissions are always computed as the mathematical intersection:

$$\text{EffectivePermissions} = \text{RolePermissions}(\text{CurrentOrgMembership}) \cap \text{ScopePermissions}(\text{TokenScopes})$$

Key security properties:
1. If an Organization Owner creates a read-only API key with scope `posts:read`, that key **cannot** create, update, or delete posts.
2. If an API key's creator is later demoted from `ADMIN` to `VIEWER` or removed from the organization, the key's effective permissions immediately drop or authenticate as `401 Unauthorized` on the very next request — no stale privilege retention.

## 3. Multi-Tenant Isolation & Anti-IDOR Enforcement

```mermaid
sequenceDiagram
    participant Caller as Org A User
    participant API as REST / GraphQL Route
    participant Ctx as authenticateRequest + requireTenantResource
    participant DB as MongoDB (TenantScope)
    participant SOC as SecurityEvent + AuditLog

    Caller->>API: GET /api/v1/posts/<orgB_postId>
    API->>Ctx: Resolve Org A membership
    Ctx->>DB: SELECT * FROM posts WHERE id = $1 AND organization_id = $2
    DB-->>Ctx: 0 rows
    Ctx->>DB: SELECT id FROM posts WHERE id = $1 LIMIT 1
    DB-->>Ctx: 1 row (Cross-tenant IDOR detected!)
    Ctx->>SOC: Record CRITICAL CROSS_TENANT_ACCESS_ATTEMPT
    Ctx-->>Caller: 404 Not Found (uniform response; zero existence oracle)
```

- Every tenant-owned PostgreSQL table embeds a required, indexed `organization_id UUID NOT NULL REFERENCES organizations(id)`.
- `TenantScope` (`packages/db/src/tenant.ts`) provides `whereOrg(table, extra)` and `whereIdInOrg(table, id)`, unconditionally binding `organization_id = $1` with parameterized queries.
- Defense-in-depth PostgreSQL Row-Level Security policies are defined in `packages/db/sql/rls-policies.sql`.
- Cross-resource references (e.g., creating a post referencing `socialAccountId` owned by another organization) are validated through `requireTenantResource` before `INSERT`.
- Custom Semgrep SAST rules (`.semgrep/socialguard-rules.yml`) enforce zero database imports in `apps/web` and `apps/mcp-server` and prevent raw SQL interpolation in `apps/api`.

## 4. Privilege Escalation Defenses

- **No Self-Escalation**: Users cannot update their own role (`PATCH /api/v1/members/:selfId`).
- **Admin Ceiling**: `canAssignRole('ADMIN', 'OWNER')` returns denied and emits a `HIGH` `PRIVILEGE_ESCALATION_ATTEMPT` alert. Admins also cannot demote or remove an existing `OWNER`.
- **Last-Owner Invariant**: Organizations cannot demote or remove their last remaining `OWNER`.
- **Secure Invitation Workflow**: Invitations issue 256-bit random tokens stored as SHA-256 hashes with 72h TTL; accepting an invitation for an existing email requires an active authenticated session matching that exact email (preventing account hijacking).
