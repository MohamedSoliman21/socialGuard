'use client';

import * as React from 'react';
import * as SwitchPrimitive from '@radix-ui/react-switch';
import * as SelectPrimitive from '@radix-ui/react-select';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

export const Switch = React.forwardRef<
  React.ComponentRef<typeof SwitchPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof SwitchPrimitive.Root>
>(({ className, ...props }, ref) => (
  <SwitchPrimitive.Root
    className={cn(
      'peer inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C4D] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-[#0F5C4D] data-[state=unchecked]:bg-[#D4D0C7]',
      className
    )}
    {...props}
    ref={ref}
  >
    <SwitchPrimitive.Thumb
      className={cn(
        'pointer-events-none block h-4 w-4 rounded-full bg-white shadow-sm ring-0 transition-transform data-[state=checked]:translate-x-4 data-[state=unchecked]:translate-x-0'
      )}
    />
  </SwitchPrimitive.Root>
));
Switch.displayName = SwitchPrimitive.Root.displayName;

const EMPTY_SENTINEL = '__SG_EMPTY__';

interface ParsedOption {
  value: string;
  label: React.ReactNode;
  disabled?: boolean;
}

function extractOptions(children: React.ReactNode): ParsedOption[] {
  const result: ParsedOption[] = [];
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement(child)) return;
    if (child.type === React.Fragment) {
      result.push(...extractOptions((child.props as { children?: React.ReactNode }).children));
      return;
    }
    const props = child.props as {
      value?: string | number;
      children?: React.ReactNode;
      disabled?: boolean;
    };
    const rawValue = props.value !== undefined ? String(props.value) : String(props.children ?? '');
    result.push({
      value: rawValue === '' ? EMPTY_SENTINEL : rawValue,
      label: props.children,
      disabled: props.disabled,
    });
  });
  return result;
}

export const SelectNative = React.forwardRef<
  HTMLButtonElement,
  Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'onChange'> & {
    onChange?: (e: { target: { value: string; name?: string } }) => void;
  }
>(({ className, children, value, defaultValue, onChange, disabled, name, id, ...props }, ref) => {
  const options = React.useMemo(() => extractOptions(children), [children]);
  const controlledValue =
    value !== undefined
      ? String(value) === ''
        ? EMPTY_SENTINEL
        : String(value)
      : undefined;
  const initialDefault =
    defaultValue !== undefined
      ? String(defaultValue) === ''
        ? EMPTY_SENTINEL
        : String(defaultValue)
      : options[0]?.value;

  const handleValueChange = (next: string) => {
    const actual = next === EMPTY_SENTINEL ? '' : next;
    onChange?.({ target: { value: actual, name } });
  };

  return (
    <SelectPrimitive.Root
      value={controlledValue}
      defaultValue={controlledValue === undefined ? initialDefault : undefined}
      onValueChange={handleValueChange}
      disabled={disabled}
      name={name}
    >
      <SelectPrimitive.Trigger
        ref={ref}
        id={id}
        aria-label={props['aria-label']}
        className={cn(
          'flex h-9 w-full items-center justify-between gap-2 rounded-md border border-[#D9D5CC] bg-white px-3 py-1 text-[13px] text-[#141413] shadow-card transition-colors hover:border-[#C2BDB2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C4D]/25 focus-visible:border-[#0F5C4D] disabled:cursor-not-allowed disabled:opacity-50 dark:border-[#2D302E] dark:bg-[#141514] dark:text-[#F5F4F0]',
          className
        )}
      >
        <span className="truncate">
          <SelectPrimitive.Value />
        </span>
        <SelectPrimitive.Icon asChild>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#716E67]" />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content
          position="popper"
          sideOffset={4}
          className="z-50 max-h-64 min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-md border border-[#DCD8CF] bg-white p-1 text-[#141413] shadow-elevated dark:border-[#282B29] dark:bg-[#171817] dark:text-[#F5F4F0]"
        >
          <SelectPrimitive.Viewport className="p-0.5">
            {options.map((opt) => (
              <SelectPrimitive.Item
                key={opt.value}
                value={opt.value}
                disabled={opt.disabled}
                className="relative flex w-full cursor-pointer select-none items-center rounded-[4px] py-1.5 ps-7 pe-2.5 text-[13px] outline-none transition-colors focus:bg-[#EAF3F0] focus:text-[#0B463B] data-[disabled]:pointer-events-none data-[disabled]:opacity-50 dark:focus:bg-[#1B2B25] dark:focus:text-[#5EEAD4]"
              >
                <span className="absolute start-2 flex h-3.5 w-3.5 items-center justify-center">
                  <SelectPrimitive.ItemIndicator>
                    <Check className="h-3.5 w-3.5 text-[#0F5C4D] dark:text-[#34D399]" />
                  </SelectPrimitive.ItemIndicator>
                </span>
                <SelectPrimitive.ItemText>{opt.label}</SelectPrimitive.ItemText>
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
});
SelectNative.displayName = 'SelectNative';
