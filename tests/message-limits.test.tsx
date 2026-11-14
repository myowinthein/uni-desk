import { expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MAX_MESSAGE_LENGTH, messageTooLong } from '../lib/message-limits';
import { MessageLengthHint } from '../app/components/MessageLengthHint';

it('keeps the APIs and composers on the existing length contract, including emoji and trimmed drafts', () => {
  expect(MAX_MESSAGE_LENGTH).toBe(4000);
  expect(messageTooLong('  ' + '😀'.repeat(2000) + '  ')).toBe(false);
  expect(messageTooLong('😀'.repeat(2000) + 'a')).toBe(true);
});

it('keeps counters quiet for short messages and explains excess without removing text', () => {
  const hint = (value: string) => renderToStaticMarkup(createElement(MessageLengthHint, {
    id: 'message-limit', value, composing: false,
  }));
  expect(hint('Hello')).toContain('hidden=""');
  expect(hint('a'.repeat(3200))).toContain('3200 / 4000 characters');
  expect(hint('a'.repeat(4001))).toContain('1 character over the 4000-character limit');
});
