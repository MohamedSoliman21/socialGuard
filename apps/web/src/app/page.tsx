import Link from 'next/link';
import {
  ArrowRight,
  Bot,
  Code2,
  KeyRound,
  Lock,
  ShieldCheck,
  Terminal,
  Users,
} from 'lucide-react';
import { SocialGuardLogo } from '@/components/brand-logo';
import { PreferencesControls } from '@/components/preferences-controls';
import { Button } from '@/components/ui/button';

const CAPABILITIES = [
  {
    index: '01',
    tag: 'TENANTSCOPE + RLS',
    icon: Lock,
    title: 'Strict Multi-Tenant Isolation',
    description:
      'Every PostgreSQL Drizzle query binds through TenantScope with server-side membership checks, uniform 404 anti-IDOR responses, and defense-in-depth RLS policies.',
  },
  {
    index: '02',
    tag: 'RBAC ∩ OAUTH',
    icon: Users,
    title: '4-Tier Server-Enforced RBAC',
    description:
      'Owner, Admin, Editor, and Viewer permissions intersect dynamically with least-privilege token scopes across every REST route, GraphQL resolver, and MCP tool.',
  },
  {
    index: '03',
    tag: 'PKCE + GRAPHQL',
    icon: Code2,
    title: 'Hardened REST & GraphQL APIs',
    description:
      'OAuth 2.0/OIDC with PKCE S256, double-submit CSRF, sliding-window rate limits, and GraphQL AST depth (5), complexity (150), and alias (10) guards.',
  },
  {
    index: '04',
    tag: 'MCP SANDBOX',
    icon: Bot,
    title: 'Least-Privilege MCP AI Agents',
    description:
      'Standalone MCP server holds zero database credentials, enforces prompt-injection firewalling, redacts secrets/PII, and gates drafts behind human approval.',
  },
  {
    index: '05',
    tag: 'SHA-256 CHAIN',
    icon: ShieldCheck,
    title: 'Tamper-Evident Audit Ledger',
    description:
      'Sequential SHA-256 hash-chained audit logs, real-time anomaly alerting, session inventory revocation, and cryptographic chain verification in Security Center.',
  },
  {
    index: '06',
    tag: 'AES-256-GCM',
    icon: KeyRound,
    title: 'Zero-Trust Credential Lifecycle',
    description:
      'Scrypt password hashing with timing protection, AES-256-GCM encrypted social OAuth tokens, one-time API key reveal with SHA-256 storage, and instant rotation.',
  },
];

