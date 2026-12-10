import { isEducationQuestion } from './education-query';

export const UNTITLED_CHAT = 'New chat';
export const WORKSPACE_PENDING_CHAT_TITLE = 'Student chat';
export const WORKSPACE_CHAT_TITLE_LIMIT = 72;

const previousUntitledChat = 'New conversation';
const previousPendingTitle = 'Student conversation';

const greeting = /^(?:hi+|hey+|hello+|yo+|hiya|greetings|good (?:morning|afternoon|evening|night|day))(?: (?:there|everyone|again|uni desk))?$/u;
const smallTalk = /^(?:ok(?:ay)?|thanks|thank you|how are you(?: doing)?|what s up|what is up|sup|can you help(?: me)?|tests?|testing)$/u;

function hasTopic(text: string) {
  const words = text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return /\p{L}/u.test(words) && !greeting.test(words) && !smallTalk.test(words);
}

export function isUntitledChat(title: string) {
  const normalized = title.trim().toLowerCase();
  return Boolean(title) && (normalized === UNTITLED_CHAT.toLowerCase()
    || normalized === previousUntitledChat.toLowerCase() || !hasTopic(title));
}

export function isPendingChatTitle(title: string) {
  return title === WORKSPACE_PENDING_CHAT_TITLE || title === previousPendingTitle;
}

export function displayChatTitle(title: string) {
  if (title === previousUntitledChat) return UNTITLED_CHAT;
  if (isPendingChatTitle(title)) return WORKSPACE_PENDING_CHAT_TITLE;
  return title;
}

export function openingChatTitle(message: string, limit: number) {
  if (!message || isUntitledChat(message)) return undefined;
  const characters = Array.from(message.trim().replace(/\s+/g, ' '));
  return characters.length > limit ? characters.slice(0, limit).join('') + '…' : characters.join('');
}

export function educationChatTitle(message: string, limit: number) {
  return isEducationQuestion(message) ? openingChatTitle(message, limit) : undefined;
}

export function suggestedChatTitle(value: unknown, limit: number) {
  if (typeof value !== 'string') return undefined;
  const title = openingChatTitle(value.trim().replace(/^["“]|["”]$/g, ''), limit);
  return title?.replace(/\s+…$/, '…');
}
