import { describe, expect, it } from 'vitest';
import { applySettings, deriveProfile, normalizeEvents } from '../src/lib/derive';
import { planRoundId } from '../src/lib/rounds';
import type { SettingsUpdatedEvent } from '../src/lib/types';
import {
  makeAnswer,
  makeFocusLost,
  makePlan,
  makeTestAnswer,
  makeTestAssigned,
  makeTestSubmitted,
  makeWord,
} from './fixtures';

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

  it('切屏事件只汇总次数与最近时间，不推进计划、掌握度或作答统计', async () => {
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
    const first = makeFocusLost({
      at: '2026-12-16T01:03:00.000Z',
      date,
    });
    const second = makeFocusLost({
      at: '2026-12-16T01:08:00.000Z',
      date,
    });
    const previousDay = makeFocusLost({
      at: '2026-12-15T12:00:00.000Z',
      date: '2026-12-15',
    });
    const derived = await deriveProfile(WORDS, [plan, answer, first, second, previousDay], {
      now: new Date('2026-12-16T04:00:00.000Z'),
    });
    const summary = derived.days.get(date);
    expect(summary?.focusLossCount).toBe(2);
    expect(summary?.lastFocusLossAt).toBe(second.at);
    expect(summary?.answerCount).toBe(1);
    expect(summary?.firstObjectiveAttempts).toBe(1);
    expect(summary?.newLearned).toBe(1);
    expect(derived.todayProgress?.newDone).toBe(1);
    expect(derived.wordStates.get('w1')?.reps).toBe(1);
    expect(derived.days.get('2026-12-15')?.focusLossCount).toBe(1);
    expect(derived.days.get('2026-12-15')?.lastFocusLossAt).toBe(previousDay.at);
  });

  it('用提示答对的拼写计入首次客观正确率，但不能让历史错词恢复', async () => {
    const previousDate = '2026-12-16';
    const date = '2026-12-17';
    const previousWrong = makeAnswer({
      at: '2026-12-16T01:00:00.000Z',
      date: previousDate,
      wordId: 'w1',
      questionType: 'en-zh-choice',
      roundId: planRoundId(previousDate, 'plan-new', 'w1'),
      intent: 'plan-new',
      grade: 1,
      correct: false,
    });
    const previousPractice = makeAnswer({
      at: '2026-12-16T01:05:00.000Z',
      date: previousDate,
      wordId: 'w1',
      questionType: 'recall',
      roundId: 'practice|2026-12-16|w1|1',
      intent: 'practice',
      phase: 'practice',
      grade: 4,
      selfAssessed: true,
    });
    const reviewedWithHint = makeAnswer({
      at: '2026-12-17T01:00:00.000Z',
      date,
      wordId: 'w1',
      questionType: 'spelling',
      roundId: planRoundId(date, 'plan-review', 'w1'),
      intent: 'plan-review',
      phase: 'first',
      grade: 2,
      hintUsed: true,
      selfAssessed: false,
    });
    const derived = await deriveProfile(
      WORDS,
      [previousWrong, previousPractice, reviewedWithHint],
      { now: new Date('2026-12-17T04:00:00.000Z') },
    );
    const today = derived.days.get(date);
    expect(today?.firstObjectiveAttempts).toBe(1);
    expect(today?.firstObjectiveCorrect).toBe(1);
    expect(today?.spellingAttempts).toBe(1);
    expect(today?.spellingCorrect).toBe(1);
    expect(derived.wordStates.get('w1')?.activeWrong).toBe(true);
  });

  it('考试发布与提交会按考试 id 聚合，且不会进入日常学习统计', async () => {
    const date = '2026-12-16';
    const assigned = makeTestAssigned({
      at: '2026-12-16T02:00:00.000Z',
      date,
      assignment: {
        id: 'test-1',
        title: '每周测验',
        wordIds: ['w1', 'w2'],
        allowRetake: true,
      },
    });
    const duplicateAssignment = makeTestAssigned({
      id: 'test-assigned-duplicate',
      at: '2026-12-16T02:05:00.000Z',
      date,
      assignment: { id: 'test-1', title: '重复发布不应覆盖' },
    });
    const first = makeTestSubmitted({
      at: '2026-12-16T03:00:00.000Z',
      date,
      testId: 'test-1',
      answers: [
        makeTestAnswer({ wordId: 'w1', correct: true }),
        makeTestAnswer({ wordId: 'w2', correct: false }),
      ],
    });
    const second = makeTestSubmitted({
      at: '2026-12-16T04:00:00.000Z',
      date,
      testId: 'test-1',
      answers: [
        makeTestAnswer({ wordId: 'w1', correct: true }),
        makeTestAnswer({ wordId: 'w2', correct: true }),
      ],
    });
    const derived = await deriveProfile(
      WORDS,
      [second, assigned, duplicateAssignment, first],
      { now: new Date('2026-12-16T04:00:00.000Z') },
    );
    expect(derived.tests).toHaveLength(1);
    expect(derived.tests[0].assignment.title).toBe('每周测验');
    expect(derived.tests[0].assignedAt).toBe(assigned.at);
    expect(derived.tests[0].submissions.map((submission) => submission.id)).toEqual([
      first.id,
      second.id,
    ]);
    expect(derived.days.get(date)?.answerCount).toBe(0);
    expect(derived.days.get(date)?.newLearned).toBe(0);
    expect(derived.totalLearned).toBe(0);
    expect(derived.wordStates.get('w1')?.reps).toBe(0);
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
