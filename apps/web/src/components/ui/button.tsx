import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-[13px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C4D] focus-visible:ring-offset-2 focus-visible:ring-offset-[#F7F6F3] disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        default:
          'border border-[#0B463B] bg-[#0F5C4D] text-[#FAF9F6] shadow-card hover:bg-[#0B463B]',
        ink: 'border border-[#141413] bg-[#171817] text-[#F7F6F3] shadow-card hover:bg-[#2B2C2A]',
        destructive:
          'border border-[#991B1B] bg-[#B91C1C] text-white shadow-card hover:bg-[#991B1B]',
        outline:
          'border border-[#D9D5CC] bg-white text-[#1D1D1B] shadow-card hover:bg-[#F5F4F0] hover:border-[#C7C2B8]',
        secondary: 'border border-transparent bg-[#EFECE6] text-[#1D1D1B] hover:bg-[#E5E1D8]',
        ghost: 'text-[#4B4944] hover:bg-[#EFECE6] hover:text-[#141413]',
        link: 'text-[#0F5C4D] underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-9 px-3.5 py-2',
        sm: 'h-8 rounded-md px-3 text-xs',
        lg: 'h-10 rounded-md px-5 text-sm',
        icon: 'h-9 w-9',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = 'Button';
