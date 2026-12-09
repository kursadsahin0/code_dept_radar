import type { ReactNode } from 'react';

import { Button, type ButtonProps } from './button';
import { Tooltip } from './tooltip';

type IconButtonProps = Omit<ButtonProps, 'size' | 'children' | 'aria-label' | 'asChild'> & {
  /** Required: becomes the accessible name and the tooltip text. */
  label: string;
  icon: ReactNode;
  size?: 'xs' | 'sm' | 'md' | 'lg' | undefined;
  /** Keyboard shortcut displayed in the tooltip. */
  shortcut?: readonly string[] | undefined;
  /** Set false only when a visible label is adjacent. */
  showTooltip?: boolean | undefined;
};

const SIZE = { xs: 'icon-xs', sm: 'icon-sm', md: 'icon-md', lg: 'icon-lg' } as const;

/** Square, icon-only button. Always has an accessible name and (by default) a matching tooltip. */
export function IconButton({
  label,
  icon,
  size = 'md',
  variant = 'ghost',
  shortcut,
  showTooltip = true,
  ...props
}: IconButtonProps) {
  const button = (
    <Button variant={variant} size={SIZE[size]} aria-label={label} {...props}>
      {icon}
    </Button>
  );
  if (!showTooltip) return button;
  return (
    <Tooltip content={label} shortcut={shortcut}>
      {button}
    </Tooltip>
  );
}
