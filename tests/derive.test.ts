import { describe, expect, it } from 'vitest';
import { applySettings, deriveProfile, normalizeEvents } from '../src/lib/derive';
import { planRoundId } from '../src/lib/rounds';
import type { SettingsUpdatedEvent } from '../src/lib/types';
import { makeAnswer, makePlan, makeWord } from './fixtures';

const WORDS = [makeWord('w1', { order: 1 }), makeWord('w2', { order: 2 })];

function settingsEvent(patch: SettingsUpdatedEvent['patch']): SettingsUpdatedEvent {
  return {
    schema: 1,
    id: 'settings-1',
    type: 'settings.updated',
    at: '2026-12-16T00:00:00.000Z',
    date: '2026-12-16',
    actorRole: 'admin',
    writerId: 'admin-test-device',
    deviceId: 'test-device',
    patch,
  };
}

describe('事件派生', () => {
  it('没有事件时今日仍有一天汇总，但没有任何学习记录', async () => {
    const derived = await deriveProfile(WORDS, [], { now: new Date('2026-12-16T04:00:00.000Z') });
    expect(derived.totalWords).toBe(2);
    expect(derived.totalLearned).toBe(0);
    expect(derived.today).toBe('2026-12-16');
    expect(derived.todayPlan).toBeNull();
    expect(derived.days.get('2026-12-16')?.answerCount).toBe(0);
    expect(derived.wordStates.get('w1')?.introduced).toBe(false);
  });

  it('计划和有效的新词作答会推进计划、词状态和当日汇总', async () => {
    const date = '2026-12-16';
    const plan = makePlan({
      at: '2026-12-16T00:30:00.000Z',
      newWordIds: ['w1'],
      targetNew: 1,
      reviewWordIds: [],
    });
    const answer = makeAnswer({
      at: '2026-12-16T01:00:00.000Z',
      date,
      wordId: 'w1',
      questionType: 'en-zh-choice',
      roundId: planRoundId(date, 'plan-new', 'w1'),
      intent: 'plan-new',
      grade: 3,
    });
    const derived = await deriveProfile(WORDS, [plan, answer], {
      now: new Date('2026-12-16T04:00:00.000Z'),
    });
    expect(derived.todayPlan?.id).toBe(plan.id);
    expect(derived.todayProgress?.newDone).toBe(1);
    expect(derived.todayProgress?.newTotal).toBe(1);
    expect(derived.todayProgress?.isComplete).toBe(true);
    expect(derived.totalLearned).toBe(1);
    expect(derived.newLearnedToday).toBe(1);
    const summary = derived.days.get('2026-12-16');
    expect(summary?.firstObjectiveAttempts).toBe(1);
    expect(summary?.firstObjectiveCorrect).toBe(1);
    expect(summary?.answerCount).toBe(1);
    const state = derived.wordStates.get('w1');
    expect(state?.introduced).toBe(true);
    expect(state?.level).toBe(1);
    expect(state?.dueAt).not.toBeNull();
    expect(state?.effectiveReviews).toHaveLength(1);
  });

  it('纠错重答不能推进正式计划轮次，也不会把词建立为已学习', async () => {
    const date = '2026-12-16';
    const plan = makePlan({
      at: '2026-12-16T00:30:00.000Z',
      newWordIds: ['w1'],
      targetNew: 1,
    });
    const retry = makeAnswer({
      at: '2026-12-16T01:00:00.000Z',
      date,
      wordId: 'w1',
      questionType: 'recall',
      roundId: planRoundId(date, 'plan-new', 'w1'),
      intent: 'plan-new',
      phase: 'retry',
      grade: 3,
    });
    const derived = await deriveProfile(WORDS, [plan, retry], {
      now: new Date('2026-12-16T04:00:00.000Z'),
    });
    expect(derived.todayProgress?.newDone).toBe(0);
    expect(derived.todayProgress?.isComplete).toBe(false);
    expect(derived.totalLearned).toBe(0);
    expect(derived.wordStates.get('w1')?.introduced).toBe(false);
    expect(derived.days.get('2026-12-16')?.answerCount).toBe(1);
  });

  it('相同事件 id 会被去重，设置值会被钳制', () => {
    const event = makeAnswer({
      id: 'same-event',
      at: '2026-12-16T01:00:00.000Z',
      date: '2026-12-16',
      questionType: 'recall',
      grade: 3,
    });
    expect(normalizeEvents([event, event, { ...event, at: '2026-12-16T02:00:00.000Z' }])).toHaveLength(1);

    const derivedSettings = applySettings([
      settingsEvent({ dailyNewTarget: 100, desiredRetention: 0.99, reviewLimit: 250 }),
    ]);
    expect(derivedSettings.dailyNewTarget).toBe(80);
    expect(derivedSettings.desiredRetention).toBe(0.97);
    expect(derivedSettings.reviewLimit).toBe(200);

    const lowSettings = applySettings([settingsEvent({ dailyNewTarget: 2 })]);
    expect(lowSettings.dailyNewTarget).toBe(15);
  });
});
