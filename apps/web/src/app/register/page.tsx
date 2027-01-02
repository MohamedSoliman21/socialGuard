'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { registerSchema } from '@socialguard/shared';
import type { z } from 'zod';
import { Check, ShieldCheck, UserPlus } from 'lucide-react';
import type { TranslationKey } from '@/lib/i18n';
import { apiFetch } from '@/lib/api-client';
import { usePreferences, useToast } from '@/components/providers';
import { SocialGuardLogo } from '@/components/brand-logo';
import { PreferencesControls } from '@/components/preferences-controls';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Label } from '@/components/ui/input';
import { cn } from '@/lib/utils';

type RegisterFormValues = z.infer<typeof registerSchema>;

const PROVISIONING_KEYS: TranslationKey[] = [
  'auth.provisioning.p1',
  'auth.provisioning.p2',
  'auth.provisioning.p3',
  'auth.provisioning.p4',
];

export default function RegisterPage() {
  const router = useRouter();
  const { toast } = useToast();
  const { t } = usePreferences();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: { name: '', email: '', password: '', organizationName: '' },
  });

  const pw = watch('password') || '';
  const checks = [
    { label: t('auth.pwChecks.length'), ok: pw.length >= 12 },
    { label: t('auth.pwChecks.upper'), ok: /[A-Z]/.test(pw) },
    { label: t('auth.pwChecks.lower'), ok: /[a-z]/.test(pw) },
    { label: t('auth.pwChecks.number'), ok: /[0-9]/.test(pw) },
    { label: t('auth.pwChecks.symbol'), ok: /[^A-Za-z0-9]/.test(pw) },
  ];
  const passedCount = checks.filter((c) => c.ok).length;

  const onSubmit = async (values: RegisterFormValues) => {
    setServerError(null);
    try {
      await apiFetch('/api/auth/register', { method: 'POST', json: values });
      toast({
        title: t('auth.toastOrgProvisioned'),
        description: t('auth.toastOrgProvisionedDesc'),
        variant: 'success',
      });
      router.push('/dashboard');
      router.refresh();
    } catch (err) {
      setServerError(err instanceof Error ? err.message : t('auth.registrationFailed'));
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-12 bg-[#F7F6F3]">
      {/* Left Architectural Panel */}
      <aside className="hidden lg:flex lg:col-span-5 flex-col justify-between bg-[#151615] text-[#F5F4F0] p-10 border-e border-[#262826] architectural-grid-dark">
        <div>
          <Link href="/" className="inline-flex">
            <SocialGuardLogo variant="dark" markSize={32} showTag />
          </Link>

          <div className="mt-14 space-y-4">
            <p className="font-mono text-[11px] uppercase tracking-[0.08em] text-[#5EEAD4]">
              {t('auth.registerPanelEyebrow')}
            </p>
            <h1 className="text-[28px] font-semibold leading-[1.18] tracking-[-0.025em] text-[#F5F4F0]">
              {t('auth.registerPanelTitle')}
            </h1>
            <p className="text-[13px] leading-relaxed text-[#A8A69F] max-w-md">
              {t('auth.registerPanelDesc')}
            </p>
          </div>

          <ul className="mt-8 space-y-3">
            {PROVISIONING_KEYS.map((key) => (
              <li key={key} className="flex items-start gap-2.5 text-xs text-[#C8C6BE]">
                <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border border-[#25443A] bg-[#132922] text-[#34D399]">
                  <Check className="h-2.5 w-2.5" />
                </span>
                <span>{t(key)}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-md border border-[#272927] bg-[#1B1D1C] p-4 flex items-start gap-3">
          <ShieldCheck className="h-4 w-4 text-[#34D399] mt-0.5 shrink-0" />
          <p className="text-[11px] leading-relaxed text-[#9A968D]">{t('auth.scryptNote')}</p>
        </div>
      </aside>

      {/* Right Registration Panel */}
      <main className="lg:col-span-7 flex flex-col justify-center px-4 sm:px-8 py-10 relative">
        <div className="absolute end-4 top-4 sm:end-6 sm:top-6">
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
              <CardTitle className="text-lg">{t('auth.registerTitle')}</CardTitle>
              <CardDescription>{t('auth.registerDesc')}</CardDescription>
            </CardHeader>
            <CardContent>
              {serverError && (
                <div className="mb-4 rounded-md border border-[#F0C7C7] bg-[#FDF4F4] px-3 py-2.5 text-xs text-[#9E1F1F]">
                  {serverError}
                </div>
              )}

              <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="name">{t('auth.fullName')}</Label>
                  <Input
                    id="name"
                    placeholder={t('auth.fullNamePlaceholder')}
                    {...register('name')}
                  />
                  {errors.name && <p className="text-xs text-[#B91C1C]">{errors.name.message}</p>}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="organizationName">{t('auth.orgName')}</Label>
                  <Input
                    id="organizationName"
                    placeholder={t('auth.orgNamePlaceholder')}
                    {...register('organizationName')}
                  />
                  {errors.organizationName && (
                    <p className="text-xs text-[#B91C1C]">{errors.organizationName.message}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="email">{t('auth.workEmail')}</Label>
                  <Input id="email" type="email" placeholder="jane@acme.io" {...register('email')} />
                  {errors.email && <p className="text-xs text-[#B91C1C]">{errors.email.message}</p>}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="password">{t('auth.strongPassword')}</Label>
                  <Input
                    id="password"
                    type="password"
                    placeholder={t('auth.strongPasswordPlaceholder')}
                    {...register('password')}
                  />
                  <div className="grid grid-cols-5 gap-1 pt-1">
                    {Array.from({ length: 5 }).map((_, i) => (
                      <div
                        key={i}
                        className={cn(
                          'h-1 rounded-full transition-colors',
                          i < passedCount
                            ? passedCount === 5
                              ? 'bg-[#0F5C4D]'
                              : 'bg-[#C47B2B]'
                            : 'bg-[#E5E2DC]'
                        )}
                      />
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {checks.map((c) => (
                      <span
                        key={c.label}
                        className={cn(
                          'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium border transition-colors',
                          c.ok
                            ? 'bg-[#ECF8F2] text-[#126645] border-[#BCE5D1]'
                            : 'bg-[#FAF9F6] text-[#716E67] border-[#E5E2DC]'
                        )}
                      >
                        <Check className="h-2.5 w-2.5" />
                        {c.label}
                      </span>
                    ))}
                  </div>
                  {errors.password && (
                    <p className="text-xs text-[#B91C1C]">{errors.password.message}</p>
                  )}
                </div>

                <Button type="submit" className="w-full" disabled={isSubmitting}>
                  <UserPlus className="h-4 w-4" />
                  {isSubmitting ? t('auth.provisioningBtn') : t('auth.createWorkspaceBtn')}
                </Button>
              </form>

              <p className="mt-4 text-center text-xs text-[#66635C]">
                {t('auth.haveAccount')}{' '}
                <Link
                  href="/login"
                  className="font-medium text-[#0F5C4D] hover:underline underline-offset-4"
                >
                  {t('nav.signIn')}
                </Link>
              </p>
            </CardContent>
          </Card>
        </div>
      </main>
    </div>
  );
}
