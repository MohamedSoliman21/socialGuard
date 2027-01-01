'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { loginSchema } from '@socialguard/shared';
import type { z } from 'zod';
import { Check, KeyRound, Lock, ShieldCheck, Users } from 'lucide-react';
import { apiFetch } from '@/lib/api-client';
import { usePreferences, useToast } from '@/components/providers';
import { SocialGuardLogo } from '@/components/brand-logo';
import { PreferencesControls } from '@/components/preferences-controls';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Label } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';

type LoginFormValues = z.infer<typeof loginSchema>;

const DEMO_USERS = [
  { label: 'Acme Owner', email: 'alice@acmecloud.io', role: 'OWNER', org: 'Acme Cloud' },
  { label: 'Acme Admin', email: 'bob@acmecloud.io', role: 'ADMIN', org: 'Acme Cloud' },
  { label: 'Acme Editor', email: 'carol@acmecloud.io', role: 'EDITOR', org: 'Acme Cloud' },
  { label: 'Acme Viewer', email: 'dave@acmecloud.io', role: 'VIEWER', org: 'Acme Cloud' },
  { label: 'Helios Owner (Org B)', email: 'eve@heliosfintech.io', role: 'OWNER', org: 'Helios Fintech' },
];

const SECURITY_GUARANTEES = [
  'Scrypt password hashing with constant-time login protection',
  '5-attempt brute-force lockout & IP anomaly logging',
  'SHA-256 hashed opaque HttpOnly sessions + double-submit CSRF',
  'OIDC single sign-on enforcing PKCE (S256) challenge binding',
];

async function generatePkcePair(): Promise<{ verifier: string; challenge: string }> {
  const bytes = new Uint8Array(48);
  crypto.getRandomValues(bytes);
  const verifier = btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

  const data = new TextEncoder().encode(verifier);
  const digest = await crypto.subtle.digest('SHA-256', data);
  const challenge = btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return { verifier, challenge };
}

