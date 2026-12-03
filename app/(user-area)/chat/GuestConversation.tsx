'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { ChatHeader } from '@/app/chat/components/ChatHeader';
import { ConversationSummary } from '@/app/chat/components/ConversationSummary';
import { getDeviceInfo, type DeviceInfo } from '@/lib/device-info';
import { useEventSource } from '@/lib/use-event-source';
import type { SessionMessage, SessionMode } from '@/lib/types';
import { isModel, type ModelId, type SessionRow } from '@/app/chat/constants';
import { MessageList } from '@/app/chat/components/MessageList';
import { useMessageScroll } from '@/app/chat/components/use-message-scroll';
import { ChatInput } from '@/app/chat/components/ChatInput';
import { ChatModelSelector } from '@/app/chat/components/ChatModelSelector';
import { useToast } from '@/app/components/ToastProvider';
import { messageTooLong } from '@/lib/message-limits';
import { GUEST_CHAT_TITLE_LIMIT, UNTITLED_CHAT, educationChatTitle } from '@/lib/chat-title';
import { useUserArea } from '../UserAreaContext';
import { ChatLoading } from './ChatLoading';

const guestModelStorageKey = 'uni-desk:guest-model';
const modeActionErrors = {
  'request-human': 'Could not request staff. Try again.',
  'return-to-ai': 'Could not switch back to AI. Try again.',
  end: 'Could not end the chat. Try again.',
};
type ModeAction = keyof typeof modeActionErrors;
type PendingSend = { clientMessageId: string; saved: boolean };

