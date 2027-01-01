'use client';

import React, { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { CheckCircle2, KeyRound } from 'lucide-react';
import { SCOPE_DESCRIPTIONS, type OAuthScope } from '@socialguard/shared';
import { apiFetch } from '@/lib/api-client';
import { SocialGuardLogo } from '@/components/brand-logo';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

function OAuthAuthorizeInner() {
  const sp = useSearchParams();
  const clientId = sp.get('client_id') || '';
  const redirectUri = sp.get('redirect_uri') || '';
  const scope = sp.get('scope') || 'openid posts:read';
  const state = sp.get('state') || '';
  const codeChallenge = sp.get('code_challenge') || '';
  const nonce = sp.get('nonce') || undefined;

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [granted, setGranted] = useState<{ code: string; redirectUrl: string } | null>(null);

  const scopes = scope.split(/\s+/).filter(Boolean);

  const handleApprove = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ code: string; redirectUrl: string }>('/api/oauth/authorize', {
        method: 'POST',
        json: {
          client_id: clientId,
          redirect_uri: redirectUri,
          response_type: 'code',
          scope,
          state,
          code_challenge: codeChallenge,
          code_challenge_method: 'S256',
          ...(nonce ? { nonce } : {}),
        },
      });
      setGranted(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authorization failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#F7F6F3] p-4 architectural-grid-light">
      <div className="w-full max-w-lg space-y-4">
        <div className="flex justify-center">
          <Link href="/">
            <SocialGuardLogo markSize={30} showTag tagText="OAUTH 2.0 · PKCE" />
          </Link>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Authorize Application Access</CardTitle>
            <CardDescription>
              Client{' '}
              <span className="font-mono text-[#141413] bg-[#F1EFEA] px-1.5 py-0.5 rounded">
                {clientId || 'missing'}
              </span>{' '}
              requests delegated access within your active organization.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {error && (
              <div className="rounded-md border border-[#F0C7C7] bg-[#FDF4F4] p-3 text-xs text-[#9E1F1F]">
                {error}
              </div>
            )}

            <div className="rounded-md border border-[#E5E2DC] bg-[#FAF9F6] p-3.5 space-y-2.5">
              <p className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#57554F]">
                Requested Scopes ({scopes.length})
              </p>
              <div className="divide-y divide-[#EAE7E0]">
                {scopes.map((s) => (
                  <div
                    key={s}
                    className="flex items-start justify-between gap-3 py-2 first:pt-0 last:pb-0 text-xs"
                  >
                    <Badge variant="default" className="font-mono shrink-0">
                      {s}
                    </Badge>
                    <span className="text-[#57554F] text-right leading-snug">
                      {SCOPE_DESCRIPTIONS[s as OAuthScope] || 'Custom scope'}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {granted ? (
              <div className="rounded-md border border-[#BCE5D1] bg-[#ECF8F2] p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-[#126645] text-[13px] font-semibold">
                  <CheckCircle2 className="h-4 w-4" />
                  Authorization Code Issued (Single-Use, 5 min TTL)
                </div>
                <p className="text-xs font-mono break-all bg-white border border-[#BCE5D1] rounded p-2.5 text-[#141413]">
                  code: {granted.code}
                </p>
                <a
                  href={granted.redirectUrl}
                  className="inline-block text-xs font-medium text-[#0F5C4D] hover:underline underline-offset-4"
                >
                  Continue to {redirectUri}
                </a>
              </div>
            ) : (
              <div className="flex gap-2 justify-end pt-2 border-t border-[#EFECE6]">
                <Button variant="outline" asChild>
                  <Link href="/dashboard/developers">Deny</Link>
                </Button>
                <Button onClick={handleApprove} disabled={loading || !clientId}>
                  <KeyRound className="h-3.5 w-3.5" />
                  {loading ? 'Issuing code...' : 'Approve & Issue Code'}
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export default function OAuthAuthorizePage() {
  return (
    <Suspense
      fallback={<div className="p-8 text-center text-sm text-[#716E67]">Loading...</div>}
    >
      <OAuthAuthorizeInner />
    </Suspense>
  );
}
