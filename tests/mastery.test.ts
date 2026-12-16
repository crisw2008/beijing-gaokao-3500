import { describe, expect, it } from 'vitest';
import { computeMastery, isQualityCorrect } from '../src/lib/mastery';
import type { QuestionType } from '../src/lib/types';
import { makeAnswer } from './fixtures';

function qualityEvent(
  date: string,
  minute: number,
  questionType: QuestionType,
  roundId: string,
  grade: 1 | 2 | 3 | 4 = 3,
) {
  return makeAnswer({
    at: `${date}T01:${String(minute).padStart(2, '0')}:00.000Z`,
    date,
    wordId: 'w1',
    questionType,
    roundId,
    grade,
  });
}

describe('掌握度规则', () => {
  it('没有证据性作答时保持在 L0', () => {
    const result = computeMastery([]);
    expect(result.level).toBe(0);
    expect(result.evidenceCount).toBe(0);
    expect(result.levelHistory).toEqual([]);
  });

  it('一次主动回忆加一次独立正确后可到 L2', () => {
    const events = [
      qualityEvent('2026-12-10', 1, 'recall', 'r1'),
      qualityEvent('2026-12-10', 2, 'en-zh-choice', 'r2'),
    ];
    const result = computeMastery(events);
    expect(result.level).toBe(2);
    expect(result.activeRecallRounds).toBe(1);
    expect(result.qualityCorrectRounds).toBe(2);
    expect(result.activeRecallCorrectDates).toEqual(['2026-12-10']);
    expect(result.correctDates).toEqual(['2026-12-10']);
  });

  it('同一天重复答对拼写不能直接升到 L3', () => {
    const events = [
      qualityEvent('2026-12-10', 1, 'recall', 'r1'),
      qualityEvent('2026-12-10', 2, 'en-zh-choice', 'r2'),
      qualityEvent('2026-12-10', 3, 'spelling', 'r3'),
      qualityEvent('2026-12-10', 4, 'spelling', 'r4'),
    ];
    const result = computeMastery(events);
    expect(result.level).toBe(2);
    expect(result.spellingCorrectDates).toEqual(['2026-12-10']);
    expect(result.spellingRounds).toBe(2);
  });

  it('两个不同日期的独立拼写加跨日正确记录可到 L3', () => {
    const events = [
      qualityEvent('2026-12-10', 1, 'recall', 'r1'),
      qualityEvent('2026-12-10', 2, 'en-zh-choice', 'r2'),
      qualityEvent('2026-12-11', 1, 'spelling', 'r3'),
      qualityEvent('2026-12-12', 1, 'spelling', 'r4'),
    ];
    const result = computeMastery(events);
    expect(result.level).toBe(3);
    expect(result.spellingCorrectDates).toEqual(['2026-12-11', '2026-12-12']);
    expect(result.correctDates.length).toBe(3);
  });

  it('跨两周满足记忆证据后可到 L4', () => {
    const events = [
      qualityEvent('2026-11-01', 1, 'recall', 'r1'),
      qualityEvent('2026-11-02', 1, 'en-zh-choice', 'r2'),
      qualityEvent('2026-11-03', 1, 'spelling', 'r3'),
      qualityEvent('2026-11-04', 1, 'spelling', 'r4'),
      qualityEvent('2026-11-05', 1, 'recall', 'r5'),
      qualityEvent('2026-11-15', 1, 'en-zh-choice', 'r6'),
    ];
    const result = computeMastery(events);
    expect(result.level).toBe(4);
    expect(result.correctDates.length).toBe(6);
    expect(result.activeRecallCorrectDates).toEqual(['2026-11-01', '2026-11-05']);
    expect(result.spellingCorrectDates).toEqual(['2026-11-03', '2026-11-04']);
    expect(result.correctWeeks.length).toBeGreaterThanOrEqual(2);
  });

  it('最近一次 Again 会清零 L2 以上的累计证据并降级', () => {
    const events = [
      qualityEvent('2026-12-10', 1, 'recall', 'r1'),
      qualityEvent('2026-12-10', 2, 'en-zh-choice', 'r2'),
      qualityEvent('2026-12-11', 1, 'spelling', 'r3'),
      qualityEvent('2026-12-12', 1, 'spelling', 'r4'),
      makeAnswer({
        at: '2026-12-13T01:00:00.000Z',
        date: '2026-12-13',
        wordId: 'w1',
        questionType: 'recall',
        roundId: 'again-1',
        grade: 1,
      }),
    ];
    const result = computeMastery(events);
    expect(result.level).toBe(1);
    expect(result.correctDates).toEqual([]);
    expect(result.activeRecallCorrectDates).toEqual([]);
    expect(result.spellingCorrectDates).toEqual([]);
    expect(result.qualityCorrectRounds).toBe(0);
    expect(result.levelHistory[result.levelHistory.length - 1].level).toBe(1);
  });

  it('带提示的作答和自评 Hard 不算质量正确', () => {
    const hinted = makeAnswer({
      at: '2026-12-10T01:00:00.000Z',
      date: '2026-12-10',
      wordId: 'w1',
      questionType: 'spelling',
      roundId: 'r-hint',
      grade: 2,
      hintUsed: true,
    });
    const hardRecall = makeAnswer({
      at: '2026-12-10T01:05:00.000Z',
      date: '2026-12-10',
      wordId: 'w1',
      questionType: 'recall',
      roundId: 'r-hard',
      grade: 2,
      independent: false,
    });
    expect(isQualityCorrect(hinted)).toBe(false);
    expect(isQualityCorrect(hardRecall)).toBe(false);
    const result = computeMastery([hinted, hardRecall]);
    expect(result.level).toBe(1);
    expect(result.qualityCorrectRounds).toBe(0);
  });

  it('纠错重答不进入证据与等级累计', () => {
    const retry = makeAnswer({
      at: '2026-12-10T01:00:00.000Z',
      date: '2026-12-10',
      wordId: 'w1',
      questionType: 'spelling',
      roundId: 'r-retry',
      grade: 3,
      phase: 'retry',
    });
    expect(isQualityCorrect(retry)).toBe(false);
    const result = computeMastery([retry]);
    expect(result.evidenceCount).toBe(0);
    expect(result.qualityCorrectRounds).toBe(0);
    expect(result.level).toBe(0);
  });
});
