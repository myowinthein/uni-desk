import { createElement, Fragment } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { ChatHeader } from '../app/chat/components/ChatHeader';
import { ChatInput } from '../app/chat/components/ChatInput';
import { ChatModelSelector } from '../app/chat/components/ChatModelSelector';
import { ChatSidebar } from '../app/chat/components/ChatSidebar';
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
  textareaRef: { current: null }, onInputChange: noop, onSend: noop,
  modelSelector: createElement(ChatModelSelector, { onSelect: noop }),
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
  expect(html).not.toContain('Default model');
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

it('keeps conversation actions in the header and the model selector beside Send', () => {
  const html = renderToStaticMarkup(createElement(Fragment, null,
    createElement(ChatHeader, { ...header, mode: 'ai' }),
    createElement(ChatInput, { ...composer, mode: 'ai' }),
  ));
  const model = html.indexOf('aria-label="Gemini model, Default model"');
  const send = html.indexOf('>Send</button>');
  const headerEnd = html.indexOf('</header>');
  const handoff = html.indexOf('>Ask for staff</button>');
  const disclosure = html.indexOf('aria-label="More chat actions"');
  const panel = html.match(/<div [^>]+class="chat-more-actions-panel"[^>]*>(.*?)<\/div>/);
  expect(html.slice(0, headerEnd)).toContain('>Ask for staff</button>');
  expect(disclosure).toBeGreaterThan(handoff);
  expect(disclosure).toBeLessThan(headerEnd);
  expect(panel?.[0]).toMatch(/hidden=""/);
  expect(panel?.[1]).toContain('>Summary</button>');
  expect(panel?.[1]).toContain('>End chat</button>');
  expect(model).toBeGreaterThan(html.indexOf('</textarea>'));
  expect(send).toBeGreaterThan(model);
});

it('keeps the draft editable while a new workspace chat is being saved', () => {
  const html = renderToStaticMarkup(createElement(ChatInput, {
    ...composer, mode: 'ai', inputText: 'Admissions question', sending: true,
    sendDisabled: true, pendingLabel: 'Opening chat…',
  }));

  const textarea = html.match(/<textarea[^>]*>Admissions question<\/textarea>/)?.[0];
  expect(textarea).toBeDefined();
  expect(textarea).not.toContain('disabled');
  expect(html).toMatch(/<button[^>]*class="desk-primary"[^>]*disabled=""[^>]*>.*Opening chat…/);
});

it('shows the student name once when it already titles the sidebar', () => {
  const html = renderToStaticMarkup(createElement(ChatSidebar, {
    sessions: [], sessionId: null, name: 'Jamie Chen', onSwitchSession: noop,
  }));
  expect(html.match(/Jamie Chen/g)).toHaveLength(1);
  expect(html).toContain('Your conversations');
});
