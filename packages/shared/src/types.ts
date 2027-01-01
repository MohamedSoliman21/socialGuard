import type { OAuthScope, Permission, Role } from './rbac';
import type { PostStatus, SocialPlatform } from './schemas';

export interface AuthUserDTO {
  id: string;
  email: string;
  name: string;
  createdAt: string;
}

export interface OrganizationSummaryDTO {
  id: string;
  name: string;
  slug: string;
  role: Role;
  securitySettings: {
    requireHumanApprovalForAiDrafts: boolean;
    maxApiKeyLifetimeDays: number;
    enforceMfaForAdmins: boolean;
    allowedOAuthRedirectDomains: string[];
  };
}

export interface SessionContextDTO {
  user: AuthUserDTO;
  activeOrganization: OrganizationSummaryDTO;
  organizations: OrganizationSummaryDTO[];
  permissions: Permission[];
  csrfToken: string;
}

export interface SocialAccountDTO {
  id: string;
  organizationId: string;
  platform: SocialPlatform;
  handle: string;
  displayName: string;
  status: 'CONNECTED' | 'PAUSED' | 'EXPIRED';
  followerCount: number;
  oauthScopes: string[];
  tokenExpiresAt: string;
  lastSyncedAt: string;
  createdAt: string;
}

export interface PostDTO {
  id: string;
  organizationId: string;
  socialAccountId: string;
  socialAccountHandle?: string;
  platform: SocialPlatform;
  title: string;
  content: string;
  status: PostStatus;
  scheduledFor: string | null;
  publishedAt: string | null;
  tags: string[];
  createdBy: string;
  createdByName?: string;
  aiGenerated: boolean;
  approvalStatus?: 'NOT_REQUIRED' | 'PENDING' | 'APPROVED' | 'REJECTED';
  metrics: {
    impressions: number;
    likes: number;
    comments: number;
    shares: number;
    clicks: number;
  };
  createdAt: string;
  updatedAt: string;
}

export interface ApiKeyDTO {
  id: string;
  name: string;
  prefix: string;
  lastFour: string;
  keyType: 'api' | 'mcp_agent';
  scopes: OAuthScope[];
  status: 'ACTIVE' | 'REVOKED' | 'EXPIRED';
  createdByName?: string;
  lastUsedAt: string | null;
  expiresAt: string;
  createdAt: string;
}

export interface AuditLogDTO {
  id: string;
  organizationId: string | null;
  actorId: string | null;
  actorEmail: string;
  actorType: 'USER' | 'API_KEY' | 'OAUTH_TOKEN' | 'MCP_AGENT' | 'SYSTEM';
  action: string;
  resourceType: string;
  resourceId: string | null;
  outcome: 'SUCCESS' | 'DENIED' | 'FAILURE';
  severity: 'INFO' | 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  ipAddress: string;
  userAgent: string;
  metadata: Record<string, unknown>;
  entryHash: string;
  previousHash: string;
  createdAt: string;
}
