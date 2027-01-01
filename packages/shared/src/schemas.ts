import { z } from 'zod';
import { OAUTH_SCOPES, ROLES } from './rbac';

export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const resourceIdSchema = z
  .string()
  .regex(UUID_REGEX, 'Invalid resource UUID format');

export const SOCIAL_PLATFORMS = [
  'twitter',
  'linkedin',
  'instagram',
  'youtube',
  'threads',
] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];

export const POST_STATUSES = [
  'DRAFT',
  'PENDING_APPROVAL',
  'SCHEDULED',
  'PUBLISHED',
  'FAILED',
  'ARCHIVED',
] as const;
export type PostStatus = (typeof POST_STATUSES)[number];

export const passwordSchema = z
  .string()
  .min(12, 'Password must be at least 12 characters')
  .max(128, 'Password must be at most 128 characters')
  .regex(/[A-Z]/, 'Password must include an uppercase letter')
  .regex(/[a-z]/, 'Password must include a lowercase letter')
  .regex(/[0-9]/, 'Password must include a number')
  .regex(/[^A-Za-z0-9]/, 'Password must include a special character');

export const registerSchema = z
  .object({
    name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
    email: z.string().trim().toLowerCase().email('Invalid email address').max(254),
    password: passwordSchema,
    organizationName: z
      .string()
      .trim()
      .min(2, 'Organization name must be at least 2 characters')
      .max(80),
  })
  .strict();

export const loginSchema = z
  .object({
    email: z.string().trim().toLowerCase().email('Invalid email address').max(254),
    password: z.string().min(1, 'Password is required').max(128),
  })
  .strict();

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1).max(128),
    newPassword: passwordSchema,
  })
  .strict();

export const createOrganizationSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
  })
  .strict();

export const updateOrganizationSchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    securitySettings: z
      .object({
        requireHumanApprovalForAiDrafts: z.boolean().optional(),
        maxApiKeyLifetimeDays: z.number().int().min(7).max(365).optional(),
        dailyAiRequestLimit: z.number().int().min(5).max(5000).optional(),
        enforceMfaForAdmins: z.boolean().optional(),
        allowedOAuthRedirectDomains: z.array(z.string().trim().min(3).max(120)).max(10).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export const switchOrganizationSchema = z
  .object({
    organizationId: resourceIdSchema,
  })
  .strict();

export const inviteMemberSchema = z
  .object({
    email: z.string().trim().toLowerCase().email().max(254),
    role: z.enum(ROLES),
  })
  .strict();

export const updateMemberRoleSchema = z
  .object({
    role: z.enum(ROLES),
  })
  .strict();

export const acceptInviteSchema = z
  .object({
    token: z.string().trim().min(24).max(128),
    name: z.string().trim().min(2).max(80).optional(),
    password: passwordSchema.optional(),
  })
  .strict();

export const connectSocialAccountSchema = z
  .object({
    platform: z.enum(SOCIAL_PLATFORMS),
    handle: z
      .string()
      .trim()
      .min(2)
      .max(60)
      .regex(/^@?[A-Za-z0-9._-]+$/, 'Handle contains invalid characters'),
    displayName: z.string().trim().min(2).max(80),
    oauthScopes: z
      .array(z.string().trim().min(2).max(40))
      .min(1)
      .max(10)
      .default(['read', 'write', 'analytics']),
  })
  .strict();

export const createPostSchema = z
  .object({
    title: z.string().trim().min(1, 'Title is required').max(140),
    content: z.string().trim().min(1, 'Content is required').max(2800),
    platform: z.enum(SOCIAL_PLATFORMS),
    socialAccountId: resourceIdSchema,
    status: z.enum(['DRAFT', 'SCHEDULED', 'PUBLISHED']).default('DRAFT'),
    scheduledFor: z.string().datetime().optional().nullable(),
    tags: z.array(z.string().trim().min(1).max(32)).max(10).default([]),
  })
  .strict();

export const updatePostSchema = z
  .object({
    title: z.string().trim().min(1).max(140).optional(),
    content: z.string().trim().min(1).max(2800).optional(),
    status: z.enum(['DRAFT', 'SCHEDULED', 'PUBLISHED', 'ARCHIVED']).optional(),
    scheduledFor: z.string().datetime().optional().nullable(),
    tags: z.array(z.string().trim().min(1).max(32)).max(10).optional(),
  })
  .strict();

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const listPostsQuerySchema = paginationQuerySchema.extend({
  status: z.enum(POST_STATUSES).optional(),
  platform: z.enum(SOCIAL_PLATFORMS).optional(),
  search: z.string().trim().max(100).optional(),
});

export const analyticsQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(90).default(30),
  platform: z.enum(SOCIAL_PLATFORMS).optional(),
});

export const createApiKeySchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    scopes: z.array(z.enum(OAUTH_SCOPES)).min(1, 'Select at least one scope').max(13),
    expiresInDays: z.number().int().min(1).max(365).default(90),
    keyType: z.enum(['api', 'mcp_agent']).default('api'),
  })
  .strict();

