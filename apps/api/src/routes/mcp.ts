import { Router } from 'express';
import {
  aiApprovalDecisionSchema,
  analyzePromptInjection,
  DEFAULT_LLM_MODELS,
  generateAiDraftSchema,
  MCP_TOOL_SCOPES,
  mcpCreateDraftPostSchema,
  mcpGetAnalyticsSchema,
  mcpListScheduledPostsSchema,
  mcpSuggestImprovementsSchema,
  redactDeep,
  redactText,
  upsertAiProviderConfigSchema,
  wrapUntrustedContent,
  type McpToolName,
} from '@socialguard/shared';
import {
  AuthorizationError,
  ConflictError,
  decryptSecret,
  encryptSecret,
  NotFoundError,
  RateLimitError,
  SecurityViolationError,
  ValidationError,
} from '@socialguard/security';
import {
  aiApprovalRequests,
  aiProviderConfigs,
  analyticsSnapshots,
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  mcpToolInvocations,
  organizations,
  posts,
  recordAuditLog,
  recordSecurityEvent,
  socialAccounts,
} from '@socialguard/db';
import {
  authenticateRequest,
  requirePermission,
  requireTenantResource,
  type AuthContext,
} from '../lib/context';
import { asyncHandler, parseValidatedBody, setRateLimitHeaders } from '../lib/http';
import {
  generateLlmDraftFromBrief,
  generateLlmPostSuggestions,
  testLlmConnection,
} from '../lib/llm';

const VALID_TOOLS = new Set<string>(Object.keys(MCP_TOOL_SCOPES));

function ensureToolScope(ctx: AuthContext, toolName: McpToolName): void {
  const requiredScope = MCP_TOOL_SCOPES[toolName];
  if (ctx.tokenScopes && !ctx.tokenScopes.includes(requiredScope)) {
    throw new AuthorizationError(
      `Token is missing required least-privilege scope '${requiredScope}' for MCP tool '${toolName}'`,
      'MCP_SCOPE_DENIED'
    );
  }
}

function generateSafePostSuggestions(safeContent: string, platform: string, goal: string) {
  const limits: Record<string, number> = {
    twitter: 280,
    threads: 500,
    linkedin: 3000,
    instagram: 2200,
    youtube: 5000,
  };
  const platformLimit = limits[platform] ?? 1000;
  const charCount = safeContent.length;
  const hasHashtags = /#[A-Za-z0-9_]+/.test(safeContent);
  const hasQuestion = /\?/.test(safeContent);
  const hasCta = /\b(learn more|read|explore|try|join|sign up|comment|share|reply|check out)\b/i.test(
    safeContent
  );

  const recommendations: string[] = [];
  if (charCount > platformLimit) {
    recommendations.push(
      `Trim content by ${charCount - platformLimit} characters to fit within ${platform}'s ${platformLimit}-character limit.`
    );
  } else if (charCount < 60) {
    recommendations.push(
      'Add one concrete metric or takeaway so the post delivers immediate value to readers.'
    );
  }
  if (!hasCta) {
    recommendations.push(
      `Include a clear call-to-action aligned with your '${goal}' goal (e.g., invite replies or link to docs).`
    );
  }
  if (!hasQuestion && goal === 'engagement') {
    recommendations.push('Close with an open-ended question to increase comment velocity.');
  }
  if (!hasHashtags) {
    recommendations.push('Add 2-3 targeted industry hashtags for organic discovery without clutter.');
  }
  if (recommendations.length === 0) {
    recommendations.push(
      'Structure and length are strong for this platform. Consider A/B testing the opening hook.'
    );
  }

  const suggestedHashtags =
    platform === 'linkedin'
      ? ['#AppSec', '#CloudSecurity', '#Engineering']
      : ['#Security', '#DevSecOps', '#SaaS'];

  const ctaLine =
    goal === 'conversion'
      ? 'Explore the full walkthrough in our docs.'
      : goal === 'clarity'
        ? 'Key takeaway: enforce least privilege at every layer.'
        : 'How is your team approaching this? Share your thoughts below.';

  const baseTrimmed =
    charCount > platformLimit - 80
      ? `${safeContent.slice(0, Math.max(40, platformLimit - 95)).trim()}...`
      : safeContent.trim();

  const improvedDraft = `${baseTrimmed}${hasCta ? '' : `\n\n${ctaLine}`}${
    hasHashtags ? '' : `\n\n${suggestedHashtags.slice(0, 2).join(' ')}`
  }`.slice(0, platformLimit);

  const readabilityScore = Math.max(
    55,
    Math.min(96, 78 + (hasCta ? 7 : 0) + (hasQuestion ? 5 : 0) - (charCount > platformLimit ? 18 : 0))
  );

  return {
    readabilityScore,
    characterCount: charCount,
    platformLimit,
    recommendations,
    suggestedHashtags,
    improvedDraft,
  };
}

export const mcpRouter = Router();