export default function GuestConversation({ guestId }: { guestId: string }) {
  const showToast = useToast();
  const {
    sessions,
    setSessions,
    sessionsLoaded,
    setActiveSessionId,
    pendingSession, setPendingSession,
  } = useUserArea();

  const [session, setSession] = useState<{ id: string; fresh: boolean } | null>(null);
  const sessionId = session?.id ?? null;
  const [persistedSessionId, setPersistedSessionId] = useState<string | null>(null);
  const isPersisted = session !== null && (!session.fresh || persistedSessionId === sessionId);
  const [messages, setMessages] = useState<SessionMessage[]>([]);
  const [mode, setMode] = useState<SessionMode>('ai');
  const [inputText, setInputText] = useState('');
  const [pendingSend, setPendingSend] = useState<PendingSend | null>(null);
  const [selectedModel, setSelectedModel] = useState<ModelId>();
  const [deviceInfo, setDeviceInfo] = useState<Partial<DeviceInfo>>({});
  const [typingSessionId, setTypingSessionId] = useState<string | null>(null);
  const [summarizing, setSummarizing] = useState(false);
  const [modeAction, setModeAction] = useState<ModeAction>();
  const [summary, setSummary] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const isLoading = pendingSend !== null;
  const thinking = mode === 'ai' && pendingSend?.saved && messages.at(-1)?.clientMessageId === pendingSend.clientMessageId;
  const pendingStatus = mode === 'human' && sessionId !== null && typingSessionId === sessionId
    ? 'typing'
    : thinking ? 'thinking' : null;
  const { historyRef, onHistoryScroll, followLatest } = useMessageScroll(sessionId, messages, pendingStatus);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const confirmedMessages = useRef<SessionMessage[]>([]);
  const snapshotRequest = useRef<AbortController | null>(null);
  const sessionsRequest = useRef<AbortController | null>(null);
  const sendRequest = useRef<AbortController | null>(null);
  const summaryRequest = useRef<AbortController | null>(null);
  const modeActionRequest = useRef<AbortController | null>(null);
  const retryTurn = useRef<{ id: string; text: string } | null>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const initialized = useRef(false);
  const selectPrompt = useCallback((prompt: string) => {
    setInputText((draft) => draft || prompt);
    textareaRef.current?.focus();
  }, []);

  useEffect(() => {
    setDeviceInfo(getDeviceInfo());
  }, []);

  useEffect(() => {
    try {
      const [storedGuest, model] = (sessionStorage.getItem(guestModelStorageKey) ?? '').split(':');
      if (storedGuest === guestId && isModel(model)) setSelectedModel(model);
    } catch {
      // The selector still works for this visit when browser storage is unavailable.
    }
  }, [guestId]);

  function selectModel(model?: ModelId) {
    if (model === selectedModel) return;
    setSelectedModel(model);
    try {
      if (model) sessionStorage.setItem(guestModelStorageKey, `${guestId}:${model}`);
      else sessionStorage.removeItem(guestModelStorageKey);
    } catch {
      // The choice remains available in memory.
    }
    showToast(model ? `Gemini model set to ${model}.` : 'Default model restored.');
  }

  // Session initialization + pendingSession handling
  useEffect(() => {
    if (!sessionsLoaded) return;

    if (!initialized.current) {
      initialized.current = true;
      if (pendingSession === 'new') {
        setPendingSession(null);
        setSession({ id: crypto.randomUUID(), fresh: true });
        setTimeout(() => textareaRef.current?.focus(), 0);
      } else if (pendingSession) {
        setPendingSession(null);
        setSession({ id: pendingSession, fresh: false });
      } else {
        const latest = sessions[0];
        setSession(latest ? { id: latest.id, fresh: false } : { id: crypto.randomUUID(), fresh: true });
      }
    } else if (pendingSession) {
      const p = pendingSession;
      setPendingSession(null);
      if (p === 'new') {
        setSession({ id: crypto.randomUUID(), fresh: true });
        setMessages([]);
        setMode('ai');
        setInputText('');
        if (textareaRef.current) setTimeout(() => textareaRef.current?.focus(), 0);
      } else if (p !== sessionId) {
        setSession({ id: p, fresh: false });
        setInputText('');
      }
    }
  }, [sessionsLoaded, sessions, pendingSession, setPendingSession, sessionId]);

  // Keep sidebar highlight in sync
  useEffect(() => {
    setActiveSessionId(sessionId);
  }, [sessionId, setActiveSessionId]);

  const confirmSentMessage = useCallback((savedMessages: SessionMessage[]) => {
    setPendingSend(current => {
      if (!current || current.saved) return current;
      return savedMessages.some(message => message.clientMessageId === current.clientMessageId)
        ? { ...current, saved: true } : current;
    });
  }, []);

  const fetchSession = useCallback(async (id: string, signal?: AbortSignal, preserveOptimistic = false) => {
    const previous = confirmedMessages.current;
    const res = await fetch(`/api/session/${id}`, { signal, cache: 'no-store' });
    if (res.status === 404) return [];
    if (!res.ok) return null;
    const data = (await res.json()) as { messages: SessionMessage[]; mode: SessionMode };
    if (!Array.isArray(data?.messages)) return null;
    // Keep any live update received while the snapshot request was in flight.
    if (!signal?.aborted && confirmedMessages.current === previous) {
      confirmedMessages.current = data.messages;
      confirmSentMessage(data.messages);
      if (preserveOptimistic) {
        const previousIds = new Set(previous.map((message) => message.clientMessageId));
        const savedIds = new Set(data.messages.map((message) => message.clientMessageId));
        setMessages((current) => [
          ...data.messages,
          ...current.filter(({ role, clientMessageId }) =>
            role === 'guest' && clientMessageId && !previousIds.has(clientMessageId) && !savedIds.has(clientMessageId)),
        ]);
      } else {
        setMessages(data.messages);
      }
      setMode(data.mode);
    }
    return data.messages;
  }, [confirmSentMessage]);

  const refreshSession = useCallback((id: string, preserveOptimistic = false) => {
    snapshotRequest.current?.abort();
    const controller = new AbortController();
    snapshotRequest.current = controller;
    fetchSession(id, controller.signal, preserveOptimistic).catch(() => {}).finally(() => {
      if (snapshotRequest.current === controller) snapshotRequest.current = null;
    });
  }, [fetchSession]);

  useEffect(() => {
    if (!session) return;
    confirmedMessages.current = [];
    setMessages([]);
    setMode('ai');
    setPendingSend(null);
    setTypingSessionId(null);
    setSummarizing(false);
    setModeAction(undefined);
    setSummary(null);
    setActionError(null);
    if (!session.fresh) refreshSession(session.id);
    return () => {
      clearTimeout(typingTimeoutRef.current ?? undefined);
      typingTimeoutRef.current = null;
      snapshotRequest.current?.abort();
      snapshotRequest.current = null;
      sendRequest.current?.abort();
      sendRequest.current = null;
      summaryRequest.current?.abort();
      summaryRequest.current = null;
      modeActionRequest.current?.abort();
      modeActionRequest.current = null;
      retryTurn.current = null;
    };
  }, [session, refreshSession]);

  const fetchSessions = useCallback(async () => {
    sessionsRequest.current?.abort();
    const controller = new AbortController();
    sessionsRequest.current = controller;
    try {
      const res = await fetch(`/api/guest/${guestId}/sessions`, { signal: controller.signal, cache: 'no-store' });
      if (!res.ok) return;
      const list = (await res.json()) as SessionRow[];
      if (!controller.signal.aborted) setSessions(list);
    } catch (error) {
      if (!controller.signal.aborted) throw error;
    } finally {
      if (sessionsRequest.current === controller) sessionsRequest.current = null;
    }
  }, [guestId, setSessions]);

  useEffect(() => () => sessionsRequest.current?.abort(), [guestId]);

  useEventSource(sessionId && (isPersisted || isLoading) ? `/api/session/${sessionId}/stream` : null, (e) => {
    try {
      const data = JSON.parse(e.data);
      if (data.typing) {
        setTypingSessionId(sessionId);
        clearTimeout(typingTimeoutRef.current ?? undefined);
        typingTimeoutRef.current = setTimeout(() => setTypingSessionId(null), 3000);
      } else if (data.titleChanged) {
        fetchSessions().catch(console.error);
      } else if (Array.isArray(data.messages)) {
        confirmedMessages.current = data.messages;
        confirmSentMessage(data.messages);
        setMessages(data.messages);
        setMode(data.mode);
        setTypingSessionId(null);
        clearTimeout(typingTimeoutRef.current ?? undefined);
        typingTimeoutRef.current = null;
      }
    } catch (err) { console.error('SSE parse error', err); }
  }, () => {
    if (sessionId) refreshSession(sessionId, true);
    if (isPersisted) fetchSessions().catch(console.error);
  }, true);

  const sendMessage = async () => {
    const text = inputText.trim();
    if (!text || messageTooLong(text) || sendRequest.current || !sessionId) return;

    followLatest();
    const retry = retryTurn.current?.text === text ? retryTurn.current : null;
    const clientMessageId = retry?.id ?? crypto.randomUUID();
    const controller = new AbortController();
    const { signal } = controller;
    const checkHistory = () => fetchSession(sessionId, signal).catch(() => null);
    const hasSavedTurn = (history: SessionMessage[] | null) => {
      const matchesTurn = (entry: SessionMessage) => entry.role === 'guest' && entry.clientMessageId === clientMessageId;
      return history?.some(matchesTurn) || confirmedMessages.current.some(matchesTurn);
    };
    const unknownDelivery = 'Could not check whether your message was saved. Try sending again to check its status.';
    sendRequest.current = controller;
    setActionError(null);
    setPendingSend({ clientMessageId, saved: false });

    try {
      if (retry) {
        const history = await checkHistory();
        if (signal.aborted) return;
        if (hasSavedTurn(history)) {
          retryTurn.current = null;
          setInputText('');
          setActionError('Your message was already saved.');
          fetchSessions().catch(console.error);
          return;
        }
        if (history === null) {
          setActionError(unknownDelivery);
          return;
        }
      }

      const now = new Date().toISOString();
      const optimistic: SessionMessage = { role: 'guest', text, timestamp: now, clientMessageId };
      retryTurn.current = { id: clientMessageId, text };
      setMessages((prev) => [...prev, optimistic]);
      setInputText('');

      const isNewSession = !sessions.some((s) => s.id === sessionId);
      const optimisticSession: SessionRow | null = isNewSession ? {
        id: sessionId, title: educationChatTitle(text, GUEST_CHAT_TITLE_LIMIT) ?? UNTITLED_CHAT, createdAt: now, lastActiveAt: now, mode: 'ai',
      } : null;
      if (optimisticSession) setSessions((prev) => [optimisticSession, ...prev]);

      const resp = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text, sessionId, guestId, model: selectedModel, deviceInfo, clientMessageId }),
        signal,
      }).catch(() => null);
      if (signal.aborted) return;
      if (resp?.ok) {
        retryTurn.current = null;
        if (!isPersisted) {
          setPersistedSessionId(sessionId);
          await checkHistory();
        }
        if (!signal.aborted && isNewSession) fetchSessions().catch(console.error);
        return;
      }

      const failure = await resp?.json().catch(() => null);
      const rejected = resp?.status === 429 || resp?.status === 401;
      const history = rejected ? [] : await checkHistory();
      if (signal.aborted) return;
      const savedByApi = (resp?.status === 503 || resp?.status === 409) && failure?.messageSaved === true;
      if (savedByApi || hasSavedTurn(history)) {
        setPersistedSessionId(sessionId);
        retryTurn.current = null;
        const unavailable = failure?.code === 'AI_WEB_UNAVAILABLE'
          ? 'Your message was saved. Web search is temporarily unavailable. Try again or check the university’s official admissions site.'
          : failure?.code === 'AI_RATE_LIMITED'
            ? 'Your message was saved, but the AI reached its request limit.'
            : 'Your message was saved, but the AI is temporarily unavailable.';
        setActionError(resp?.status === 503 && savedByApi ? unavailable : 'Your message was saved.');
        fetchSessions().catch(console.error);
        return;
      }

      setMessages((prev) => prev.filter((entry) => entry !== optimistic));
      if (optimisticSession && !history?.length && confirmedMessages.current.length === 0) {
        setSessions((prev) => prev.filter((entry) => entry !== optimisticSession));
      }
      setInputText((current) => current || inputText);
      if (rejected) retryTurn.current = null;
      setActionError(rejected
        ? failure?.error ?? 'Could not send your message. Try again.'
        : history === null ? unknownDelivery : 'Could not send your message. Please try again.');
    } finally {
      if (sendRequest.current === controller) {
        sendRequest.current = null;
        setPendingSend(null);
      }
    }
  };

  async function changeMode(action: ModeAction) {
    if (!sessionId || modeActionRequest.current) return;
    const controller = new AbortController();
    modeActionRequest.current = controller;
    setModeAction(action);
    setActionError(null);
    try {
      const res = await fetch(`/api/session/${sessionId}/${action}`, {
        method: 'POST',
        signal: controller.signal,
        ...(action === 'request-human' && {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ guestId }),
        }),
      });
      if (!res.ok && !controller.signal.aborted) setActionError(modeActionErrors[action]);
    } catch {
      if (!controller.signal.aborted) setActionError(modeActionErrors[action]);
    } finally {
      if (modeActionRequest.current === controller) {
        modeActionRequest.current = null;
        setModeAction(undefined);
      }
    }
  }

  const summarize = async () => {
    if (!sessionId || summaryRequest.current) return;
    const controller = new AbortController();
    summaryRequest.current = controller;
    setSummarizing(true);
    setSummary(null);
    setActionError(null);
    try {
      const res = await fetch(`/api/session/${sessionId}/summary${selectedModel ? `?model=${encodeURIComponent(selectedModel)}` : ''}`, { signal: controller.signal });
      if (!res.ok) throw new Error('Failed');
      const data = await res.json();
      if (summaryRequest.current === controller) setSummary(data.summary);
    } catch {
      if (summaryRequest.current === controller) setActionError('Could not generate a summary. Try again.');
    } finally {
      if (summaryRequest.current === controller) {
        summaryRequest.current = null;
        setSummarizing(false);
      }
    }
  };

  if (sessionId === null) return <ChatLoading />;

  return (
    <>
      <ChatHeader key={sessionId} title={sessions.find(item => item.id === sessionId)?.title || 'New chat'} mode={mode}
        hasMessages={isPersisted && messages.length > 0} busy={isLoading || summarizing || Boolean(modeAction)} summarizing={summarizing}
        ending={modeAction === 'end'} handoff={modeAction === 'request-human' ? 'request' : modeAction === 'return-to-ai' ? 'return' : undefined}
        onSummarize={summarize} onRequestHuman={() => void changeMode('request-human')}
        onSwitchToAI={() => void changeMode('return-to-ai')} onEnd={() => void changeMode('end')} />
      <MessageList
        messages={messages}
        mode={mode}
        pendingStatus={pendingStatus}
        historyRef={historyRef}
        onHistoryScroll={onHistoryScroll}
        onPrompt={inputText ? undefined : selectPrompt}
      />
      {actionError && (
        <div
          role="alert"
          style={{
            flexShrink: 0,
            margin: '0 16px 4px',
            padding: '8px 12px',
            fontSize: 13,
            color: 'var(--text)',
            background: 'rgba(220,38,38,0.08)',
            borderRadius: 8,
          }}
        >
          {actionError}
        </div>
      )}
      {summary !== null && <ConversationSummary summary={summary} onClose={() => setSummary(null)} />}
      <ChatInput
        inputText={inputText}
        isLoading={isLoading || Boolean(modeAction)}
        sending={pendingSend !== null && !pendingSend.saved}
        mode={mode}
        modelSelector={<ChatModelSelector key={sessionId} selectedModel={selectedModel}
          disabled={isLoading} onSelect={selectModel} />}
        textareaRef={textareaRef}
        onInputChange={setInputText}
        onSend={sendMessage}
      />
    </>
  );
}