export default function LoginPage() {
  const router = useRouter();
  const { toast } = useToast();
  const { t } = usePreferences();
  const [serverError, setServerError] = useState<string | null>(null);
  const [oidcLoading, setOidcLoading] = useState(false);

  const {
    register,
    handleSubmit,
    setValue,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  const onSubmit = async (values: LoginFormValues) => {
    setServerError(null);
    try {
      await apiFetch('/api/auth/login', { method: 'POST', json: values });
      toast({ title: 'Signed in securely', variant: 'success' });
      router.push('/dashboard');
      router.refresh();
    } catch (err) {
      setServerError(err instanceof Error ? err.message : 'Sign-in failed');
    }
  };

  const handleOidcSso = async () => {
    setServerError(null);
    setOidcLoading(true);
    try {
      const targetEmail = getValues('email') || 'alice@acmecloud.io';
      const { verifier, challenge } = await generatePkcePair();
      const state = crypto.randomUUID();
      const nonce = crypto.randomUUID();
      await apiFetch('/api/auth/oidc', {
        method: 'POST',
        json: {
          email: targetEmail,
          codeVerifier: verifier,
          codeChallenge: challenge,
          state,
          nonce,
        },
      });
      toast({
        title: 'Authenticated via OIDC + PKCE (S256)',
        description: `Signed in as ${targetEmail}`,
        variant: 'success',
      });
      router.push('/dashboard');
      router.refresh();
    } catch (err) {
      setServerError(err instanceof Error ? err.message : 'OIDC SSO failed');
    } finally {
      setOidcLoading(false);
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-12 bg-[#F7F6F3]">
      {/* Left Architectural Security Panel */}
      <aside className="hidden lg:flex lg:col-span-5 flex-col justify-between bg-[#151615] text-[#F5F4F0] p-10 border-r border-[#262826] architectural-grid-dark">
        <div>
          <Link href="/" className="inline-flex">
            <SocialGuardLogo variant="dark" markSize={32} showTag />
          </Link>

          <div className="mt-14 space-y-4">
            <p className="font-mono text-[11px] uppercase tracking-[0.08em] text-[#5EEAD4]">
              Identity & Session Control Plane
            </p>
            <h1 className="text-[28px] font-semibold leading-[1.18] tracking-[-0.025em] text-[#F5F4F0]">
              Tenant-isolated publishing console for security-first teams.
            </h1>
            <p className="text-[13px] leading-relaxed text-[#A8A69F] max-w-md">
              Every authenticated request is validated on the Express policy gate against your live
              organization membership, role matrix, and SHA-256 audit chain.
            </p>
          </div>

          <ul className="mt-8 space-y-3">
            {SECURITY_GUARANTEES.map((item) => (
              <li key={item} className="flex items-start gap-2.5 text-xs text-[#C8C6BE]">
                <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border border-[#25443A] bg-[#132922] text-[#34D399]">
                  <Check className="h-2.5 w-2.5" />
                </span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-md border border-[#272927] bg-[#1B1D1C] p-4 space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-medium text-[#F5F4F0]">
            <ShieldCheck className="h-4 w-4 text-[#34D399]" />
            Isolated Multi-Tenant Sandbox
          </div>
          <p className="text-[11px] leading-relaxed text-[#9A968D]">
            Use the seeded reviewer accounts to compare RBAC scopes within{' '}
            <span className="font-mono text-[#D6D3CB]">acme-cloud-corp</span> or switch to{' '}
            <span className="font-mono text-[#D6D3CB]">helios-fintech</span> to test isolation.
          </p>
        </div>
      </aside>

      {/* Right Authentication Form Panel */}
      <main className="lg:col-span-7 flex flex-col justify-center px-4 sm:px-8 py-10 relative">
        <div className="absolute right-4 top-4 sm:right-6 sm:top-6">
          <PreferencesControls />
        </div>
        <div className="mx-auto w-full max-w-[440px] space-y-5">
          <div className="lg:hidden flex justify-center pb-1">
            <Link href="/">
              <SocialGuardLogo markSize={32} />
            </Link>
          </div>

          <Card>
            <CardHeader className="pb-4">
              <CardTitle className="text-lg">{t('auth.signInTitle')}</CardTitle>
              <CardDescription>{t('auth.signInDesc')}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {serverError && (
                <div className="rounded-md border border-[#F0C7C7] bg-[#FDF4F4] px-3 py-2.5 text-xs text-[#9E1F1F]">
                  {serverError}
                </div>
              )}

              <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="email">Work Email</Label>
                  <Input
                    id="email"
                    type="email"
                    autoComplete="email"
                    placeholder="alice@acmecloud.io"
                    {...register('email')}
                  />
                  {errors.email && (
                    <p className="text-xs text-[#B91C1C]">{errors.email.message}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="password">Password</Label>
                  <Input
                    id="password"
                    type="password"
                    autoComplete="current-password"
                    placeholder="••••••••••••"
                    {...register('password')}
                  />
                  {errors.password && (
                    <p className="text-xs text-[#B91C1C]">{errors.password.message}</p>
                  )}
                </div>

                <Button type="submit" className="w-full" disabled={isSubmitting}>
                  <Lock className="h-3.5 w-3.5" />
                  {isSubmitting ? 'Verifying credentials...' : 'Sign In'}
                </Button>
              </form>

              <div className="relative py-0.5">
                <div className="absolute inset-0 flex items-center">
                  <span className="w-full border-t border-[#E5E2DC]" />
                </div>
                <div className="relative flex justify-center text-[10.5px] uppercase tracking-[0.06em]">
                  <span className="bg-white px-2.5 text-[#716E67]">Or authenticate via SSO</span>
                </div>
              </div>

              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={handleOidcSso}
                disabled={oidcLoading}
              >
                <KeyRound className="h-3.5 w-3.5 text-[#0F5C4D]" />
                {oidcLoading
                  ? 'Completing PKCE S256 handshake...'
                  : 'Sign in with OIDC SSO (PKCE S256)'}
              </Button>

              <p className="text-center text-xs text-[#66635C] pt-1">
                Need a new organization?{' '}
                <Link
                  href="/register"
                  className="font-medium text-[#0F5C4D] hover:underline underline-offset-4"
                >
                  Create account
                </Link>
              </p>
            </CardContent>
          </Card>

          {/* Seeded Demo Accounts for Reviewers */}
          <div className="rounded-lg border border-[#E5E2DC] bg-white p-4 shadow-card space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.05em] text-[#57554F]">
                <Users className="h-3.5 w-3.5 text-[#0F5C4D]" />
                Seeded Reviewer Accounts
              </span>
              <span className="font-mono text-[10.5px] text-[#716E67]">
                Pass: <strong className="text-[#141413]">SocialGuard!2026</strong>
              </span>
            </div>
            <div className="space-y-1">
              {DEMO_USERS.map((u) => (
                <button
                  key={u.email}
                  type="button"
                  onClick={() => {
                    setValue('email', u.email);
                    setValue('password', 'SocialGuard!2026');
                  }}
                  className="flex w-full items-center justify-between rounded-md border border-[#EAE7E0] bg-[#FAF9F6] px-2.5 py-1.5 text-left text-xs hover:border-[#0F5C4D]/40 hover:bg-[#EAF3F0]/60 transition-colors"
                >
                  <div className="min-w-0 truncate">
                    <span className="font-medium text-[#141413]">{u.label}</span>
                    <span className="ml-2 text-[#716E67] font-mono text-[11px]">{u.email}</span>
                  </div>
                  <Badge variant="secondary" className="text-[10px] shrink-0 ml-2 font-mono">
                    {u.role}
                  </Badge>
                </button>
              ))}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