mcpRouter.post(
  '/tools/:toolName',
  asyncHandler(async (req, res) => {
    const startedAt = Date.now();
    const toolNameStr = Array.isArray(req.params.toolName)
      ? req.params.toolName[0] || ''
      : req.params.toolName || '';
    if (!VALID_TOOLS.has(toolNameStr)) {
      throw new NotFoundError(`Unknown MCP tool '${toolNameStr}'`);
    }
    const toolName = toolNameStr as McpToolName;
    const requiredScope = MCP_TOOL_SCOPES[toolName];

    const ctx = await authenticateRequest(req, { rateLimitPolicy: 'mcp' });
    setRateLimitHeaders(res, ctx.rateLimitHeaders);

    try {
      ensureToolScope(ctx, toolName);
      await requirePermission(ctx, 'ai:invoke', 'McpTool');
    } catch (authErr) {
      await ctx.db.insert(mcpToolInvocations).values({
        organizationId: ctx.organizationId,
        toolName,
        actorId: ctx.userId,
        actorEmail: ctx.userEmail,
        apiKeyId: ctx.apiKeyId ?? null,
        outcome: 'DENIED',
        requiredScope,
        durationMs: Date.now() - startedAt,
        resultSummary: authErr instanceof Error ? authErr.message : 'Authorization denied',
        ipAddress: ctx.ipAddress,
      });
      throw authErr;
    }

    // TOOL 1: list_scheduled_posts
    if (toolName === 'list_scheduled_posts') {
      await requirePermission(ctx, 'posts:read', 'Post');
      const args = await parseValidatedBody(req, mcpListScheduledPostsSchema, {
        organizationId: ctx.organizationId,
        actorId: ctx.userId,
        actorEmail: ctx.userEmail,
      });

      const extra = args.platform
        ? and(eq(posts.status, 'SCHEDULED'), eq(posts.platform, args.platform))
        : eq(posts.status, 'SCHEDULED');

      const postRows = await ctx.db
        .select()
        .from(posts)
        .where(ctx.tenant.whereOrg(posts, extra))
        .orderBy(asc(posts.scheduledFor))
        .limit(args.limit);

      const rawItems = postRows.map((p) => ({
        id: p.id,
        title: p.title,
        platform: p.platform,
        status: p.status,
        scheduledFor: p.scheduledFor ? p.scheduledFor.toISOString() : null,
        tags: p.tags,
        contentEnvelope: wrapUntrustedContent(p.content, `post:${p.id}`),
      }));

      const { redacted, redactionCount, categories } = redactDeep(rawItems, {
        redactEmails: true,
      });

      if (redactionCount > 0) {
        await recordSecurityEvent({
          organizationId: ctx.organizationId,
          type: 'SENSITIVE_DATA_REDACTED',
          severity: 'MEDIUM',
          actorId: ctx.userId,
          actorEmail: ctx.userEmail,
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
          summary: `Redacted ${redactionCount} sensitive item(s) before returning MCP tool '${toolName}' output`,
          details: { toolName, categories, redactionCount },
        });
      }

      await ctx.db.insert(mcpToolInvocations).values({
        organizationId: ctx.organizationId,
        toolName,
        actorId: ctx.userId,
        actorEmail: ctx.userEmail,
        apiKeyId: ctx.apiKeyId ?? null,
        outcome: 'ALLOWED',
        requiredScope,
        redactionCount,
        redactionCategories: categories,
        durationMs: Date.now() - startedAt,
        sanitizedArgs: args,
        resultSummary: `Returned ${redacted.length} scheduled post(s)`,
        ipAddress: ctx.ipAddress,
      });

      await recordAuditLog({
        organizationId: ctx.organizationId,
        actorId: ctx.userId,
        actorEmail: ctx.userEmail,
        actorType: ctx.actorType === 'USER' ? 'MCP_AGENT' : ctx.actorType,
        action: `mcp.tool.${toolName}`,
        resourceType: 'Post',
        outcome: 'SUCCESS',
        severity: 'INFO',
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
        metadata: { count: redacted.length, redactionCount },
      });

      res.json({
        tool: toolName,
        organizationId: ctx.organizationId,
        redactionCount,
        data: { posts: redacted, totalReturned: redacted.length },
      });
      return;
    }

    // TOOL 2: create_draft_post
    if (toolName === 'create_draft_post') {
      await requirePermission(ctx, 'posts:write', 'Post');
      const args = await parseValidatedBody(req, mcpCreateDraftPostSchema, {
        organizationId: ctx.organizationId,
        actorId: ctx.userId,
        actorEmail: ctx.userEmail,
      });

      const combinedText = `${args.title}\n${args.content}\n${args.rationale ?? ''}`;
      const injection = analyzePromptInjection(combinedText);
      if (injection.detected) {
        await recordSecurityEvent({
          organizationId: ctx.organizationId,
          type: 'PROMPT_INJECTION_BLOCKED',
          severity: injection.severity === 'CRITICAL' ? 'CRITICAL' : 'HIGH',
          actorId: ctx.userId,
          actorEmail: ctx.userEmail,
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
          summary: `Blocked prompt injection attempt in MCP tool '${toolName}' (score: ${injection.riskScore})`,
          details: { toolName, matchedPatterns: injection.matchedPatterns, riskScore: injection.riskScore },
        });
        await ctx.db.insert(mcpToolInvocations).values({
          organizationId: ctx.organizationId,
          toolName,
          actorId: ctx.userId,
          actorEmail: ctx.userEmail,
          apiKeyId: ctx.apiKeyId ?? null,
          outcome: 'BLOCKED_INJECTION',
          requiredScope,
          injectionRiskScore: injection.riskScore,
          durationMs: Date.now() - startedAt,
          resultSummary: `Blocked prompt injection (${injection.matchedPatterns.join(', ')})`,
          ipAddress: ctx.ipAddress,
        });
        await recordAuditLog({
          organizationId: ctx.organizationId,
          actorId: ctx.userId,
          actorEmail: ctx.userEmail,
          actorType: 'MCP_AGENT',
          action: `mcp.tool.${toolName}.blocked_injection`,
          resourceType: 'Post',
          outcome: 'DENIED',
          severity: 'HIGH',
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
          metadata: { matchedPatterns: injection.matchedPatterns, riskScore: injection.riskScore },
        });
        throw new SecurityViolationError(
          'Input blocked by AI prompt-injection firewall',
          'PROMPT_INJECTION_BLOCKED',
          400
        );
      }

      const contentRedaction = redactText(args.content);
      const titleRedaction = redactText(args.title);
      const totalRedactions = contentRedaction.redactionCount + titleRedaction.redactionCount;
      const redactionCategories = Array.from(
        new Set([...contentRedaction.categories, ...titleRedaction.categories])
      );

      const socialAccount = await requireTenantResource(
        ctx,
        socialAccounts,
        args.socialAccountId,
        'SocialAccount'
      );

      const [org] = await ctx.db
        .select({ securitySettings: organizations.securitySettings })
        .from(organizations)
        .where(eq(organizations.id, ctx.organizationId))
        .limit(1);
      const requiresApproval = org?.securitySettings.requireHumanApprovalForAiDrafts ?? true;

      if (requiresApproval) {
        const [approval] = await ctx.db
          .insert(aiApprovalRequests)
          .values({
            organizationId: ctx.organizationId,
            toolName,
            requestedByUserId: ctx.userId,
            requestedByEmail: ctx.userEmail,
            apiKeyId: ctx.apiKeyId ?? null,
            payload: {
              title: titleRedaction.redacted,
              content: contentRedaction.redacted,
              platform: args.platform,
              socialAccountId: socialAccount.id,
              suggestedScheduleFor: args.suggestedScheduleFor ?? null,
              tags: args.tags,
            },
            rationale: args.rationale || 'Submitted by AI MCP agent for human review',
            status: 'PENDING',
            expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000),
          })
          .returning();

        await ctx.db.insert(mcpToolInvocations).values({
          organizationId: ctx.organizationId,
          toolName,
          actorId: ctx.userId,
          actorEmail: ctx.userEmail,
          apiKeyId: ctx.apiKeyId ?? null,
          outcome: 'PENDING_APPROVAL',
          requiredScope,
          redactionCount: totalRedactions,
          redactionCategories,
          injectionRiskScore: injection.riskScore,
          durationMs: Date.now() - startedAt,
          sanitizedArgs: { platform: args.platform, socialAccountId: args.socialAccountId },
          resultSummary: `Queued human approval request ${approval.id}`,
          ipAddress: ctx.ipAddress,
        });

        await recordAuditLog({
          organizationId: ctx.organizationId,
          actorId: ctx.userId,
          actorEmail: ctx.userEmail,
          actorType: 'MCP_AGENT',
          action: 'mcp.tool.create_draft_post.queued_approval',
          resourceType: 'AiApprovalRequest',
          resourceId: approval.id,
          outcome: 'SUCCESS',
          severity: 'INFO',
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
          metadata: { platform: args.platform, redactionCount: totalRedactions },
        });

        res.status(202).json({
          tool: toolName,
          status: 'PENDING_HUMAN_APPROVAL',
          redactionCount: totalRedactions,
          data: {
            approvalRequestId: approval.id,
            message:
              'Organization security policy requires human Administrator/Owner approval before AI-generated drafts are persisted.',
            payload: approval.payload,
          },
        });
        return;
      }

      const [draftPost] = await ctx.db
        .insert(posts)
        .values({
          organizationId: ctx.organizationId,
          socialAccountId: socialAccount.id,
          platform: args.platform,
          title: titleRedaction.redacted,
          content: contentRedaction.redacted,
          status: 'DRAFT',
          scheduledFor: args.suggestedScheduleFor ? new Date(args.suggestedScheduleFor) : null,
          tags: args.tags,
          createdBy: ctx.userId,
          updatedBy: ctx.userId,
          aiGenerated: true,
          approvalStatus: 'NOT_REQUIRED',
        })
        .returning();

      await ctx.db.insert(mcpToolInvocations).values({
        organizationId: ctx.organizationId,
        toolName,
        actorId: ctx.userId,
        actorEmail: ctx.userEmail,
        apiKeyId: ctx.apiKeyId ?? null,
        outcome: 'ALLOWED',
        requiredScope,
        redactionCount: totalRedactions,
        redactionCategories,
        durationMs: Date.now() - startedAt,
        sanitizedArgs: { platform: args.platform, socialAccountId: args.socialAccountId },
        resultSummary: `Created AI draft post ${draftPost.id}`,
        ipAddress: ctx.ipAddress,
      });

      await recordAuditLog({
        organizationId: ctx.organizationId,
        actorId: ctx.userId,
        actorEmail: ctx.userEmail,
        actorType: 'MCP_AGENT',
        action: 'mcp.tool.create_draft_post.created',
        resourceType: 'Post',
        resourceId: draftPost.id,
        outcome: 'SUCCESS',
        severity: 'INFO',
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      });

      res.status(201).json({
        tool: toolName,
        status: 'CREATED',
        redactionCount: totalRedactions,
        data: { postId: draftPost.id, title: draftPost.title, status: draftPost.status, aiGenerated: true },
      });
      return;
    }

    // TOOL 3: get_analytics
    if (toolName === 'get_analytics') {
      await requirePermission(ctx, 'analytics:read', 'AnalyticsSnapshot');
      const args = await parseValidatedBody(req, mcpGetAnalyticsSchema, {
        organizationId: ctx.organizationId,
        actorId: ctx.userId,
        actorEmail: ctx.userEmail,
      });

      const since = new Date(Date.now() - args.days * 24 * 60 * 60 * 1000);
      const extra = args.platform
        ? and(gte(analyticsSnapshots.date, since), eq(analyticsSnapshots.platform, args.platform))
        : gte(analyticsSnapshots.date, since);

      const snaps = await ctx.db
        .select()
        .from(analyticsSnapshots)
        .where(ctx.tenant.whereOrg(analyticsSnapshots, extra));

      let impressions = 0,
        reach = 0,
        likes = 0,
        comments = 0,
        shares = 0,
        clicks = 0;
      const byPlatform: Record<string, { impressions: number; engagements: number; clicks: number }> = {};

      for (const s of snaps) {
        impressions += s.impressions;
        reach += s.reach;
        likes += s.likes;
        comments += s.comments;
        shares += s.shares;
        clicks += s.clicks;
        const p = byPlatform[s.platform] ?? { impressions: 0, engagements: 0, clicks: 0 };
        p.impressions += s.impressions;
        p.engagements += s.likes + s.comments + s.shares;
        p.clicks += s.clicks;
        byPlatform[s.platform] = p;
      }

      const engagements = likes + comments + shares;
      const payload = {
        rangeDays: args.days,
        platformFilter: args.platform ?? 'all',
        totals: {
          impressions,
          reach,
          engagements,
          likes,
          comments,
          shares,
          clicks,
          engagementRate: impressions > 0 ? Number(((engagements / impressions) * 100).toFixed(2)) : 0,
        },
        byPlatform,
      };

      await ctx.db.insert(mcpToolInvocations).values({
        organizationId: ctx.organizationId,
        toolName,
        actorId: ctx.userId,
        actorEmail: ctx.userEmail,
        apiKeyId: ctx.apiKeyId ?? null,
        outcome: 'ALLOWED',
        requiredScope,
        durationMs: Date.now() - startedAt,
        sanitizedArgs: args,
        resultSummary: `Aggregated ${snaps.length} snapshots across ${args.days}d`,
        ipAddress: ctx.ipAddress,
      });

      await recordAuditLog({
        organizationId: ctx.organizationId,
        actorId: ctx.userId,
        actorEmail: ctx.userEmail,
        actorType: 'MCP_AGENT',
        action: `mcp.tool.${toolName}`,
        resourceType: 'AnalyticsSnapshot',
        outcome: 'SUCCESS',
        severity: 'INFO',
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
        metadata: { days: args.days, platform: args.platform ?? 'all' },
      });

      res.json({ tool: toolName, organizationId: ctx.organizationId, redactionCount: 0, data: payload });
      return;
    }

    // TOOL 4: suggest_post_improvements
    await requirePermission(ctx, 'posts:read', 'Post');
    const args = await parseValidatedBody(req, mcpSuggestImprovementsSchema, {
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
    });

    let rawContent = args.draftContent ?? '';
    let platform = args.platform;

    if (args.postId) {
      const post = await requireTenantResource(ctx, posts, args.postId, 'Post');
      rawContent = post.content;
      platform = post.platform;
    }

    if (!rawContent.trim()) {
      throw new ValidationError('No post content available to analyze');
    }

    const injection = analyzePromptInjection(rawContent);
    if (injection.detected) {
      await recordSecurityEvent({
        organizationId: ctx.organizationId,
        type: 'PROMPT_INJECTION_BLOCKED',
        severity: injection.severity === 'CRITICAL' ? 'CRITICAL' : 'HIGH',
        actorId: ctx.userId,
        actorEmail: ctx.userEmail,
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
        summary: `Blocked indirect/direct prompt injection in '${toolName}' (score: ${injection.riskScore})`,
        details: {
          toolName,
          postId: args.postId ?? null,
          matchedPatterns: injection.matchedPatterns,
          riskScore: injection.riskScore,
        },
      });
      await ctx.db.insert(mcpToolInvocations).values({
        organizationId: ctx.organizationId,
        toolName,
        actorId: ctx.userId,
        actorEmail: ctx.userEmail,
        apiKeyId: ctx.apiKeyId ?? null,
        outcome: 'BLOCKED_INJECTION',
        requiredScope,
        injectionRiskScore: injection.riskScore,
        durationMs: Date.now() - startedAt,
        sanitizedArgs: { postId: args.postId ?? null, platform, goal: args.goal },
        resultSummary: `Blocked prompt injection (${injection.matchedPatterns.join(', ')})`,
        ipAddress: ctx.ipAddress,
      });
      await recordAuditLog({
        organizationId: ctx.organizationId,
        actorId: ctx.userId,
        actorEmail: ctx.userEmail,
        actorType: 'MCP_AGENT',
        action: 'mcp.tool.suggest_post_improvements.blocked_injection',
        resourceType: 'Post',
        resourceId: args.postId ?? null,
        outcome: 'DENIED',
        severity: 'HIGH',
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
        metadata: { matchedPatterns: injection.matchedPatterns, riskScore: injection.riskScore },
      });
      throw new SecurityViolationError(
        'Content contains suspected prompt-injection directives and was blocked by AI safety controls',
        'PROMPT_INJECTION_BLOCKED',
        400
      );
    }

    const redaction = redactText(injection.sanitizedContent, { redactEmails: true });
    if (redaction.redactionCount > 0) {
      await recordSecurityEvent({
        organizationId: ctx.organizationId,
        type: 'SENSITIVE_DATA_REDACTED',
        severity: 'MEDIUM',
        actorId: ctx.userId,
        actorEmail: ctx.userEmail,
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
        summary: `Redacted ${redaction.redactionCount} secret/PII item(s) inside '${toolName}' input`,
        details: { toolName, categories: redaction.categories, redactionCount: redaction.redactionCount },
      });
    }

    const [byokConfig] = await ctx.db
      .select()
      .from(aiProviderConfigs)
      .where(ctx.tenant.whereOrg(aiProviderConfigs))
      .limit(1);

    let engine = 'local-heuristic';
    let analysis = generateSafePostSuggestions(redaction.redacted, platform, args.goal);

    if (byokConfig) {
      try {
        const decryptedKey = decryptSecret(byokConfig.encryptedApiKey);
        analysis = await generateLlmPostSuggestions(
          {
            provider: byokConfig.provider,
            model: byokConfig.model,
            apiKey: decryptedKey,
          },
          redaction.redacted,
          platform,
          args.goal
        );
        engine = `byok:${byokConfig.provider}:${byokConfig.model}`;
      } catch {
        engine = `local-heuristic (fallback from ${byokConfig.provider})`;
      }
    }

    const safeOutput = redactDeep(analysis, { redactEmails: true });

    await ctx.db.insert(mcpToolInvocations).values({
      organizationId: ctx.organizationId,
      toolName,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
      apiKeyId: ctx.apiKeyId ?? null,
      outcome: 'ALLOWED',
      requiredScope,
      redactionCount: redaction.redactionCount + safeOutput.redactionCount,
      redactionCategories: Array.from(new Set([...redaction.categories, ...safeOutput.categories])),
      injectionRiskScore: injection.riskScore,
      durationMs: Date.now() - startedAt,
      sanitizedArgs: { postId: args.postId ?? null, platform, goal: args.goal },
      resultSummary: `Generated ${analysis.recommendations.length} safe improvement suggestion(s)`,
      ipAddress: ctx.ipAddress,
    });

    await recordAuditLog({
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
      actorType: 'MCP_AGENT',
      action: `mcp.tool.${toolName}`,
      resourceType: 'Post',
      resourceId: args.postId ?? null,
      outcome: 'SUCCESS',
      severity: 'INFO',
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      metadata: { goal: args.goal, platform, redactionCount: redaction.redactionCount },
    });

    res.json({
      tool: toolName,
      engine,
      organizationId: ctx.organizationId,
      redactionCount: redaction.redactionCount + safeOutput.redactionCount,
      redactionCategories: redaction.categories,
      untrustedInputBoundary: wrapUntrustedContent(
        redaction.redacted,
        args.postId ? `post:${args.postId}` : 'draft'
      ),
      data: safeOutput.redacted,
    });
  })
);

