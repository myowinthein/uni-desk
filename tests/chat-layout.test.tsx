import { createElement, Fragment } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { isUntitledChat } from '../lib/chat-title';
import { ChatHeader } from '../app/chat/components/ChatHeader';
import { ChatActionIcon } from '../app/chat/components/ChatActionIcon';
import { ChatInput } from '../app/chat/components/ChatInput';
import { ChatModelSelector } from '../app/chat/components/ChatModelSelector';
import { ChatSidebar } from '../app/chat/components/ChatSidebar';
import { MessageList } from '../app/chat/components/MessageList';
import { ToastProvider } from '../app/components/ToastProvider';
import { WorkspaceChat } from '../app/workspace/workspace-chat';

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

it('keeps ended workspace recovery in the header while retaining the saved summary and disabling the composer', () => {
  const html = renderToStaticMarkup(createElement(Fragment, null,
    createElement(ChatHeader, { ...header, onResume: noop }),
    createElement(MessageList, {
      mode: 'ended', pendingStatus: null, historyRef: null, onHistoryScroll: noop,
      messages: [{ role: 'ai', kind: 'summary', text: 'The student asked about entry requirements.', timestamp: '2026-12-02' }],
    }),
    createElement(ChatInput, composer),
  ));
  const toolbar = html.slice(0, html.indexOf('</header>'));
  expect(toolbar).toContain('>Ended</span>');
  expect(toolbar).toContain('aria-label="Summarize chat"');
  expect(toolbar).toContain('aria-label="Resume chat"');
  expect(html.match(/aria-label="Summarize chat"/g)).toHaveLength(1);
  expect(html.match(/aria-label="Resume chat"/g)).toHaveLength(1);
  expect(html).toContain('The student asked about entry requirements.');
  expect(html).toContain('Chat summary');
  expect(html).toMatch(/<textarea[^>]*disabled=""/);
  expect(html).not.toContain('This chat has ended');
  expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Send<\/button>/);
  expect(html).not.toContain('Choose Gemini model');
});

it('blocks staff replies until staff take over and restores the draft once staff can reply', () => {
  const draft = 'Please share the name of the program.';
  const staffChat = (mode: 'ai' | 'requested' | 'human', readOnly = false) => renderToStaticMarkup(createElement(ToastProvider, {
    children: createElement(WorkspaceChat, {
      thread: {
        conversation: { id: 'chat', studentId: 'student', title: header.title, mode, updatedAt: '2026-12-02', hasStudentMessage: true },
        messages: [{ id: 'question', role: 'guest', text: 'Can you help with admissions?', timestamp: '2026-12-02' }],
      },
      staff: true, studentName: 'Jamie Chen', starterQuestions: [], readOnly, staffHref: '/workspace/staff',
      state: { draft, error: '' }, update: noop, lock: new Set<string>(), onThread: noop, onMode: noop, onDraft: noop,
    }),
  }));
  const ai = staffChat('ai');
  const blocked = staffChat('requested');
  const available = staffChat('human');
  const readOnly = staffChat('human', true);

  const staffHeader = ai.slice(0, ai.indexOf('</header>'));
  expect(staffHeader).toContain('aria-label="Take over chat"');
  expect(staffHeader).toMatch(/Admissions questions<\/span><\/h2>.*<bdi>Jamie Chen<\/bdi>/);
  expect(ai).not.toContain('Take over to reply');
  expect(ai).toMatch(/<textarea[^>]*disabled=""/);
  expect(ai).toMatch(/<button[^>]*disabled=""[^>]*>Send<\/button>/);
  expect(blocked).toMatch(/<textarea[^>]*disabled=""/);
  expect(blocked).not.toContain('Accept the request to reply');
  expect(blocked.slice(0, blocked.indexOf('</header>'))).toMatch(/<button(?![^>]*disabled=)[^>]*aria-label="Accept &amp; join"/);
  expect(blocked).toMatch(/<button[^>]*disabled=""[^>]*>Send<\/button>/);
  expect(blocked).not.toContain(draft);
  expect(available).toMatch(/<textarea(?![^>]*disabled=)[^>]*>Please share the name of the program\.<\/textarea>/);
  expect(available).toMatch(/<button(?![^>]*disabled=)[^>]*>Send<\/button>/);
  expect(readOnly).not.toContain('Assist as staff to reply');
  expect(readOnly).toMatch(/<textarea[^>]*disabled=""/);
  expect(readOnly).toMatch(/<button[^>]*disabled=""[^>]*>Send<\/button>/);
});

