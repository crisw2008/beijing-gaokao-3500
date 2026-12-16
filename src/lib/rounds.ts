import type { Intent } from './types';

/**
 * 一轮 = 一个词在某个学习日的一次正式首次考查。
 * 用日期+词+意图组成稳定 roundId，这样多设备同时完成同一任务时也只算一轮。
 */
export function planRoundId(date: string, intent: 'plan-new' | 'plan-review', wordId: string): string {
  return `plan|${date}|${intent}|${wordId}`;
}

export function extraNewRoundId(date: string, wordId: string): string {
  return `extra-new|${date}|${wordId}`;
}

export function practiceRoundId(date: string, wordId: string, group: number, suffix = ''): string {
  return `practice|${date}|${wordId}|${group}${suffix ? `|${suffix}` : ''}`;
}

export function makeRoundId(intent: Intent, date: string, wordId: string, extra = ''): string {
  if (intent === 'plan-new' || intent === 'plan-review') return planRoundId(date, intent, wordId);
  if (intent === 'extra-new') return extraNewRoundId(date, wordId);
  if (intent === 'practice') return practiceRoundId(date, wordId, 0, extra);
  return `${intent}|${date}|${wordId}${extra ? `|${extra}` : ''}`;
}