export const aiApprovalsRouter = Router();

aiApprovalsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req, { requireCsrf: false });
    setRateLimitHeaders(res, ctx.rateLimitHeaders);
    await requirePermission(ctx, 'ai:read', 'AiApprovalRequest');

    const [approvals, invocations, [org]] = await Promise.all([
      ctx.db
        .select()
        .from(aiApprovalRequests)
        .where(ctx.tenant.whereOrg(aiApprovalRequests))
        .orderBy(desc(aiApprovalRequests.createdAt))
        .limit(40),
      ctx.db
        .select()
        .from(mcpToolInvocations)
        .where(ctx.tenant.whereOrg(mcpToolInvocations))
        .orderBy(desc(mcpToolInvocations.createdAt))
        .limit(50),
      ctx.db
        .select({ securitySettings: organizations.securitySettings })
        .from(organizations)
        .where(eq(organizations.id, ctx.organizationId))
        .limit(1),
    ]);

    res.json({
      policy: {
        requireHumanApprovalForAiDrafts:
          org?.securitySettings.requireHumanApprovalForAiDrafts ?? true,
      },
      approvals: approvals.map((a) => ({
        id: a.id,
        toolName: a.toolName,
        requestedByEmail: a.requestedByEmail,
        payload: a.payload,
        rationale: a.rationale,
        status: a.status === 'PENDING' && a.expiresAt <= new Date() ? 'EXPIRED' : a.status,
        reviewedByEmail: a.reviewedByEmail,
        reviewedAt: a.reviewedAt ? a.reviewedAt.toISOString() : null,
        reviewNote: a.reviewNote,
        resultingPostId: a.resultingPostId,
        expiresAt: a.expiresAt.toISOString(),
        createdAt: a.createdAt.toISOString(),
      })),
      invocations: invocations.map((m) => ({
        id: m.id,
        toolName: m.toolName,
        actorEmail: m.actorEmail,
        outcome: m.outcome,
        requiredScope: m.requiredScope,
        redactionCount: m.redactionCount,
        redactionCategories: m.redactionCategories,
        injectionRiskScore: m.injectionRiskScore,
        durationMs: m.durationMs,
        resultSummary: m.resultSummary,
        createdAt: m.createdAt.toISOString(),
      })),
    });
  })
);

