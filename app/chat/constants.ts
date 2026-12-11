import type { SessionMode } from '@/lib/types';

export { type SessionRow } from '@/lib/types';
export { type ModelId } from '@/lib/gemini-models';

export const chatStatusLabels: Record<SessionMode, string> = {
  ai: 'AI handling',
  requested: 'Waiting for staff',
  human: 'Staff handling',
  ended: 'Ended',
};
