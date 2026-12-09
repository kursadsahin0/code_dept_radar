'use client';

import { cva, type VariantProps } from 'class-variance-authority';
import { Avatar as AvatarPrimitive } from 'radix-ui';

import { cn } from '@/lib/utils';

const avatarVariants = cva(
  'relative inline-flex shrink-0 items-center justify-center overflow-hidden bg-surface-active font-medium text-fg-muted select-none ring-1 ring-border',
  {
    variants: {
      size: {
        xs: 'size-4 text-[0.5rem]',
        sm: 'size-5 text-[0.5625rem]',
        md: 'size-7 text-micro',
        lg: 'size-9 text-label',
        xl: 'size-12 text-body',
      },
      /** People are round; organizations and repositories are rounded squares. */
      shape: {
        circle: 'rounded-full',
        square: 'rounded-md',
      },
    },
    defaultVariants: { size: 'md', shape: 'circle' },
  },
);

type AvatarProps = VariantProps<typeof avatarVariants> & {
  name: string;
  src?: string | null | undefined;
  className?: string | undefined;
};

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? '?';
  const second = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : (parts[0]?.[1] ?? '');
  return (first + second).toUpperCase();
}

export function Avatar({ name, src, size, shape, className }: AvatarProps) {
  return (
    <AvatarPrimitive.Root data-slot="avatar" className={cn(avatarVariants({ size, shape }), className)}>
      {src ? <AvatarPrimitive.Image src={src} alt={name} className="size-full object-cover" /> : null}
      <AvatarPrimitive.Fallback delayMs={src ? 300 : 0} className="flex size-full items-center justify-center" aria-label={name}>
        {initials(name)}
      </AvatarPrimitive.Fallback>
    </AvatarPrimitive.Root>
  );
}

/** Overlapping stack of avatars with an overflow count. */
export function AvatarGroup({
  people,
  max = 4,
  size = 'md',
  className,
}: {
  people: readonly { name: string; src?: string | null | undefined }[];
  max?: number | undefined;
  size?: 'xs' | 'sm' | 'md' | 'lg' | undefined;
  className?: string | undefined;
}) {
  const visible = people.slice(0, max);
  const rest = people.length - visible.length;
  return (
    <div className={cn('flex items-center -space-x-1.5', className)}>
      {visible.map((person) => (
        <Avatar key={person.name} name={person.name} src={person.src} size={size} className="ring-2 ring-surface" />
      ))}
      {rest > 0 ? (
        <span className={cn(avatarVariants({ size }), 'ring-2 ring-surface')} aria-label={`${rest} more`}>
          +{rest}
        </span>
      ) : null}
    </div>
  );
}
