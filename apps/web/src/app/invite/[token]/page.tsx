'use client';

import React, { use, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import { apiFetch } from '@/lib/api-client';
import { useToast } from '@/components/providers';
import { SocialGuardLogo } from '@/components/brand-logo';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Label } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';

interface InviteMeta {
  invitation: {
    email: string;
    role: string;
    organizationName: string;
    expiresAt: string;
    requiresRegistration: boolean;
  };
}

export default function AcceptInvitePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = use(params);
  const router = useRouter();
  const { toast } = useToast();

  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data, isLoading, isError, error } = useQuery<InviteMeta>({
    queryKey: ['invite', token],
    queryFn: () =>
      apiFetch<InviteMeta>(`/api/v1/invitations/accept?token=${encodeURIComponent(token)}`),
    retry: false,
  });

  const handleAccept = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await apiFetch('/api/v1/invitations/accept', {
        method: 'POST',
        json: {
          token,
          ...(data?.invitation.requiresRegistration ? { name, password } : {}),
        },
      });
      toast({
        title: 'Invitation accepted',
        description: `Welcome to ${data?.invitation.organizationName}!`,
        variant: 'success',
      });
      router.push('/dashboard');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to accept invitation');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#F7F6F3] px-4 py-12 architectural-grid-light">
      <div className="w-full max-w-md space-y-5">
        <div className="flex flex-col items-center gap-2">
          <Link href="/">
            <SocialGuardLogo markSize={32} />
          </Link>
          <p className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#716E67]">
            Organization Invitation
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>
              {isLoading
                ? 'Validating invitation token...'
                : isError
                  ? 'Invitation Invalid or Expired'
                  : `Join ${data?.invitation.organizationName}`}
            </CardTitle>
            {data && (
              <CardDescription className="flex flex-wrap items-center gap-1.5 pt-0.5">
                <span>Invited email:</span>
                <span className="font-mono text-[#141413]">{data.invitation.email}</span>
                <span>· Role:</span>
                <Badge variant="default" className="font-mono">
                  {data.invitation.role}
                </Badge>
              </CardDescription>
            )}
          </CardHeader>
          <CardContent>
            {isError && (
              <div className="space-y-4">
                <p className="text-sm text-[#B91C1C]">
                  {error instanceof Error ? error.message : 'This invitation link cannot be used.'}
                </p>
                <Button asChild variant="outline" className="w-full">
                  <Link href="/login">Return to Sign In</Link>
                </Button>
              </div>
            )}

            {data && (
              <form onSubmit={handleAccept} className="space-y-4">
                {errorMsg && (
                  <div className="rounded-md border border-[#F0C7C7] bg-[#FDF4F4] p-3 text-xs text-[#9E1F1F]">
                    {errorMsg}
                  </div>
                )}

                {data.invitation.requiresRegistration ? (
                  <>
                    <div className="space-y-1.5">
                      <Label htmlFor="invite-name">Your Full Name</Label>
                      <Input
                        id="invite-name"
                        required
                        minLength={2}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="invite-password">Set Strong Password</Label>
                      <Input
                        id="invite-password"
                        type="password"
                        required
                        minLength={12}
                        placeholder="Min 12 chars, upper, lower, number, symbol"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                      />
                    </div>
                  </>
                ) : (
                  <p className="text-xs text-[#57554F] bg-[#FAF9F6] rounded-md p-3 border border-[#E5E2DC] leading-relaxed">
                    An account already exists for{' '}
                    <strong className="text-[#141413] font-mono">{data.invitation.email}</strong>.
                    Sign in with that email first, then click Accept below to verify ownership.
                  </p>
                )}

                <Button type="submit" className="w-full" disabled={submitting}>
                  <CheckCircle2 className="h-4 w-4" />
                  {submitting ? 'Joining organization...' : 'Accept Invitation'}
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
