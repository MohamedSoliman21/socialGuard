import {
  redactDeep,
  type McpToolName,
} from '@socialguard/shared';

export interface SocialGuardApiClientConfig {
  apiBaseUrl: string;
  apiKey: string;
  /**
   * Optional custom fetch implementation (used in automated security tests
   * to route MCP server calls directly to in-process API handlers without a socket).
   */
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export interface ApiToolCallResponse {
  ok: boolean;
  status: number;
  body: Record<string, unknown>;
}

/**
 * Least-privilege HTTP client used exclusively by the SocialGuard MCP server.
 * Notice: This package holds ZERO database drivers and ZERO database credentials.
 * All tenant isolation, RBAC, scope checks, prompt-injection inspection, and audit logging
 * are enforced server-side by the SocialGuard API.
 */
export class SocialGuardApiClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(config: SocialGuardApiClientConfig) {
    if (!config.apiKey || (!config.apiKey.startsWith('sg_agent_') && !config.apiKey.startsWith('sg_live_'))) {
      throw new Error(
        'SOCIALGUARD_MCP_API_KEY must be a valid SocialGuard scoped API or Agent key'
      );
    }
    this.baseUrl = config.apiBaseUrl.replace(/\/+$/, '');
    this.apiKey = config.apiKey;
    this.fetchImpl = config.fetchImpl ?? fetch;
    this.timeoutMs = config.timeoutMs ?? 15_000;
  }

  async invokeTool(
    toolName: McpToolName,
    payload: Record<string, unknown>
  ): Promise<ApiToolCallResponse> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const url = `${this.baseUrl}/api/v1/mcp/tools/${encodeURIComponent(toolName)}`;
      const response = await this.fetchImpl(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
          'User-Agent': 'SocialGuard-MCP-Server/1.0',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      const rawBody = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      // Defense-in-depth secondary redaction pass before exposing anything to an AI client
      const { redacted } = redactDeep(rawBody, { redactEmails: true });

      return {
        ok: response.ok,
        status: response.status,
        body: redacted,
      };
    } finally {
      clearTimeout(timer);
    }
  }
}