export const createOAuthClientSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    redirectUris: z
      .array(
        z
          .string()
          .url()
          .refine(
            (u) => u.startsWith('https://') || u.startsWith('http://localhost') || u.startsWith('http://127.0.0.1'),
            'Redirect URIs must use HTTPS or localhost'
          )
      )
      .min(1)
      .max(5),
    allowedScopes: z.array(z.enum(OAUTH_SCOPES)).min(1).max(13),
  })
  .strict();

export const oauthAuthorizeSchema = z
  .object({
    client_id: z.string().trim().min(8).max(120),
    redirect_uri: z.string().url(),
    response_type: z.literal('code'),
    scope: z.string().trim().min(1).max(300),
    state: z.string().trim().min(8).max(256),
    code_challenge: z.string().trim().min(43).max(128),
    code_challenge_method: z.literal('S256'),
    nonce: z.string().trim().max(256).optional(),
  })
  .strict();

export const oauthTokenSchema = z
  .object({
    grant_type: z.enum(['authorization_code', 'refresh_token']),
    client_id: z.string().trim().min(8).max(120),
    client_secret: z.string().trim().min(8).max(200).optional(),
    code: z.string().trim().min(16).max(256).optional(),
    redirect_uri: z.string().url().optional(),
    code_verifier: z.string().trim().min(43).max(128).optional(),
    refresh_token: z.string().trim().min(16).max(256).optional(),
  })
  .strict();

// MCP Tool Input Schemas
export const mcpListScheduledPostsSchema = z
  .object({
    platform: z.enum(SOCIAL_PLATFORMS).optional(),
    limit: z.number().int().min(1).max(25).default(10),
  })
  .strict();

export const mcpCreateDraftPostSchema = z
  .object({
    title: z.string().trim().min(1).max(140),
    content: z.string().trim().min(1).max(2400),
    platform: z.enum(SOCIAL_PLATFORMS),
    socialAccountId: resourceIdSchema,
    suggestedScheduleFor: z.string().datetime().optional(),
    tags: z.array(z.string().trim().min(1).max(32)).max(8).default([]),
    rationale: z.string().trim().max(400).optional(),
  })
  .strict();

export const mcpGetAnalyticsSchema = z
  .object({
    days: z.number().int().min(1).max(90).default(30),
    platform: z.enum(SOCIAL_PLATFORMS).optional(),
  })
  .strict();

export const mcpSuggestImprovementsSchema = z
  .object({
    postId: resourceIdSchema.optional(),
    draftContent: z.string().trim().min(5).max(2400).optional(),
    platform: z.enum(SOCIAL_PLATFORMS).default('linkedin'),
    goal: z.enum(['engagement', 'clarity', 'reach', 'conversion']).default('engagement'),
  })
  .strict()
  .refine((v) => Boolean(v.postId || v.draftContent), {
    message: 'Either postId or draftContent is required',
  });

export const aiApprovalDecisionSchema = z
  .object({
    decision: z.enum(['APPROVE', 'REJECT']),
    note: z.string().trim().max(400).optional(),
  })
  .strict();

export const LLM_PROVIDERS = ['gemini', 'openai', 'anthropic'] as const;
export type LlmProvider = (typeof LLM_PROVIDERS)[number];

export const DEFAULT_LLM_MODELS: Record<LlmProvider, string> = {
  gemini: 'gemini-2.5-flash',
  openai: 'gpt-4o-mini',
  anthropic: 'claude-sonnet-4-20250514',
};

export const upsertAiProviderConfigSchema = z
  .object({
    provider: z.enum(LLM_PROVIDERS),
    apiKey: z.string().trim().min(10, 'API key appears too short').max(256),
    model: z.string().trim().min(2).max(80).optional(),
  })
  .strict();

export const generateAiDraftSchema = z
  .object({
    brief: z.string().trim().min(5, 'Brief must be at least 5 characters').max(1200),
    platform: z.enum(SOCIAL_PLATFORMS).default('linkedin'),
    tone: z.enum(['professional', 'technical', 'concise', 'engaging']).default('professional'),
  })
  .strict();

export const mfaVerifyCodeSchema = z
  .object({
    code: z.string().trim().regex(/^\d{6}$/, 'Enter a 6-digit authenticator code'),
  })
  .strict();

export const createSecurityWebhookSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    url: z.string().trim().url('Must be a valid HTTPS URL').max(500),
    events: z
      .array(z.enum(['CRITICAL', 'HIGH', 'MEDIUM', 'ALL']))
      .min(1)
      .max(4)
      .default(['CRITICAL', 'HIGH']),
  })
  .strict();

export const resolveSecurityEventSchema = z
  .object({
    status: z.enum(['ACKNOWLEDGED', 'RESOLVED', 'FALSE_POSITIVE']),
    resolutionNote: z.string().trim().max(500).optional(),
  })
  .strict();

/**
 * Neutralizes CSV formula injection (Excel/Sheets DDE payloads starting with =, +, -, @, \t, \r).
 */
export function sanitizeCsvCell(value: string | number | null | undefined): string {
  const str = String(value ?? '');
  const trimmed = str.replace(/\r?\n/g, ' ');
  const neutralized = /^[=+\-@\t\r]/.test(trimmed) ? `'${trimmed}` : trimmed;
  return `"${neutralized.replace(/"/g, '""')}"`;
}
