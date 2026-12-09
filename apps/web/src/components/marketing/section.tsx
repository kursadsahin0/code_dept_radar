import type { ComponentProps, ReactNode } from 'react';

import { cn } from '@/lib/utils';

/** Page-width container with the marketing gutters. */
export function Container({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('mx-auto w-full max-w-content px-(--layout-gutter)', className)} {...props} />;
}

type SectionProps = Omit<ComponentProps<'section'>, 'title'> & {
  eyebrow?: string | undefined;
  title?: ReactNode | undefined;
  description?: ReactNode | undefined;
  align?: 'left' | 'center' | undefined;
  /** Heading level of the section title. */
  as?: 'h1' | 'h2' | undefined;
  containerClassName?: string | undefined;
};

/** Marketing section: generous vertical rhythm, optional eyebrow/title/description header. */
export function Section({
  eyebrow,
  title,
  description,
  align = 'left',
  as: Heading = 'h2',
  className,
  containerClassName,
  children,
  ...props
}: SectionProps) {
  const headingId = props.id ? `${props.id}-title` : undefined;
  return (
    <section aria-labelledby={title ? headingId : undefined} className={cn('py-20 md:py-28', className)} {...props}>
      <Container className={containerClassName}>
        {title ? (
          <header className={cn('mb-12 flex max-w-2xl flex-col gap-3', align === 'center' && 'mx-auto items-center text-center')}>
            {eyebrow ? <p className="text-label text-accent-text">{eyebrow}</p> : null}
            <Heading id={headingId} className="text-balance text-title text-fg md:text-display">
              {title}
            </Heading>
            {description ? <p className="text-pretty text-body-lg text-fg-muted">{description}</p> : null}
          </header>
        ) : null}
        {children}
      </Container>
    </section>
  );
}

/** Top-of-page header for inner pages. */
export function PageHero({ eyebrow, title, description, children }: { eyebrow?: string; title: ReactNode; description?: ReactNode; children?: ReactNode }) {
  return (
    <div className="relative overflow-hidden border-b border-border-subtle">
      <div className="hero-grid pointer-events-none absolute inset-0" aria-hidden />
      <Container className="relative flex flex-col gap-4 py-20 md:py-24">
        {eyebrow ? <p className="text-label text-accent-text">{eyebrow}</p> : null}
        <h1 className="max-w-3xl text-balance text-display text-fg md:text-display-lg">{title}</h1>
        {description ? <p className="max-w-2xl text-pretty text-body-lg text-fg-muted">{description}</p> : null}
        {children}
      </Container>
    </div>
  );
}