aiApprovalsRouter.post(
  '/:id/decision',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req, { allowApiKey: false, allowOAuth: false });
    setRateLimitHeaders(res, ctx.rateLimitHeaders);
    await requirePermission(ctx, 'ai:approve', 'AiApprovalRequest');

    const body = await parseValidatedBody(req, aiApprovalDecisionSchema, {
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
    });

    const approval = await requireTenantResource(
      ctx,
      aiApprovalRequests,
      req.params.id,
      'AiApprovalRequest'
    );

    if (approval.status !== 'PENDING') {
      throw new ConflictError(`Approval request is already ${approval.status}`);
    }
    if (approval.expiresAt <= new Date()) {
      await ctx.db
        .update(aiApprovalRequests)
        .set({ status: 'EXPIRED', updatedAt: new Date() })
        .where(ctx.tenant.whereIdInOrg(aiApprovalRequests, approval.id)!);
      throw new ConflictError('Approval request has expired');
    }

    let createdPostId: string | null = null;

    if (body.decision === 'APPROVE') {
      const socialAccount = await requireTenantResource(
        ctx,
        socialAccounts,
        approval.payload.socialAccountId,
        'SocialAccount'
      );

      const [createdPost] = await ctx.db
        .insert(posts)
        .values({
          organizationId: ctx.organizationId,
          socialAccountId: socialAccount.id,
          platform: approval.payload.platform,
          title: approval.payload.title,
          content: approval.payload.content,
          status: approval.payload.suggestedScheduleFor ? 'SCHEDULED' : 'DRAFT',
          scheduledFor: approval.payload.suggestedScheduleFor
            ? new Date(approval.payload.suggestedScheduleFor)
            : null,
          tags: approval.payload.tags,
          createdBy: approval.requestedByUserId,
          updatedBy: ctx.userId,
          aiGenerated: true,
          approvalStatus: 'APPROVED',
          aiApprovalRequestId: approval.id,
        })
        .returning();

      createdPostId = createdPost.id;
    }

    const nextStatus = body.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
    const [updated] = await ctx.db
      .update(aiApprovalRequests)
      .set({
        status: nextStatus,
        reviewedBy: ctx.userId,
        reviewedByEmail: ctx.userEmail,
        reviewedAt: new Date(),
        reviewNote: body.note ?? null,
        resultingPostId: createdPostId,
        updatedAt: new Date(),
      })
      .where(ctx.tenant.whereIdInOrg(aiApprovalRequests, approval.id)!)
      .returning();

    await recordAuditLog({
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
      actorType: ctx.actorType,
      action: body.decision === 'APPROVE' ? 'ai.approval.approved' : 'ai.approval.rejected',
      resourceType: 'AiApprovalRequest',
      resourceId: updated.id,
      outcome: 'SUCCESS',
      severity: 'MEDIUM',
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      metadata: {
        toolName: approval.toolName,
        requestedByEmail: approval.requestedByEmail,
        resultingPostId: createdPostId,
        note: body.note ?? null,
      },
    });

    res.json({
      approval: {
        id: updated.id,
        status: updated.status,
        reviewedByEmail: updated.reviewedByEmail,
        reviewedAt: updated.reviewedAt?.toISOString() ?? null,
        reviewNote: updated.reviewNote,
        resultingPostId: createdPostId,
      },
    });
  })
);

