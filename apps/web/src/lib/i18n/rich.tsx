import { Fragment, type ReactNode } from 'react';

/**
 * Renders a translated sentence that contains inline elements. The sentence is translated as a whole,
 * with `<name>…</name>` marking the words each element wraps, so word order can differ per language:
 *
 *   source:  'See the <link>privacy policy</link>.'
 *   usage:   rich(translated, { link: (text) => <a href="/privacy">{text}</a> })
 */
export function rich(text: string, tags: Record<string, (children: string) => ReactNode>): ReactNode {
  const parts: ReactNode[] = [];
  const pattern = /<(\w+)>(.*?)<\/\1>/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const [whole, name = '', inner = ''] = match;
    if (match.index > last) parts.push(text.slice(last, match.index));
    const render = tags[name];
    parts.push(<Fragment key={match.index}>{render ? render(inner) : inner}</Fragment>);
    last = match.index + whole.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}
