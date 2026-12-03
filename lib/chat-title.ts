import { isEducationQuestion } from './education-query';

export const UNTITLED_CHAT = 'New conversation';
export const WORKSPACE_PENDING_CHAT_TITLE = 'Student conversation';
export const GUEST_CHAT_TITLE_LIMIT = 40;
export const WORKSPACE_CHAT_TITLE_LIMIT = 72;

const greeting = /^(?:hi+|hey+|hello+|yo+|hiya|greetings|good (?:morning|afternoon|evening|night|day))(?: (?:there|everyone|again|uni desk))?$/u;
const smallTalk = /^(?:ok(?:ay)?|thanks|thank you|how are you(?: doing)?|what s up|what is up|sup|can you help(?: me)?|tests?|testing)$/u;

function hasTopic(text: string) {
  const words = text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return /\p{L}/u.test(words) && !greeting.test(words) && !smallTalk.test(words);
}

export function isUntitledChat(title: string) {
  return Boolean(title) && (title.trim().toLowerCase() === UNTITLED_CHAT.toLowerCase() || !hasTopic(title));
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
