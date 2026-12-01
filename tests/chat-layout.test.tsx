import { createElement, Fragment } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { ChatHeader } from '../app/chat/components/ChatHeader';
import { ChatInput } from '../app/chat/components/ChatInput';
import { ConversationSummary } from '../app/chat/components/ConversationSummary';
import { MessageList } from '../app/chat/components/MessageList';

const noop = () => {};
const header = {
  title: 'Admissions questions', mode: 'ended' as const, hasMessages: true,
  busy: false, summarizing: false, onSummarize: noop, onRequestHuman: noop,
  onSwitchToAI: noop, onEnd: noop,
};
const composer = {
  inputText: '', isLoading: false, mode: 'ended' as const,
  textareaRef: { current: null }, onInputChange: noop, onSend: noop, onModelSelect: noop,
};

it('keeps ended workspace recovery in the header while retaining the saved summary and hiding the composer', () => {
  const html = renderToStaticMarkup(createElement(Fragment, null,
    createElement(ChatHeader, { ...header, onResume: noop }),
    createElement(MessageList, {
      mode: 'ended', pendingStatus: null, historyRef: null, onHistoryScroll: noop,
      messages: [{ role: 'ai', kind: 'summary', text: 'The student asked about entry requirements.', timestamp: '2026-12-02' }],
    }),
    createElement(ChatInput, composer),
  ));
  const toolbar = html.slice(0, html.indexOf('</header>'));
  expect(toolbar).toContain('>Summary</button>');
  expect(toolbar).toContain('>Resume chat</button>');
  expect(html.match(/>Summary<\/button>/g)).toHaveLength(1);
  expect(html.match(/>Resume chat<\/button>/g)).toHaveLength(1);
  expect(html).toContain('The student asked about entry requirements.');
  expect(html).not.toContain('<textarea');
  expect(html).not.toContain('desk-composer');
});

it('keeps a guest summary readable after ending without offering an unsupported resume action', () => {
  const html = renderToStaticMarkup(createElement(Fragment, null,
    createElement(ChatHeader, header),
    createElement(ConversationSummary, { summary: 'Review the program prerequisites.', onClose: noop }),
    createElement(ChatInput, composer),
  ));
  expect(html.match(/>Summary<\/button>/g)).toHaveLength(1);
  expect(html).toContain('Review the program prerequisites.');
  expect(html).toContain('aria-label="Close summary"');
  expect(html).not.toContain('Resume chat');
  expect(html).not.toContain('<textarea');
});