export const aiProviderRouter = Router();

aiProviderRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req, { requireCsrf: false });
    setRateLimitHeaders(res, ctx.rateLimitHeaders);
    await requirePermission(ctx, 'ai:read', 'AiProviderConfig');

    const startOfDay = new Date();
    startOfDay.setUTCHours(0, 0, 0, 0);

    const [[cfg], [org], [{ usedToday }]] = await Promise.all([
      ctx.db
        .select()
        .from(aiProviderConfigs)
        .where(ctx.tenant.whereOrg(aiProviderConfigs))
        .limit(1),
      ctx.db
        .select({ securitySettings: organizations.securitySettings })
        .from(organizations)
        .where(eq(organizations.id, ctx.organizationId))
        .limit(1),
      ctx.db
        .select({ usedToday: count() })
        .from(mcpToolInvocations)
        .where(ctx.tenant.whereOrg(mcpToolInvocations, gte(mcpToolInvocations.createdAt, startOfDay))),
    ]);

    const dailyLimit = org?.securitySettings.dailyAiRequestLimit ?? 50;

    if (!cfg) {
      res.json({ configured: false, config: null, quota: { usedToday, dailyLimit } });
      return;
    }

    res.json({
      configured: true,
      config: {
        provider: cfg.provider,
        model: cfg.model,
        keyPrefix: cfg.keyPrefix,
        keyLastFour: cfg.keyLastFour,
        updatedAt: cfg.updatedAt.toISOString(),
      },
      quota: { usedToday, dailyLimit },
    });
  })
);

