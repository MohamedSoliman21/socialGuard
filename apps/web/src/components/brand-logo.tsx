import React from 'react';
import { cn } from '@/lib/utils';

export interface SocialGuardMarkProps {
  className?: string;
  size?: number;
  variant?: 'brand' | 'dark' | 'mono';
}

/**
 * Bespoke SocialGuard geometric mark (40x40 grid).
 * - Chamfered architectural keystone shield (strict tenant perimeter)
 * - Two-tone flat architectural facet (zero gradients)
 * - 180° symmetrical interlocking "S" clasps centered at y=20 with a crisp isolation channel
 * - Symmetrically detached signal-mint broadcast node & cryptographic anchor node
 */
export function SocialGuardMark({
  className,
  size = 32,
  variant = 'brand',
}: SocialGuardMarkProps) {
  const isMono = variant === 'mono';
  const isDark = variant === 'dark';

  const shieldBase = isMono ? 'currentColor' : '#0F5C4D';
  const shieldFacet = isMono ? 'currentColor' : isDark ? '#167663' : '#14705E';
  const innerStroke = isMono ? 'none' : isDark ? '#2DD4A8' : '#2A8A76';
  const claspColor = isMono ? '#FFFFFF' : '#F7F6F3';
  const signalNode = isMono ? '#FFFFFF' : '#34D399';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn('shrink-0', className)}
      aria-hidden="true"
    >
      {/* Outer architectural keystone shield */}
      <path
        d="M20 2.5L34.5 7.8V20.2C34.5 28.6 28.4 34.4 20 37.5C11.6 34.4 5.5 28.6 5.5 20.2V7.8L20 2.5Z"
        fill={shieldBase}
      />

      {/* Right-plane architectural bevel facet */}
      {!isMono && (
        <path
          d="M20 2.5L34.5 7.8V20.2C34.5 28.6 28.4 34.4 20 37.5V2.5Z"
          fill={shieldFacet}
        />
      )}

      {/* Subtle inner perimeter hairline */}
      {!isMono && (
        <path
          d="M20 4.8L32.3 9.3V20.1C32.3 27.1 27.1 32.1 20 34.9C12.9 32.1 7.7 27.1 7.7 20.1V9.3L20 4.8Z"
          stroke={innerStroke}
          strokeOpacity={isDark ? 0.45 : 0.4}
          strokeWidth="0.9"
        />
      )}

      {/* Upper interlocking S-clasp (broadcast ingress) */}
      <path
        d="M22.4 12.2H16.4C14.4 12.2 13.1 13.4 13.1 15.1C13.1 16.8 14.4 18.0 16.4 18.0H21.4"
        stroke={claspColor}
        strokeWidth="2.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Lower interlocking S-clasp (verified tenant boundary — 180° symmetrical) */}
      <path
        d="M17.6 27.8H23.6C25.6 27.8 26.9 26.6 26.9 24.9C26.9 23.2 25.6 22.0 23.6 22.0H18.6"
        stroke={claspColor}
        strokeWidth="2.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Verified signal node (top-right, cleanly detached) */}
      <circle cx="27.0" cy="12.2" r="2.05" fill={signalNode} />

      {/* Cryptographic anchor node (bottom-left, cleanly detached) */}
      <circle cx="13.0" cy="27.8" r="2.05" fill={claspColor} />
    </svg>
  );
}

export interface SocialGuardLogoProps {
  className?: string;
  markSize?: number;
  variant?: 'brand' | 'dark' | 'mono';
  showTag?: boolean;
  tagText?: string;
  subtitle?: string;
}

export function SocialGuardLogo({
  className,
  markSize = 30,
  variant = 'brand',
  showTag = false,
  tagText = 'ZERO-TRUST',
  subtitle,
}: SocialGuardLogoProps) {
  const isDark = variant === 'dark';

  return (
    <span className={cn('inline-flex items-center gap-2.5 select-none', className)}>
      <SocialGuardMark size={markSize} variant={variant} />
      <span className="flex flex-col leading-none">
        <span className="inline-flex items-center gap-1.5">
          <span
            className={cn(
              'text-[15px] tracking-[-0.025em]',
              isDark ? 'text-[#F5F4F0]' : 'text-[#141413]'
            )}
          >
            <strong className="font-semibold">Social</strong>
            <span className={cn('font-normal', isDark ? 'text-[#C8C6BE]' : 'text-[#4B4944]')}>
              Guard
            </span>
          </span>
          {showTag && (
            <span
              className={cn(
                'rounded px-1.5 py-[2px] font-mono text-[9px] font-medium uppercase tracking-[0.08em]',
                isDark
                  ? 'border border-[#2D322F] bg-[#1F2421] text-[#5EEAD4]'
                  : 'border border-[#CBE2DA] bg-[#EAF3F0] text-[#0B463B]'
              )}
            >
              {tagText}
            </span>
          )}
        </span>
        {subtitle && (
          <span
            className={cn(
              'mt-1 text-[10px] font-medium tracking-[0.02em]',
              isDark ? 'text-[#8C8A82]' : 'text-[#716E67]'
            )}
          >
            {subtitle}
          </span>
        )}
      </span>
    </span>
  );
}
