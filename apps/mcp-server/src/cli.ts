import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createSocialGuardMcpServer } from './server';

async function main() {
  // Architectural guard: MCP server must NEVER be started with database credentials
  if (process.env.DATABASE_URL) {
    console.error(
      '[SocialGuard MCP Security Warning] DATABASE_URL detected in MCP process environment. Ignoring — MCP server operates strictly over authenticated Express REST APIs.'
    );
  }

  const apiBaseUrl = process.env.SOCIALGUARD_API_URL || 'http://127.0.0.1:4000';
  const apiKey = process.env.SOCIALGUARD_MCP_API_KEY || '';

  if (!apiKey) {
    console.error(
      'Missing SOCIALGUARD_MCP_API_KEY environment variable. Create a scoped MCP Agent key in SocialGuard > AI Agents.'
    );
    process.exit(1);
  }

  const server = createSocialGuardMcpServer({ apiBaseUrl, apiKey });
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`[SocialGuard MCP] Connected via stdio -> API ${apiBaseUrl}`);
}

main().catch((err) => {
  console.error('[SocialGuard MCP] Fatal error:', err);
  process.exit(1);
});