aiProviderRouter.post(
  '/test',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req, { allowApiKey: false, allowOAuth: false });
    setRateLimitHeaders(res, ctx.rateLimitHeaders);
    await requirePermission(ctx, 'org:update', 'AiProviderConfig');

    const body = await parseValidatedBody(req, upsertAiProviderConfigSchema, {
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
    });

    const model = body.model?.trim() || DEFAULT_LLM_MODELS[body.provider];
    try {
      const result = await testLlmConnection({
        provider: body.provider,
        model,
        apiKey: body.apiKey,
      });
      res.json({ ok: true, provider: body.provider, model, latencyMs: result.latencyMs });
    } catch (err) {
      res.status(400).json({
        ok: false,
        provider: body.provider,
        model,
        error: err instanceof Error ? err.message : 'Connection test failed',
      });
    }
  })
);

aiProviderRouter.post(
  '/generate-draft',
  asyncHandler(async (req, res) => {
    const startedAt = Date.now();
    const ctx = await authenticateRequest(req, { rateLimitPolicy: 'mcp' });
    setRateLimitHeaders(res, ctx.rateLimitHeaders);
    await requirePermission(ctx, 'ai:invoke', 'McpTool');

    const body = await parseValidatedBody(req, generateAiDraftSchema, {
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
    });

    const startOfDay = new Date();
    startOfDay.setUTCHours(0, 0, 0, 0);
    const [[org], [{ usedToday }]] = await Promise.all([
      ctx.db
        .select({ securitySettings: organizations.securitySettings })
        .from(organizations)
        .where(eq(organizations.id, ctx.organizationId))
        .limit(1),
      ctx.db
        .select({ usedToday: count() })
        .from(mcpToolInvocations)
        .where(ctx.tenant.whereOrg(mcpToolInvocations, gte(mcpToolInvocations.createdAt, startOfDay))),
    ]);
    const dailyLimit = org?.securitySettings.dailyAiRequestLimit ?? 50;
    if (usedToday >= dailyLimit) {
      throw new RateLimitError(
        3600,
        `Organization daily AI quota exceeded (${usedToday}/${dailyLimit}). Adjust limit in Settings.`
      );
    }

    const injection = analyzePromptInjection(body.brief);
    if (injection.detected) {
      await recordSecurityEvent({
        organizationId: ctx.organizationId,
        type: 'PROMPT_INJECTION_BLOCKED',
        severity: injection.severity === 'CRITICAL' ? 'CRITICAL' : 'HIGH',
        actorId: ctx.userId,
        actorEmail: ctx.userEmail,
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
        summary: `Blocked prompt injection in AI draft generator (score: ${injection.riskScore})`,
        details: { matchedPatterns: injection.matchedPatterns, riskScore: injection.riskScore },
      });
      throw new SecurityViolationError(
        'Brief blocked by AI prompt-injection firewall',
        'PROMPT_INJECTION_BLOCKED',
        400
      );
    }

    const redaction = redactText(injection.sanitizedContent, { redactEmails: true });
    const [byokConfig] = await ctx.db
      .select()
      .from(aiProviderConfigs)
      .where(ctx.tenant.whereOrg(aiProviderConfigs))
      .limit(1);

    let engine = 'local-heuristic';
    let draft = {
      title: redaction.redacted.slice(0, 72),
      content: `${redaction.redacted}\n\nEngineered with zero-trust multi-tenant security and human-in-the-loop governance. What practices does your team rely on?\n\n#AppSec #CloudSecurity`,
      tags: ['security', 'engineering', body.platform],
    };

    if (byokConfig) {
      try {
        draft = await generateLlmDraftFromBrief(
          {
            provider: byokConfig.provider,
            model: byokConfig.model,
            apiKey: decryptSecret(byokConfig.encryptedApiKey),
          },
          redaction.redacted,
          body.platform,
          body.tone
        );
        engine = `byok:${byokConfig.provider}:${byokConfig.model}`;
      } catch {
        engine = `local-heuristic (fallback from ${byokConfig.provider})`;
      }
    }

    const safeDraft = redactDeep(draft, { redactEmails: true });
    await ctx.db.insert(mcpToolInvocations).values({
      organizationId: ctx.organizationId,
      toolName: 'generate_draft_from_brief',
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
      apiKeyId: ctx.apiKeyId ?? null,
      outcome: 'ALLOWED',
      requiredScope: 'ai:suggest',
      redactionCount: redaction.redactionCount + safeDraft.redactionCount,
      durationMs: Date.now() - startedAt,
      sanitizedArgs: { platform: body.platform, tone: body.tone },
      resultSummary: `Generated draft via ${engine}`,
      ipAddress: ctx.ipAddress,
    });

    res.json({
      engine,
      redactionCount: redaction.redactionCount + safeDraft.redactionCount,
      draft: safeDraft.redacted,
    });
  })
);

