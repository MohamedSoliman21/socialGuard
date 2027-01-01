import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium leading-4 tracking-[0.01em] transition-colors',
  {
    variants: {
      variant: {
        default: 'border-[#B8DBD0] bg-[#EAF3F0] text-[#0B463B]',
        secondary: 'border-[#DDD9D0] bg-[#F1EFEA] text-[#4B4944]',
        success: 'border-[#BCE5D1] bg-[#ECF8F2] text-[#126645]',
        warning: 'border-[#F0D39A] bg-[#FEF6E7] text-[#92400E]',
        destructive: 'border-[#F3C5C5] bg-[#FDF2F2] text-[#9E1F1F]',
        outline: 'border-[#DCD8CF] bg-white text-[#4B4944]',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
