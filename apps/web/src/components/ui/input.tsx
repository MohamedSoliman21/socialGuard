import * as React from 'react';
import { cn } from '@/lib/utils';

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, type, ...props }, ref) => (
  <input
    type={type}
    className={cn(
      'flex h-9 w-full rounded-md border border-[#D9D5CC] bg-white px-3 py-1 text-[13px] text-[#141413] shadow-card transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-[#9A968D] hover:border-[#C2BDB2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C4D]/25 focus-visible:border-[#0F5C4D] disabled:cursor-not-allowed disabled:bg-[#F5F4F0] disabled:opacity-60',
      className
    )}
    ref={ref}
    {...props}
  />
));
Input.displayName = 'Input';

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea
    className={cn(
      'flex min-h-[88px] w-full rounded-md border border-[#D9D5CC] bg-white px-3 py-2 text-[13px] text-[#141413] shadow-card transition-colors placeholder:text-[#9A968D] hover:border-[#C2BDB2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C4D]/25 focus-visible:border-[#0F5C4D] disabled:cursor-not-allowed disabled:bg-[#F5F4F0] disabled:opacity-60',
      className
    )}
    ref={ref}
    {...props}
  />
));
Textarea.displayName = 'Textarea';

export const Label = React.forwardRef<
  HTMLLabelElement,
  React.LabelHTMLAttributes<HTMLLabelElement>
>(({ className, ...props }, ref) => (
  <label
    ref={ref}
    className={cn(
      'text-xs font-medium leading-none text-[#3B3A36] peer-disabled:cursor-not-allowed peer-disabled:opacity-70',
      className
    )}
    {...props}
  />
));
Label.displayName = 'Label';