it('offers retry when the current AI attempt failed or timed out after returning from staff', () => {
  const renderChat = (attempt: { replyRevision?: number; replyPendingUntil?: string; replyError?: string }) =>
    renderToStaticMarkup(createElement(ToastProvider, {
      children: createElement(WorkspaceChat, {
        thread: {
          conversation: { id: 'chat', studentId: 'student', title: header.title, mode: 'ai', revision: 3, updatedAt: '2026-12-02', hasStudentMessage: true },
          messages: [{ id: 'question', role: 'guest', text: 'Can you help with admissions?', timestamp: '2026-12-02', ...attempt }],
        },
        staff: false, starterQuestions: [], readOnly: false, staffHref: '/workspace/staff',
        state: { draft: '', error: '' }, update: noop, lock: new Set<string>(), onThread: noop, onMode: noop, onDraft: noop,
      }),
    }));
  const expired = '2000-01-01T00:00:00Z';
  expect(renderChat({})).not.toContain('Retry AI answer');
  expect(renderChat({ replyPendingUntil: expired, replyRevision: 1 })).not.toContain('Retry AI answer');
  expect(renderChat({ replyError: 'AI is temporarily unavailable.', replyRevision: 1 })).not.toContain('Retry AI answer');
  expect(renderChat({ replyPendingUntil: expired, replyRevision: 3 })).toContain('Retry AI answer');
  expect(renderChat({ replyError: 'AI is temporarily unavailable.', replyRevision: 3 })).toContain('Retry AI answer');
});

it('keeps chat actions in the header and the model selector beside Send', () => {
  const html = renderToStaticMarkup(createElement(Fragment, null,
    createElement(ChatHeader, { ...header, mode: 'ai' }),
    createElement(ChatInput, { ...composer, mode: 'ai' }),
  ));
  const model = html.indexOf('aria-label="Choose Gemini model"');
  const send = html.indexOf('>Send</button>');
  const headerEnd = html.indexOf('</header>');
  const toolbar = html.slice(0, headerEnd);
  expect(toolbar.match(/aria-label="(Ask for staff|Summarize chat|End chat)"/g)).toEqual([
    'aria-label="Ask for staff"', 'aria-label="Summarize chat"', 'aria-label="End chat"',
  ]);
  expect(toolbar).toMatch(/class="chat-more-actions-panel" hidden=""/);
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
  expect(html).toContain('Your chats');
  expect(html).toContain('No chats yet.');
});

it('shows current labels for saved chat placeholders and preserves chat topics', () => {
  const legacyTitles = ['New conversation', 'Student conversation', 'Campus conversation series'];
  const sessions = legacyTitles.map((title, index) => ({
    id: String(index), title, mode: 'ai' as const, createdAt: '2026-12-02', lastActiveAt: '2026-12-02',
  }));
  const sidebar = renderToStaticMarkup(createElement(ChatSidebar, { sessions, sessionId: null, onSwitchSession: noop }));
  const heading = renderToStaticMarkup(createElement(ChatHeader, { ...header, title: legacyTitles[1] }));

  expect(isUntitledChat(legacyTitles[0])).toBe(true);
  expect(sidebar).toContain('<strong>New chat</strong>');
  expect(sidebar).toContain('<strong>Student chat</strong>');
  expect(sidebar).toContain('<strong>Campus conversation series</strong>');
  expect(sidebar).toContain('aria-label="Search chats"');
  expect(heading).toContain('>Student chat</span>');
});

it('keeps pending icon actions named for assistive technology without a visual loading label', () => {
  const html = renderToStaticMarkup(createElement(ChatActionIcon, { label: 'Ending…', pending: true }));
  expect(html).toContain('aria-label="Ending…"');
  expect(html).toContain('aria-busy="true"');
  expect(html).toContain('animate-spin');
  expect(html).not.toContain('chat-icon-label');
});
