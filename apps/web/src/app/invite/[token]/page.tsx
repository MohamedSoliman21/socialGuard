'use client';

import React, { use, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import { apiFetch } from '@/lib/api-client';
import { usePreferences, useToast } from '@/components/providers';
import { SocialGuardLogo } from '@/components/brand-logo';
import { PreferencesControls } from '@/components/preferences-controls';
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
  const { t, tEnum } = usePreferences();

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
        title: t('auth.inviteAcceptedToast'),
        description: t('auth.inviteWelcomeToast', { org: data?.invitation.organizationName ?? '' }),
        variant: 'success',
      });
      router.push('/dashboard');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('auth.inviteError'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#F7F6F3] px-4 py-12 architectural-grid-light relative">
      <div className="absolute end-4 top-4 sm:end-6 sm:top-6">
        <PreferencesControls />
      </div>
      <div className="w-full max-w-md space-y-5">
        <div className="flex flex-col items-center gap-2">
          <Link href="/">
            <SocialGuardLogo markSize={32} />
          </Link>
          <p className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#716E67]">
            {t('auth.inviteTitle')}
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>
              {isLoading
                ? t('auth.inviteValidating')
                : isError
                  ? t('auth.inviteInvalid')
                  : t('auth.inviteJoin', { org: data?.invitation.organizationName ?? '' })}
            </CardTitle>
            {data && (
              <CardDescription className="flex flex-wrap items-center gap-1.5 pt-0.5">
                <span>{t('auth.inviteEmailLabel')}</span>
                <span className="font-mono text-[#141413]">{data.invitation.email}</span>
                <span>· {t('auth.inviteRoleLabel')}</span>
                <Badge variant="default" className="font-mono">
                  {tEnum('roles', data.invitation.role)}
                </Badge>
              </CardDescription>
            )}
          </CardHeader>
          <CardContent>
            {isError && (
              <div className="space-y-4">
                <p className="text-sm text-[#B91C1C]">
                  {error instanceof Error ? error.message : t('auth.inviteCannotUse')}
                </p>
                <Button asChild variant="outline" className="w-full">
                  <Link href="/login">{t('auth.inviteReturnLogin')}</Link>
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
                      <Label htmlFor="invite-name">{t('auth.inviteYourName')}</Label>
                      <Input
                        id="invite-name"
                        required
                        minLength={2}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="invite-password">{t('auth.inviteSetPassword')}</Label>
                      <Input
                        id="invite-password"
                        type="password"
                        required
                        minLength={12}
                        placeholder={t('auth.strongPasswordPlaceholder')}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                      />
                    </div>
                  </>
                ) : (
                  <p className="text-xs text-[#57554F] bg-[#FAF9F6] rounded-md p-3 border border-[#E5E2DC] leading-relaxed">
                    {t('auth.inviteExistingNotice', { email: data.invitation.email })}
                  </p>
                )}

                <Button type="submit" className="w-full" disabled={submitting}>
                  <CheckCircle2 className="h-4 w-4" />
                  {submitting ? t('auth.inviteAccepting') : t('auth.inviteAcceptBtn')}
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
