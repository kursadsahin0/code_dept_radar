/**
 * Code Debt Radar is free to use for now: there is one plan, no billing and no usage limits.
 * Everything listed here works in the product today.
 */
export type FreePlan = {
  name: string;
  tagline: string;
  priceNote: string;
  features: readonly string[];
  cta: { label: string; href: string };
};

export const FREE_PLAN: FreePlan = {
  name: 'Free',
  tagline: 'Every feature, for individuals and teams.',
  priceNote: 'No credit card, no billing.',
  features: [
    'Unlimited projects and repositories',
    'Analysis of JavaScript, TypeScript and Vue code',
    '15 technical debt checks with a debt score, plus 9 security checks',
    'Issue explorer with code view and issue tracking',
    'Historical analytics across analyses',
    'PDF, CSV and JSON reports',
    'Organizations with team members and roles',
  ],
  cta: { label: 'Get started', href: '/sign-up' },
};