aiProviderRouter.put(
  '/',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req, { allowApiKey: false, allowOAuth: false });
    setRateLimitHeaders(res, ctx.rateLimitHeaders);
    await requirePermission(ctx, 'org:update', 'AiProviderConfig');

    const body = await parseValidatedBody(req, upsertAiProviderConfigSchema, {
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
    });

    const model = body.model?.trim() || DEFAULT_LLM_MODELS[body.provider];
    const encryptedApiKey = encryptSecret(body.apiKey);
    const keyPrefix = body.apiKey.slice(0, 6);
    const keyLastFour = body.apiKey.slice(-4);

    const [existing] = await ctx.db
      .select({ id: aiProviderConfigs.id })
      .from(aiProviderConfigs)
      .where(ctx.tenant.whereOrg(aiProviderConfigs))
      .limit(1);

    let saved;
    if (existing) {
      [saved] = await ctx.db
        .update(aiProviderConfigs)
        .set({
          provider: body.provider,
          model,
          encryptedApiKey,
          keyPrefix,
          keyLastFour,
          configuredBy: ctx.userId,
          updatedAt: new Date(),
        })
        .where(ctx.tenant.whereIdInOrg(aiProviderConfigs, existing.id)!)
        .returning();
    } else {
      [saved] = await ctx.db
        .insert(aiProviderConfigs)
        .values({
          organizationId: ctx.organizationId,
          provider: body.provider,
          model,
          encryptedApiKey,
          keyPrefix,
          keyLastFour,
          configuredBy: ctx.userId,
        })
        .returning();
    }

    await recordAuditLog({
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
      actorType: ctx.actorType,
      action: 'ai.provider.configured',
      resourceType: 'AiProviderConfig',
      resourceId: saved.id,
      outcome: 'SUCCESS',
      severity: 'MEDIUM',
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      metadata: { provider: saved.provider, model: saved.model, keyLastFour: saved.keyLastFour },
    });

    res.json({
      configured: true,
      config: {
        provider: saved.provider,
        model: saved.model,
        keyPrefix: saved.keyPrefix,
        keyLastFour: saved.keyLastFour,
        updatedAt: saved.updatedAt.toISOString(),
      },
    });
  })
);

aiProviderRouter.delete(
  '/',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req, { allowApiKey: false, allowOAuth: false });
    setRateLimitHeaders(res, ctx.rateLimitHeaders);
    await requirePermission(ctx, 'org:update', 'AiProviderConfig');

    const deleted = await ctx.db
      .delete(aiProviderConfigs)
      .where(ctx.tenant.whereOrg(aiProviderConfigs))
      .returning({ id: aiProviderConfigs.id, provider: aiProviderConfigs.provider });

    if (deleted.length > 0) {
      await recordAuditLog({
        organizationId: ctx.organizationId,
        actorId: ctx.userId,
        actorEmail: ctx.userEmail,
        actorType: ctx.actorType,
        action: 'ai.provider.removed',
        resourceType: 'AiProviderConfig',
        resourceId: deleted[0].id,
        outcome: 'SUCCESS',
        severity: 'MEDIUM',
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
        metadata: { provider: deleted[0].provider },
      });
    }

    res.json({ configured: false, config: null });
  })
);
