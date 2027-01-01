import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  analyzePromptInjection,
  mcpCreateDraftPostSchema,
  mcpGetAnalyticsSchema,
  mcpListScheduledPostsSchema,
  mcpSuggestImprovementsSchema,
  redactDeep,
  SOCIAL_PLATFORMS,
} from '@socialguard/shared';
import { z } from 'zod';
import {
  SocialGuardApiClient,
  type SocialGuardApiClientConfig,
} from './api-client';

function formatMcpResult(result: { ok: boolean; status: number; body: Record<string, unknown> }) {
  const { redacted } = redactDeep(result.body, { redactEmails: true });
  return {
    isError: !result.ok,
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(
          {
            httpStatus: result.status,
            ...redacted,
          },
          null,
          2
        ),
      },
    ],
  };
}

/**
 * Constructs the SocialGuard Model Context Protocol (MCP) server exposing four
 * explicitly authorized, least-privilege social media management tools.
 *
 * Security boundaries enforced here:
 * 1. Zero direct database access — communicates strictly via scoped REST API bearer tokens.
 * 2. Strict Zod schema validation on every tool input.
 * 3. Pre-flight prompt-injection firewall + server-side firewall verification.
 * 4. Defense-in-depth redaction on every tool output.
 * 5. Human-in-the-loop approval enforced server-side for `create_draft_post`.
 */
export function createSocialGuardMcpServer(config: SocialGuardApiClientConfig): McpServer {
  const client = new SocialGuardApiClient(config);

  const server = new McpServer({
    name: 'socialguard-mcp',
    version: '1.0.0',
  });

  // 1. list_scheduled_posts (Read-only, scope: posts:read)
  server.tool(
    'list_scheduled_posts',
    'List scheduled social media posts for the authorized organization. Untrusted post text is wrapped in data-only envelopes and redacted.',
    {
      platform: z.enum(SOCIAL_PLATFORMS).optional(),
      limit: z.number().int().min(1).max(25).default(10),
    },
    async (args) => {
      const validated = mcpListScheduledPostsSchema.parse(args);
      const res = await client.invokeTool('list_scheduled_posts', validated);
      return formatMcpResult(res);
    }
  );

  // 2. create_draft_post (Write, scope: posts:write_draft, subject to Human-in-the-Loop approval)
  server.tool(
    'create_draft_post',
    'Submit a new draft social media post. Enforces prompt-injection screening and organization human-approval workflow before publishing.',
    {
      title: z.string().min(1).max(140),
      content: z.string().min(1).max(2400),
      platform: z.enum(SOCIAL_PLATFORMS),
      socialAccountId: z.string().uuid(),
      suggestedScheduleFor: z.string().datetime().optional(),
      tags: z.array(z.string().min(1).max(32)).max(8).default([]),
      rationale: z.string().max(400).optional(),
    },
    async (args) => {
      const validated = mcpCreateDraftPostSchema.parse(args);
      const res = await client.invokeTool('create_draft_post', validated);
      return formatMcpResult(res);
    }
  );

  // 3. get_analytics (Read-only, scope: analytics:read)
  server.tool(
    'get_analytics',
    'Retrieve aggregated engagement analytics for the authorized organization over a bounded time window (1-90 days).',
    {
      days: z.number().int().min(1).max(90).default(30),
      platform: z.enum(SOCIAL_PLATFORMS).optional(),
    },
    async (args) => {
      const validated = mcpGetAnalyticsSchema.parse(args);
      const res = await client.invokeTool('get_analytics', validated);
      return formatMcpResult(res);
    }
  );

  // 4. suggest_post_improvements (Read-only AI safety analysis, scope: ai:suggest)
  server.tool(
    'suggest_post_improvements',
    'Analyze a post or draft for clarity, engagement, and platform fit while screening untrusted content for prompt injection and redacting secrets.',
    {
      postId: z.string().uuid().optional(),
      draftContent: z.string().min(5).max(2400).optional(),
      platform: z.enum(SOCIAL_PLATFORMS).default('linkedin'),
      goal: z.enum(['engagement', 'clarity', 'reach', 'conversion']).default('engagement'),
    },
    async (args) => {
      const validated = mcpSuggestImprovementsSchema.parse(args);
      // Local pre-flight sanity check (still forwarded to server so SOC/Security Center logs the attempt!)
      if (validated.draftContent) {
        analyzePromptInjection(validated.draftContent);
      }
      const res = await client.invokeTool('suggest_post_improvements', validated);
      return formatMcpResult(res);
    }
  );

  return server;
}
