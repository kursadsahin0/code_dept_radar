/**
 * Honest product status. Code Debt Radar is in early access and free to use.
 *
 * - `launch`  — available in the product today.
 * - `planned` — on the roadmap, not available yet.
 *
 * Every capability shown on the marketing site carries one of these, so visitors can tell
 * what works today from what comes later.
 */
export type Availability = 'launch' | 'planned';

export const AVAILABILITY_LABEL: Record<Availability, string> = {
  launch: 'Available',
  planned: 'Planned',
};

export const AVAILABILITY_DESCRIPTION: Record<Availability, string> = {
  launch: 'Available in the product today.',
  planned: 'On the roadmap, not available yet.',
};

export const PRODUCT_STATUS_NOTE =
  'Code Debt Radar is in early access and free to use. Every feature is included; there is no billing.';
