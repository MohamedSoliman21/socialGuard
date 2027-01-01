export const ROLES = ['OWNER', 'ADMIN', 'EDITOR', 'VIEWER'] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_HIERARCHY: Record<Role, number> = {
  VIEWER: 1,
  EDITOR: 2,
  ADMIN: 3,
  OWNER: 4,
};

export const PERMISSIONS = [
  'org:read',
  'org:update',
  'org:delete',
  'members:read',
  'members:invite',
  'members:update_role',
  'members:remove',
  'accounts:read',
  'accounts:write',
  'posts:read',
  'posts:write',
  'posts:publish',
  'posts:delete',
  'analytics:read',
  'api_keys:read',
  'api_keys:write',
  'api_keys:revoke',
  'oauth:read',
  'oauth:write',
  'security:read',
  'security:manage',
  'sessions:read',
  'sessions:revoke',
  'ai:read',
  'ai:invoke',
  'ai:approve',
  'ai:configure',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  VIEWER: [
    'org:read',
    'members:read',
    'accounts:read',
    'posts:read',
    'analytics:read',
    'ai:read',
  ],
  EDITOR: [
    'org:read',
    'members:read',
    'accounts:read',
    'accounts:write',
    'posts:read',
    'posts:write',
    'posts:publish',
    'posts:delete',
    'analytics:read',
    'ai:read',
    'ai:invoke',
  ],
  ADMIN: [
    'org:read',
    'org:update',
    'members:read',
    'members:invite',
    'members:update_role',
    'members:remove',
    'accounts:read',
    'accounts:write',
    'posts:read',
    'posts:write',
    'posts:publish',
    'posts:delete',
    'analytics:read',
    'api_keys:read',
    'api_keys:write',
    'api_keys:revoke',
    'oauth:read',
    'oauth:write',
    'security:read',
    'security:manage',
    'sessions:read',
    'sessions:revoke',
    'ai:read',
    'ai:invoke',
    'ai:approve',
    'ai:configure',
  ],
  OWNER: [...PERMISSIONS],
};

export const OAUTH_SCOPES = [
  'openid',
  'profile',
  'email',
  'posts:read',
  'posts:write_draft',
  'posts:write',
  'posts:publish',
  'accounts:read',
  'accounts:write',
  'analytics:read',
  'ai:suggest',
  'ai:invoke',
  'audit:read',
] as const;

export type OAuthScope = (typeof OAUTH_SCOPES)[number];

export const SCOPE_DESCRIPTIONS: Record<OAuthScope, string> = {
  openid: 'Authenticate user identity via OpenID Connect',
  profile: 'Read basic user profile name and metadata',
  email: 'Read user email address',
  'posts:read': 'Read organization posts and scheduled queue',
  'posts:write_draft': 'Submit draft posts (subject to human approval policy)',
  'posts:write': 'Create, edit, and schedule posts',
  'posts:publish': 'Publish posts to connected social accounts',
  'accounts:read': 'List connected social accounts (excluding raw tokens)',
  'accounts:write': 'Connect, refresh, and disconnect social accounts',
  'analytics:read': 'Read aggregated engagement analytics',
  'ai:suggest': 'Request safe AI post improvement suggestions',
  'ai:invoke': 'Invoke authorized MCP AI tools',
  'audit:read': 'Read organization security & audit events (Admin/Owner only)',
};

export const SCOPE_TO_PERMISSIONS: Record<OAuthScope, readonly Permission[]> = {
  openid: ['org:read'],
  profile: ['org:read'],
  email: ['org:read'],
  'posts:read': ['org:read', 'posts:read'],
  'posts:write_draft': ['org:read', 'posts:read', 'posts:write', 'ai:invoke'],
  'posts:write': ['org:read', 'posts:read', 'posts:write', 'posts:delete'],
  'posts:publish': ['org:read', 'posts:read', 'posts:publish'],
  'accounts:read': ['org:read', 'accounts:read'],
  'accounts:write': ['org:read', 'accounts:read', 'accounts:write'],
  'analytics:read': ['org:read', 'analytics:read'],
  'ai:suggest': ['org:read', 'posts:read', 'ai:read', 'ai:invoke'],
  'ai:invoke': ['org:read', 'ai:read', 'ai:invoke'],
  'audit:read': ['org:read', 'security:read'],
};

export const MCP_TOOL_SCOPES = {
  list_scheduled_posts: 'posts:read',
  create_draft_post: 'posts:write_draft',
  get_analytics: 'analytics:read',
  suggest_post_improvements: 'ai:suggest',
} as const satisfies Record<string, OAuthScope>;

export type McpToolName = keyof typeof MCP_TOOL_SCOPES;

export function roleHasPermission(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

/**
 * Computes effective permissions as the intersection of the actor's organization role
 * and any token/API key scopes. Prevents scope or role escalation.
 */
export function resolveEffectivePermissions(
  role: Role,
  tokenScopes?: readonly OAuthScope[]
): Set<Permission> {
  const roleSet = new Set<Permission>(ROLE_PERMISSIONS[role]);
  if (!tokenScopes) {
    return roleSet;
  }

  const scopePermissions = new Set<Permission>();
  for (const scope of tokenScopes) {
    const mapped = SCOPE_TO_PERMISSIONS[scope];
    if (mapped) {
      for (const perm of mapped) {
        scopePermissions.add(perm);
      }
    }
  }

  const effective = new Set<Permission>();
  for (const perm of roleSet) {
    if (scopePermissions.has(perm)) {
      effective.add(perm);
    }
  }
  return effective;
}

export function hasEffectivePermission(
  role: Role,
  permission: Permission,
  tokenScopes?: readonly OAuthScope[]
): boolean {
  return resolveEffectivePermissions(role, tokenScopes).has(permission);
}

/**
 * Server-side role mutation policy:
 * - Only OWNER and ADMIN can modify member roles.
 * - ADMIN cannot promote anyone to OWNER or modify/remove an existing OWNER.
 * - Nobody can assign a role higher than their own.
 */
export function canAssignRole(
  actorRole: Role,
  targetNewRole: Role,
  targetCurrentRole?: Role
): { allowed: boolean; reason?: string } {
  if (actorRole !== 'OWNER' && actorRole !== 'ADMIN') {
    return { allowed: false, reason: 'Insufficient role to manage team permissions' };
  }
  if (ROLE_HIERARCHY[targetNewRole] > ROLE_HIERARCHY[actorRole]) {
    return { allowed: false, reason: 'Cannot assign a role higher than your own' };
  }
  if (actorRole === 'ADMIN' && targetNewRole === 'OWNER') {
    return { allowed: false, reason: 'Only Organization Owners can assign the Owner role' };
  }
  if (targetCurrentRole && actorRole === 'ADMIN' && targetCurrentRole === 'OWNER') {
    return { allowed: false, reason: 'Administrators cannot modify Organization Owners' };
  }
  return { allowed: true };
}