const ARCHITECTURE_LAYERS = [
  {
    pkg: '@socialguard/web',
    role: 'Next.js UI Proxy',
    boundary: 'Zero DB drivers · Cookie + CSRF',
    status: 'ISOLATED',
  },
  {
    pkg: '@socialguard/mcp-server',
    role: 'Standalone AI Tools',
    boundary: 'Zero DB creds · sg_agent_* only',
    status: 'SCOPED',
  },
  {
    pkg: '@socialguard/api',
    role: 'Express Policy Gate',
    boundary: 'RBAC ∩ Scopes · Helmet · Rate Limit',
    status: 'ENFORCED',
  },
  {
    pkg: '@socialguard/db',
    role: 'PostgreSQL + Drizzle',
    boundary: 'TenantScope UUIDs · RLS · Audit Chain',
    status: 'VERIFIED',
  },
];

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-[#F7F6F3] text-[#141413]">
      {/* Architectural Top Navigation */}
      <header className="sticky top-0 z-20 border-b border-[#E5E2DC] bg-[#F7F6F3]/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between px-4 sm:px-6 lg:px-8">
          <Link href="/" className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C4D] rounded-md">
            <SocialGuardLogo markSize={30} />
          </Link>

          <nav className="hidden md:flex items-center gap-7 text-[13px] font-medium text-[#57554F]">
            <a href="#architecture" className="hover:text-[#141413] transition-colors">
              Trust Boundaries
            </a>
            <a href="#controls" className="hover:text-[#141413] transition-colors">
              Security Controls
            </a>
            <a href="#tenants" className="hover:text-[#141413] transition-colors">
              Demo Tenants
            </a>
          </nav>

          <div className="flex items-center gap-2.5">
            <PreferencesControls />
            <Button variant="ghost" size="sm" asChild>
              <Link href="/login">Sign In</Link>
            </Button>
            <Button variant="ink" size="sm" asChild>
              <Link href="/register">
                Create Workspace
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </div>
        </div>
      </header>

      <main>
        {/* Asymmetric Split Hero */}
        <section id="architecture" className="border-b border-[#E5E2DC]">
          <div className="mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-8 py-14 lg:py-20">
            <div className="grid gap-12 lg:grid-cols-12 lg:items-center">
              {/* Left Column: Editorial Positioning */}
              <div className="lg:col-span-6 space-y-6">
                <div className="inline-flex items-center gap-2 font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-[#0F5C4D]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#0F5C4D]" />
                  Multi-Tenant Social Ops · Zero-Trust Architecture
                </div>

                <h1 className="text-[36px] sm:text-[46px] font-semibold tracking-[-0.03em] leading-[1.08] text-[#141413]">
                  Social media operations behind verifiable trust boundaries.
                </h1>

                <p className="text-[15px] sm:text-base leading-[1.65] text-[#57554F] max-w-xl">
                  SocialGuard pairs multi-tenant publishing workflows with production application
                  security: isolated PostgreSQL tenant scopes, server-enforced RBAC, OAuth 2.0 with
                  PKCE, hardened GraphQL, tamper-evident audit chains, and human-gated MCP AI
                  agents.
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <Button size="lg" asChild>
                    <Link href="/login">
                      Open Security Dashboard
                      <ArrowRight className="h-4 w-4" />
                    </Link>
                  </Button>
                  <Button size="lg" variant="outline" asChild>
                    <Link href="/register">Create Organization</Link>
                  </Button>
                </div>

                {/* Spec Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-6 border-t border-[#E5E2DC]">
                  <div>
                    <p className="font-mono text-xs font-semibold text-[#141413]">4-Tier RBAC</p>
                    <p className="text-[11px] text-[#716E67] mt-0.5">Role ∩ Token Scope</p>
                  </div>
                  <div>
                    <p className="font-mono text-xs font-semibold text-[#141413]">PKCE S256</p>
                    <p className="text-[11px] text-[#716E67] mt-0.5">OAuth 2.0 & OIDC</p>
                  </div>
                  <div>
                    <p className="font-mono text-xs font-semibold text-[#141413]">Zero-DB MCP</p>
                    <p className="text-[11px] text-[#716E67] mt-0.5">Human Approval Gate</p>
                  </div>
                  <div>
                    <p className="font-mono text-xs font-semibold text-[#141413]">SHA-256</p>
                    <p className="text-[11px] text-[#716E67] mt-0.5">Chained Audit Logs</p>
                  </div>
                </div>
              </div>

              {/* Right Column: Framed Security Architecture & Request Trace Inspector */}
              <div className="lg:col-span-6">
                <div className="rounded-lg border border-[#2A2C2A] bg-[#151615] text-[#F5F4F0] shadow-elevated overflow-hidden">
                  {/* Window Header */}
                  <div className="flex items-center justify-between border-b border-[#262826] bg-[#1B1D1C] px-4 py-2.5">
                    <div className="flex items-center gap-2 font-mono text-[11px] text-[#A8A69F]">
                      <Terminal className="h-3.5 w-3.5 text-[#34D399]" />
                      <span>trust-boundary.inspect</span>
                    </div>
                    <span className="inline-flex items-center gap-1.5 rounded border border-[#25443A] bg-[#132922] px-2 py-0.5 font-mono text-[10px] font-medium text-[#5EEAD4]">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#34D399]" />
                      CHAIN INTACT
                    </span>
                  </div>

                  {/* Monorepo Package Boundary Matrix */}
                  <div className="p-4 sm:p-5 space-y-4 architectural-grid-dark">
                    <div>
                      <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#8C8A82] mb-2.5">
                        Package-Level Trust Boundaries
                      </p>
                      <div className="divide-y divide-[#252725] rounded-md border border-[#272927] bg-[#111211]/90">
                        {ARCHITECTURE_LAYERS.map((layer) => (
                          <div key={layer.pkg} className="px-3.5 py-2.5 text-xs space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <div className="min-w-0 truncate">
                                <span className="font-mono text-[12px] font-medium text-[#F5F4F0]">
                                  {layer.pkg}
                                </span>
                                <span className="ml-2 text-[11px] text-[#8C8A82]">
                                  {layer.role}
                                </span>
                              </div>
                              <span className="shrink-0 rounded bg-[#1A2D27] px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-[#5EEAD4]">
                                {layer.status}
                              </span>
                            </div>
                            <p className="font-mono text-[10.5px] text-[#9E9C94]">
                              {layer.boundary}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Live-Style Policy Decision Trace */}
                    <div className="rounded-md border border-[#272927] bg-[#111211]/95 p-3.5 font-mono text-[11px] leading-relaxed">
                      <div className="flex items-center justify-between text-[#8C8A82] pb-2 mb-2 border-b border-[#222422]">
                        <span>POST /api/v1/mcp/tools/create_draft_post</span>
                        <span className="text-[#5EEAD4]">202 ACCEPTED</span>
                      </div>
                      <div className="space-y-1 text-[#C8C6BE]">
                        <div className="flex justify-between gap-3">
                          <span className="text-[#8C8A82]">tenant_scope</span>
                          <span className="text-[#F5F4F0]">acme-cloud-corp (RLS active)</span>
                        </div>
                        <div className="flex justify-between gap-3">
                          <span className="text-[#8C8A82]">effective_authz</span>
                          <span className="text-[#F5F4F0]">EDITOR ∩ posts:write_draft</span>
                        </div>
                        <div className="flex justify-between gap-3">
                          <span className="text-[#8C8A82]">prompt_firewall</span>
                          <span className="text-[#34D399]">PASSED · 0 secrets redacted</span>
                        </div>
                        <div className="flex justify-between gap-3">
                          <span className="text-[#8C8A82]">approval_policy</span>
                          <span className="text-[#F5B951]">HUMAN_APPROVAL_QUEUED</span>
                        </div>
                        <div className="flex justify-between gap-3">
                          <span className="text-[#8C8A82]">audit_sha256</span>
                          <span className="text-[#A8A69F]">9f4e2c1b84d0…a91c</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Architectural Specification Grid (6 Security Pillars) */}
        <section id="controls" className="mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-8 py-16 lg:py-20">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-10">
            <div className="max-w-2xl">
              <p className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-[#0F5C4D]">
                Defense-in-Depth Architecture
              </p>
              <h2 className="mt-2 text-2xl sm:text-[30px] font-semibold tracking-[-0.025em] text-[#141413]">
                Six enforceable control planes across the full stack.
              </h2>
            </div>
            <p className="text-xs text-[#66635C] max-w-sm leading-relaxed">
              Verified continuously by Semgrep SAST rules, adversarial Vitest + Supertest IDOR
              suites, and end-to-end Playwright workflows.
            </p>
          </div>

          <div className="grid gap-px bg-[#E5E2DC] border border-[#E5E2DC] rounded-lg overflow-hidden sm:grid-cols-2 lg:grid-cols-3 shadow-card">
            {CAPABILITIES.map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.index} className="bg-white p-6 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between mb-5">
                      <span className="font-mono text-[11px] font-medium text-[#716E67]">
                        {item.index} / {item.tag}
                      </span>
                      <div className="flex h-8 w-8 items-center justify-center rounded-md border border-[#E5E2DC] bg-[#F7F6F3] text-[#0F5C4D]">
                        <Icon className="h-4 w-4" />
                      </div>
                    </div>
                    <h3 className="text-[15px] font-semibold tracking-[-0.015em] text-[#141413]">
                      {item.title}
                    </h3>
                    <p className="mt-2 text-[13px] leading-relaxed text-[#57554F]">
                      {item.description}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Seeded Multi-Tenant Reviewer Environment Strip */}
        <section id="tenants" className="border-t border-[#E5E2DC] bg-white">
          <div className="mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-8 py-14">
            <div className="grid gap-8 lg:grid-cols-12 items-center">
              <div className="lg:col-span-5 space-y-2.5">
                <p className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-[#0F5C4D]">
                  Ready for Security Review
                </p>
                <h2 className="text-xl sm:text-2xl font-semibold tracking-[-0.02em] text-[#141413]">
                  Inspect two isolated tenants live.
                </h2>
                <p className="text-[13px] leading-relaxed text-[#57554F]">
                  Switch between Owner, Admin, Editor, and Viewer roles inside Acme Cloud Corp or
                  sign in as Helios Fintech to verify strict cross-tenant isolation and RBAC gates.
                </p>
              </div>

              <div className="lg:col-span-7 grid sm:grid-cols-2 gap-4">
                <div className="rounded-lg border border-[#E5E2DC] bg-[#F7F6F3] p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[13px] font-semibold text-[#141413]">
                      Acme Cloud Corp
                    </span>
                    <span className="font-mono text-[10px] uppercase text-[#0F5C4D] bg-[#EAF3F0] border border-[#B8DBD0] px-1.5 py-0.5 rounded">
                      Tenant A
                    </span>
                  </div>
                  <p className="font-mono text-[11px] text-[#57554F]">
                    alice@acmecloud.io · OWNER
                    <br />
                    dave@acmecloud.io · VIEWER
                  </p>
                </div>
                <div className="rounded-lg border border-[#E5E2DC] bg-[#F7F6F3] p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[13px] font-semibold text-[#141413]">
                      Helios Fintech
                    </span>
                    <span className="font-mono text-[10px] uppercase text-[#57554F] bg-white border border-[#DCD8CF] px-1.5 py-0.5 rounded">
                      Tenant B
                    </span>
                  </div>
                  <p className="font-mono text-[11px] text-[#57554F]">
                    eve@heliosfintech.io · OWNER
                    <br />
                    Embargoed drafts isolated via RLS
                  </p>
                </div>
                <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-3 pt-1">
                  <span className="font-mono text-xs text-[#66635C]">
                    Seeded reviewer password: <strong className="text-[#141413]">SocialGuard!2026</strong>
                  </span>
                  <Button asChild size="sm">
                    <Link href="/login">
                      Launch Demo Console
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#E5E2DC] bg-[#F7F6F3]">
        <div className="mx-auto flex flex-col sm:flex-row max-w-[1200px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-8 py-6">
          <SocialGuardLogo markSize={24} />
          <p className="font-mono text-[11px] text-[#716E67]">
            Next.js · Express · PostgreSQL · Drizzle · OAuth 2.0/OIDC · MCP SDK
          </p>
        </div>
      </footer>
    </div>
  );
}
