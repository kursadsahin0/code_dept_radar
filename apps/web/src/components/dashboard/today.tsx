'use client';

import { useSyncExternalStore } from 'react';
import { useI18n } from '@/lib/i18n/client';

const subscribe = () => () => {};

/** Today's date in the visitor's time zone (rendered on the client so it never shows the server's day). */
export function Today() {
  const { f } = useI18n();
  const format = new Intl.DateTimeFormat(f.tag, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  const text = useSyncExternalStore(
    subscribe,
    () => format.format(new Date()),
    () => null,
  );
  return text ? <time dateTime={new Date().toISOString().slice(0, 10)}>{text}</time> : <span className="inline-block w-40" aria-hidden />;
}
