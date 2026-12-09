import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

/**
 * tailwind-merge must know our custom type scale; otherwise `text-body` (font size)
 * and `text-fg-muted` (color) would be treated as conflicting and one would be dropped.
 */
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      'font-size': [
        {
          text: ['display-lg', 'display', 'title', 'heading', 'subheading', 'body-lg', 'body', 'label', 'caption', 'micro', 'code'],
        },
      ],
    },
  },
});

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
