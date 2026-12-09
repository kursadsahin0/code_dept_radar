'use client';

import { Command as CommandPrimitive } from 'cmdk';
import { Search, X } from 'lucide-react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { useEffect, useRef, type ComponentProps, type ReactNode } from 'react';

import { cn } from '@/lib/utils';
import { DialogOverlay } from './dialog';
import { IconButton } from './icon-button';
import { Input } from './input';
import { Kbd } from './kbd';
import { useI18n } from '@/lib/i18n/client';

// ───────────────────────────── Search input ─────────────────────────────

type SearchInputProps = Omit<ComponentProps<'input'>, 'value' | 'onChange' | 'type'> & {
  value: string;
  onValueChange: (value: string) => void;
  /** Focus the input when "/" is pressed anywhere on the page (outside other fields). */
  hotkey?: boolean | undefined;
};

/** Filter field for lists and tables. `Esc` clears; optional `/` hotkey focuses it. */
export function SearchInput({ value, onValueChange, hotkey = false, placeholder = 'Search', className, ...props }: SearchInputProps) {
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!hotkey) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = target?.closest('input, textarea, select, [contenteditable="true"]');
      if (event.key === '/' && !typing && !event.metaKey && !event.ctrlKey) {
        event.preventDefault();
        ref.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [hotkey]);

  const { t } = useI18n();
  return (
    <Input
      ref={ref}
      type="search"
      role="searchbox"
      value={value}
      placeholder={placeholder}
      onChange={(event) => onValueChange(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && value) {
          event.preventDefault();
          onValueChange('');
        }
      }}
      leading={<Search aria-hidden />}
      trailing={
        value ? (
          <IconButton
            label={t('Clear search')}
            size="xs"
            icon={<X />}
            showTooltip={false}
            onClick={() => {
              onValueChange('');
              ref.current?.focus();
            }}
          />
        ) : hotkey ? (
          <Kbd className="mr-1">/</Kbd>
        ) : undefined
      }
      className={cn('[&::-webkit-search-cancel-button]:appearance-none', className)}
      {...props}
    />
  );
}

// ───────────────────────────── Command menu (⌘K) ─────────────────────────────

type CommandMenuProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  placeholder?: string | undefined;
  children: ReactNode;
};

/** Global, keyboard-first search and navigation palette. Opened with ⌘K / Ctrl+K by the app shell. */
export function CommandMenu({ open, onOpenChange, placeholder = 'Search projects, issues, files…', children }: CommandMenuProps) {
  const { t } = useI18n();
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogOverlay />
        <DialogPrimitive.Content
          className={cn(
            'fixed inset-x-3 top-[12vh] z-50 mx-auto max-w-dialog-lg overflow-hidden rounded-xl border border-border bg-surface-elevated text-fg shadow-dialog outline-none',
            'data-[state=open]:animate-pop-in data-[state=closed]:animate-pop-out',
          )}
        >
          <DialogPrimitive.Title className="sr-only">{t('Command menu')}</DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">{t('Search and jump to anything.')}</DialogPrimitive.Description>
          <CommandPrimitive loop className="flex max-h-[min(28rem,70vh)] flex-col">
            <div className="flex items-center gap-2 border-b border-border px-3">
              <Search className="size-4 shrink-0 text-fg-subtle" aria-hidden />
              <CommandPrimitive.Input
                placeholder={placeholder}
                className="h-12 w-full bg-transparent text-body text-fg outline-none placeholder:text-fg-subtle"
              />
              <Kbd>Esc</Kbd>
            </div>
            <CommandPrimitive.List className="overflow-y-auto p-1.5">{children}</CommandPrimitive.List>
          </CommandPrimitive>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export function CommandEmpty({ children = 'No results found.' }: { children?: ReactNode }) {
  return <CommandPrimitive.Empty className="py-10 text-center text-body text-fg-muted">{children}</CommandPrimitive.Empty>;
}

export function CommandGroup({ className, ...props }: ComponentProps<typeof CommandPrimitive.Group>) {
  return (
    <CommandPrimitive.Group
      className={cn(
        '[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-micro [&_[cmdk-group-heading]]:text-fg-subtle',
        className,
      )}
      {...props}
    />
  );
}

export function CommandItem({ className, ...props }: ComponentProps<typeof CommandPrimitive.Item>) {
  return (
    <CommandPrimitive.Item
      className={cn(
        'flex h-(--control-md) cursor-pointer select-none items-center gap-2.5 rounded-md px-2 text-label text-fg outline-none',
        'data-[selected=true]:bg-surface-hover data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50',
        "[&_svg:not([class*='size-'])]:size-4 [&_svg]:shrink-0 [&_svg]:text-fg-subtle",
        className,
      )}
      {...props}
    />
  );
}

export function CommandSeparator({ className, ...props }: ComponentProps<typeof CommandPrimitive.Separator>) {
  return <CommandPrimitive.Separator className={cn('-mx-1.5 my-1 h-px bg-border', className)} {...props} />;
}
