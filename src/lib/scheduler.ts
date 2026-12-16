import { DefaultScheduler as createScheduler, Rating } from 'ts-fsrs';
import type { DefaultScheduler as SchedulerInstance, DefaultSchedulerCard } from 'ts-fsrs';
import { FSRS_MAX_INTERVAL, FSRS_MODEL, TS_FSRS_VERSION } from './constants';
import type { Grade, SchedulerSnapshot } from './types';

export type FsrsScheduler = SchedulerInstance<'FSRS-6'>;
export type FsrsCard = DefaultSchedulerCard<'FSRS-6'>;

const schedulerCache = new Map<number, Promise<FsrsScheduler>>();

function retentionKey(value: number): number {
  return Math.round(Math.min(0.99, Math.max(0.5, value)) * 100);
}

/** 记录并校验 FSRS 参数；修改 desiredRetention 会重建模型，历史答题事件保持不变。 */
export async function getScheduler(desiredRetention: number): Promise<FsrsScheduler> {
  const retention = retentionKey(desiredRetention);
  const cached = schedulerCache.get(retention);
  if (cached) return cached;
  const promise = createScheduler({
    version: FSRS_MODEL,
    desiredRetention: retention / 100,
    enableShortTerm: false,
    enableFuzz: false,
    maximumInterval: FSRS_MAX_INTERVAL,
  }).then((scheduler) => scheduler as FsrsScheduler);
  schedulerCache.set(retention, promise);
  try {
    return await promise;
  } catch (error) {
    schedulerCache.delete(retention);
    throw error;
  }
}

export async function schedulerSnapshot(desiredRetention: number): Promise<SchedulerSnapshot> {
  return {
    engine: 'ts-fsrs',
    packageVersion: TS_FSRS_VERSION,
    model: 'FSRS-6',
    desiredRetention: retentionKey(desiredRetention) / 100,
    enableShortTerm: false,
    enableFuzz: false,
    maximumInterval: FSRS_MAX_INTERVAL,
  };
}

export interface ReplayReview {
  at: string;
  grade: Grade;
}

/**
 * 根据一个词的全部有效评分重放 FSRS 状态。
 * 只传有效轮次（每个 roundId 的第一次正式作答/自评），不包含练习与纠错重答。
 */
export function replayCard(scheduler: FsrsScheduler, reviews: readonly ReplayReview[]): FsrsCard | null {
  if (reviews.length === 0) return null;
  let card: FsrsCard | null = null;
  for (const review of reviews) {
    let at = new Date(review.at);
    if (!Number.isFinite(at.getTime())) continue;
    if (!card) {
      card = scheduler.newCard({ now: at });
    } else if (card.lastReviewAt) {
      const last = new Date(card.lastReviewAt);
      // 设备时钟偏差或并发同步可能让时间逆序；FSRS 不接受负间隔。
      if (at.getTime() <= last.getTime()) at = new Date(last.getTime() + 1);
    }
    try {
      const result = scheduler.review({ card, grade: review.grade, now: at });
      card = result.card;
    } catch (error) {
      // 单条坏数据不应让整个存档无法读取。
      console.warn('FSRS review skipped', review, error);
    }
  }
  return card;
}

export function cardCurrentDue(card: FsrsCard | null): string | null {
  if (!card) return null;
  const due = card.dueAt instanceof Date ? card.dueAt : new Date(card.dueAt as unknown as string);
  return Number.isFinite(due.getTime()) ? due.toISOString() : null;
}

export function cardLastReview(card: FsrsCard | null): string | null {
  if (!card || !card.lastReviewAt) return null;
  const last = card.lastReviewAt instanceof Date ? card.lastReviewAt : new Date(card.lastReviewAt as unknown as string);
  return Number.isFinite(last.getTime()) ? last.toISOString() : null;
}

/**
 * 估算某时刻的预计记忆保留率（0–1）。读取失败时返回 null；界面必须标为模型估计。
 */
export function estimateRetention(scheduler: FsrsScheduler, card: FsrsCard | null, at: Date): number | null {
  if (!card || !card.lastReviewAt) return null;
  const last = new Date(card.lastReviewAt);
  if (!Number.isFinite(last.getTime())) return null;
  const elapsedDays = Math.max(0, (at.getTime() - last.getTime()) / 86_400_000);
  try {
    const model = scheduler.model as unknown as {
      forgettingCurve?: (state: FsrsCard, elapsed: number) => number;
    };
    if (typeof model.forgettingCurve !== 'function') return null;
    const value = model.forgettingCurve(card, elapsedDays);
    if (!Number.isFinite(value)) return null;
    return Math.min(1, Math.max(0, value));
  } catch {
    return null;
  }
}

export { Rating };
