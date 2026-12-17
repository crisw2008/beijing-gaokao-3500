import { describe, expect, it } from 'vitest';
import {
  buildExtraNewQueue,
  buildLearningSessionQueue,
  buildPlanPayload,
  buildQuestion,
  chooseRetryType,
  chooseReviewQuestionType,
  evaluateObjective,
  evaluateRecall,
  evaluateSpelling,
  isRetryWorthy,
  isSpellingAccepted,
  makeRetryItem,
  retryInsertIndex,
  retryInsertIndexForQueue,
  spellingIssues,
} from '../src/lib/study';
import { extraNewRoundId, planRoundId, practiceRoundId, previewRoundId } from '../src/lib/rounds';
import type { LearnItem, QuestionSnapshot } from '../src/lib/types';
import { DEFAULT_TEST_SETTINGS, makeAnswer, makeDerived, makePlan, makeWord, makeWordState } from './fixtures';

function item(overrides: Partial<LearnItem> = {}): LearnItem {
  return {
    id: 'item-1',
    wordId: 'w1',
    intent: 'plan-review',
    phase: 'first',
    roundId: 'round-1',
    questionType: 'en-zh-choice',
    mode: 'question',
    ...overrides,
  };
}

function snapshot(overrides: Partial<QuestionSnapshot> = {}): QuestionSnapshot {
  return {
    type: 'en-zh-choice',
    prompt: 'alpha',
    choices: ['a', 'b', 'c', 'd'],
    answer: 'b',
    answerIndex: 1,
    ...overrides,
  };
}

describe('拼写判定', () => {
  it('接受已核验的英美拼写，但大小写敏感的缩写不允许改变大小写', () => {
    const colour = makeWord('w-colour', { word: 'colour', answer: 'colour', aliases: ['color'] });
    expect(isSpellingAccepted(colour, 'color')).toBe(true);
    expect(isSpellingAccepted(colour, 'Colour')).toBe(true);
    expect(isSpellingAccepted(colour, 'colours')).toBe(false);

    const ad = makeWord('w-ad', { word: 'AD', answer: 'AD', caseSensitive: true });
    expect(isSpellingAccepted(ad, 'AD')).toBe(true);
    expect(isSpellingAccepted(ad, 'ad')).toBe(false);

    const tshirt = makeWord('w-tshirt', {
      word: 'T-shirt',
      answer: 'T-shirt',
      caseSensitive: true,
    });
    expect(isSpellingAccepted(tshirt, 'Tshirt')).toBe(true);
    expect(isSpellingAccepted(tshirt, 't-shirt')).toBe(false);
  });

  it('给出基本的拼写错误分类', () => {
    expect(spellingIssues('color', 'colr')).toContain('遗漏字母');
    expect(spellingIssues('color', 'colour')).toContain('多写字母');
    expect(spellingIssues('color', 'colro').length).toBeGreaterThan(0);
    expect(spellingIssues('color', 'color')).toEqual([]);
    expect(spellingIssues('たべる', 'たべ', 'ja')).toContain('遗漏字符');
    expect(spellingIssues('たべる', 'たべるる', 'ja')).toContain('多写字符');
    expect(spellingIssues('たべる', 'たべる', 'ja')).toEqual([]);
  });
});

describe('评分与重测队列', () => {
  it('选择题正确、错误和提示的使用分别产生正确评分', () => {
    const question = snapshot();
    const right = evaluateObjective(question, 'b');
    expect(right.correct).toBe(true);
    expect(right.grade).toBe(3);
    expect(right.independent).toBe(true);

    const wrong = evaluateObjective(question, 'a');
    expect(wrong.correct).toBe(false);
    expect(wrong.grade).toBe(1);

    const hinted = evaluateObjective(question, 'b', true);
    expect(hinted.grade).toBe(2);
    expect(hinted.independent).toBe(false);
  });

  it('自评 Hard 算完成但不算独立质量正确，Again 算失败', () => {
    expect(evaluateRecall(2).correct).toBe(true);
    expect(evaluateRecall(2).independent).toBe(false);
    expect(evaluateRecall(2).grade).toBe(2);
    expect(evaluateRecall(1).correct).toBe(false);
    expect(evaluateRecall(3).independent).toBe(true);
  });

  it('回忆题使用提示后不按高自评计分，且会被重测', () => {
    const hinted = evaluateRecall(4, true);
    expect(hinted.correct).toBe(true);
    expect(hinted.grade).toBe(2);
    expect(hinted.independent).toBe(false);
    expect(hinted.hintUsed).toBe(true);
    expect(evaluateRecall(1, true).grade).toBe(1);
  });

  it('拼写评分区分提示与大小写', () => {
    const word = makeWord('w-ad', { word: 'AD', answer: 'AD', caseSensitive: true });
    expect(evaluateSpelling(word, 'AD', false).grade).toBe(3);
    expect(evaluateSpelling(word, 'AD', true).grade).toBe(2);
    expect(evaluateSpelling(word, 'ad', false).correct).toBe(false);
  });

  it('错题重测会换成不同题型，且不再触发第二次重测', () => {
    const spellable = makeWord('w1');
    const phrase = makeWord('w2', { kind: 'phrase', spellable: false });
    expect(chooseRetryType(spellable, 'en-zh-choice')).toBe('recall');
    expect(chooseRetryType(spellable, 'recall')).toBe('en-zh-choice');
    expect(chooseRetryType(spellable, 'zh-en-choice')).toBe('spelling');
    expect(chooseRetryType(phrase, 'zh-en-choice')).toBe('recall');

    const original = item({ questionType: 'en-zh-choice', phase: 'first' });
    const retry = makeRetryItem(original, spellable, 'en-zh-choice');
    expect(retry.phase).toBe('retry');
    expect(retry.questionType).toBe('recall');
    expect(retry.originalType).toBe('en-zh-choice');
    expect(retryInsertIndex(10)).toBe(3);
    expect(retryInsertIndex(0)).toBe(0);

    const previewQueue = [
      item({ id: 'p1', mode: 'preview' }),
      item({ id: 'p2', mode: 'preview' }),
      item({ id: 'p3', mode: 'preview' }),
      item({ id: 'p4', mode: 'preview' }),
      item({ id: 'q1', mode: 'question' }),
    ];
    expect(retryInsertIndexForQueue(previewQueue)).toBe(4);
    expect(
      retryInsertIndexForQueue([
        item({ id: 'q1', mode: 'question' }),
        item({ id: 'q2', mode: 'question' }),
        item({ id: 'q3', mode: 'question' }),
        item({ id: 'q4', mode: 'question' }),
      ]),
    ).toBe(3);

    const wrong = evaluateObjective(snapshot({ type: 'en-zh-choice' }), 'a');
    expect(isRetryWorthy(wrong, 'first', wrong.grade)).toBe(true);
    expect(isRetryWorthy(wrong, 'retry', wrong.grade)).toBe(false);
    const right = evaluateObjective(snapshot({ type: 'en-zh-choice' }), 'b');
    expect(isRetryWorthy(right, 'first', right.grade)).toBe(false);
    const hinted = evaluateObjective(snapshot({ type: 'en-zh-choice' }), 'b', true);
    expect(isRetryWorthy(hinted, 'first', hinted.grade)).toBe(true);
  });
});

describe('每日计划与学习队列', () => {
  it('新词按固定学习顺序取，每日最低目标为 15 个', async () => {
    const words = [
      makeWord('a', { order: 3 }),
      makeWord('b', { order: 1 }),
      makeWord('c', { order: 4 }),
      makeWord('d', { order: 2 }),
    ];
    const state = makeDerived([]);
    const payload = await buildPlanPayload(words, state, {
      ...DEFAULT_TEST_SETTINGS,
      dailyNewTarget: 2,
    }, '2026-12-16');
    // 目标被提升到最低 15；词库只有 4 个未学词，因此取全部。
    expect(payload.targetNew).toBe(4);
    expect(payload.newWordIds).toEqual(['b', 'd', 'a', 'c']);
  });

  it('到期复习优先取预计保留率更低的词，并遵守复习上限', async () => {
    const words = [
      makeWord('w1'),
      makeWord('w2'),
      makeWord('w3'),
      makeWord('new-1', { order: 10 }),
      makeWord('new-2', { order: 11 }),
    ];
    const states = [
      makeWordState('w1', { dueAt: '2026-12-16T05:00:00.000Z', retrievability: 0.9 }),
      makeWordState('w2', { dueAt: '2026-12-16T06:00:00.000Z', retrievability: 0.6 }),
      makeWordState('w3', { dueAt: '2026-12-16T07:00:00.000Z', retrievability: 0.75 }),
    ];
    const state = makeDerived(states);
    const payload = await buildPlanPayload(
      words,
      state,
      { ...DEFAULT_TEST_SETTINGS, dailyNewTarget: 1, reviewLimit: 2 },
      '2026-12-16',
    );
    // 设置的目标低于 15 时按最低目标计算；本词库只有 2 个未学词。
    expect(payload.targetNew).toBe(2);
    expect(payload.newWordIds).toEqual(['new-1', 'new-2']);
    expect(payload.reviewWordIds).toEqual(['w2', 'w3']);
    expect(payload.reviewRemaining).toBe(1);
    expect(payload.config.desiredRetention).toBe(0.9);
  });

  it('计划完成后可以按组继续学习新词：先预览，再随机检测和巩固', () => {
    const words = Array.from({ length: 8 }, (_, index) =>
      makeWord(`w${index + 1}`, { order: index + 1 }),
    );
    const date = '2026-12-16';
    const state = makeDerived([makeWordState('w1'), makeWordState('w2')]);
    const queue = buildExtraNewQueue({ words, state, date });
    const expectedIds = ['w3', 'w4', 'w5', 'w6', 'w7'];

    // 1 组 = 5 个预览 + 5 个正式检测 + 5 个组内巩固。
    expect(queue).toHaveLength(15);
    expect(queue.slice(0, 5).every((entry) => entry.mode === 'preview')).toBe(true);
    expect(queue.slice(0, 5).map((entry) => entry.wordId)).toEqual(expectedIds);
    expect(queue.slice(0, 5).every((entry) => entry.intent === 'extra-new')).toBe(true);

    const formal = queue.slice(5, 10);
    expect(formal.every((entry) => entry.intent === 'extra-new')).toBe(true);
    expect(formal.every((entry) => entry.mode === 'question')).toBe(true);
    expect(formal.every((entry) => entry.phase === 'first')).toBe(true);
    expect(formal.map((entry) => entry.wordId).sort()).toEqual([...expectedIds].sort());
    // 检测顺序不能和预览顺序相同。
    expect(formal.map((entry) => entry.wordId)).not.toEqual(expectedIds);
    expect(formal.every((entry) => entry.roundId === extraNewRoundId(date, entry.wordId))).toBe(
      true,
    );

    const practice = queue.slice(10);
    expect(practice.every((entry) => entry.intent === 'extra-new')).toBe(true);
    expect(practice.every((entry) => entry.mode === 'question')).toBe(true);
    expect(practice.every((entry) => entry.phase === 'practice')).toBe(true);
    expect(practice.map((entry) => entry.wordId).sort()).toEqual([...expectedIds].sort());
    expect(practice.map((entry) => entry.wordId)).not.toEqual(expectedIds);
    expect(
      practice.every(
        (entry) => entry.roundId === practiceRoundId(date, entry.wordId, 1, 'extra'),
      ),
    ).toBe(true);

    // 同一日期/词组的顺序可复现，刷新或恢复会话不会跳变。
    const again = buildExtraNewQueue({ words, state, date });
    expect(again.slice(5, 10).map((entry) => entry.wordId)).toEqual(
      formal.map((entry) => entry.wordId),
    );
    expect(again.slice(10).map((entry) => entry.wordId)).toEqual(
      practice.map((entry) => entry.wordId),
    );

    const allIntroduced = makeDerived(words.map((word) => makeWordState(word.id)));
    expect(buildExtraNewQueue({ words, state: allIntroduced, date })).toEqual([]);
  });

  it('复习后先整体预览全部新词；检测和巩固的组序、组内词序随机会打乱', () => {
    const words = Array.from({ length: 8 }, (_, index) => makeWord(`w${index + 1}`));
    const plan = makePlan({
      newWordIds: ['w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'w7'],
      reviewWordIds: ['w8'],
    });
    const date = '2026-12-16';
    const build = () =>
      buildLearningSessionQueue({
        words,
        state: makeDerived([makeWordState('w8')]),
        plan,
        date,
      });
    const queue = build();
    // 1 复习 + 7 新词预览 + (5 检测 + 5 巩固) + (2 检测 + 2 巩固)
    expect(queue).toHaveLength(1 + 7 + 5 + 5 + 2 + 2);
    expect(queue[0].intent).toBe('plan-review');
    expect(queue.slice(1, 8).every((entry) => entry.mode === 'preview')).toBe(true);
    expect(queue.slice(1, 8).map((entry) => entry.wordId)).toEqual(plan.newWordIds);
    expect(queue[1].roundId).toBe(previewRoundId(date, 'w1'));
    expect(queue[1].intent).toBe('plan-new');
    expect(queue[1].phase).toBe('first');

    const formal = queue.filter(
      (entry) => entry.intent === 'plan-new' && entry.mode === 'question',
    );
    const practice = queue.filter((entry) => entry.intent === 'practice');
    const originalGroupOf = (wordId: string) =>
      plan.newWordIds.indexOf(wordId) < 5 ? 1 : 2;
    const group1 = plan.newWordIds.slice(0, 5);
    const group2 = plan.newWordIds.slice(5);

    expect(formal).toHaveLength(7);
    expect(practice).toHaveLength(7);
    expect(formal.every((entry) => entry.questionType === 'en-zh-choice')).toBe(true);
    expect(practice.every((entry) => entry.phase === 'practice')).toBe(true);
    expect(practice.every((entry) => entry.questionType === 'recall')).toBe(true);
    expect(formal.map((entry) => entry.wordId).sort()).toEqual(
      [...plan.newWordIds].sort(),
    );
    expect(practice.map((entry) => entry.wordId).sort()).toEqual(
      [...plan.newWordIds].sort(),
    );
    expect(formal.map((entry) => entry.wordId)).not.toEqual(plan.newWordIds);
    expect(practice.map((entry) => entry.wordId)).not.toEqual(plan.newWordIds);

    // 两个分组的组顺序打乱：先检测第二组，再检测第一组。
    const newQuestions = queue.filter(
      (entry) =>
        entry.mode === 'question' &&
        (entry.intent === 'plan-new' || entry.intent === 'practice'),
    );
    expect(originalGroupOf(newQuestions[0].wordId)).toBe(2);
    expect(newQuestions[0].group).toBe(1);
    expect(newQuestions[newQuestions.length - 1].group).toBe(2);
    expect(
      formal.filter((entry) => originalGroupOf(entry.wordId) === 1).map((entry) => entry.wordId),
    ).not.toEqual(group1);
    expect(
      formal.filter((entry) => originalGroupOf(entry.wordId) === 2).map((entry) => entry.wordId),
    ).not.toEqual(group2);
    expect(
      practice
        .filter((entry) => originalGroupOf(entry.wordId) === 1)
        .map((entry) => entry.wordId),
    ).not.toEqual(group1);

    // 稳定 roundId：正式题仍按 planRoundId；巩固仍按原始分组号，不随展示分组变化。
    expect(
      formal.every((entry) => entry.roundId === planRoundId(date, 'plan-new', entry.wordId)),
    ).toBe(true);
    expect(
      practice.every(
        (entry) =>
          entry.roundId ===
          practiceRoundId(date, entry.wordId, originalGroupOf(entry.wordId)),
      ),
    ).toBe(true);

    // 同一计划/日期重建队列，顺序保持可复现。
    const again = build();
    expect(
      again
        .filter((entry) => entry.intent === 'plan-new' && entry.mode === 'question')
        .map((entry) => entry.wordId),
    ).toEqual(formal.map((entry) => entry.wordId));
    expect(
      again.filter((entry) => entry.intent === 'practice').map((entry) => entry.wordId),
    ).toEqual(practice.map((entry) => entry.wordId));
  });

  it('已经完成正式轮次的词不再出现初识题，但未完成的组内巩固仍可能出现', () => {
    const words = [makeWord('w1'), makeWord('w2'), makeWord('w3')];
    const plan = makePlan({ newWordIds: ['w1', 'w2', 'w3'] });
    const date = '2026-12-16';
    const answered = makeAnswer({
      at: '2026-12-16T02:00:00.000Z',
      date,
      wordId: 'w1',
      questionType: 'en-zh-choice',
      roundId: planRoundId(date, 'plan-new', 'w1'),
      grade: 3,
      intent: 'plan-new',
      phase: 'first',
    });
    const state = makeDerived([
      makeWordState('w1', { answers: [answered] }),
      makeWordState('w2'),
      makeWordState('w3'),
    ]);
    const queue = buildLearningSessionQueue({ words, state, plan, date });
    expect(queue.some((i) => i.wordId === 'w1' && i.phase === 'first')).toBe(false);
    expect(queue.some((i) => i.wordId === 'w1' && i.phase === 'practice')).toBe(true);
    expect(queue.filter((i) => i.mode === 'preview').map((i) => i.wordId)).toEqual([
      'w2',
      'w3',
    ]);
    expect(
      queue.filter((i) => i.intent === 'plan-new' && i.mode === 'question'),
    ).toHaveLength(2);
  });
});

describe('题型选择', () => {
  it('没有主动回忆证据时先考回忆', () => {
    const word = makeWord('w1');
    const ws = makeWordState('w1', { activeRecallCorrectDates: [], spellingCorrectDates: [] });
    expect(chooseReviewQuestionType(word, ws, '2026-12-16', 'seed')).toBe('recall');
  });

  it('主动回忆达标后优先推进独立拼写，拼写日期达标后再混合', () => {
    const word = makeWord('w1');
    const needsSpelling = makeWordState('w1', {
      activeRecallCorrectDates: ['2026-12-10'],
      spellingCorrectDates: [],
    });
    expect(chooseReviewQuestionType(word, needsSpelling, '2026-12-16', 'seed')).toBe('spelling');
    const mixed = makeWordState('w1', {
      activeRecallCorrectDates: ['2026-12-10', '2026-12-11'],
      spellingCorrectDates: ['2026-12-12', '2026-12-13'],
    });
    expect(['spelling', 'recall', 'zh-en-choice']).toContain(
      chooseReviewQuestionType(word, mixed, '2026-12-16', 'seed'),
    );
  });

  it('不可拼写的短语不会被安排拼写题，并按回忆证据推进', () => {
    const phrase = makeWord('p1', { kind: 'phrase', spellable: false });
    const early = makeWordState('p1', { activeRecallCorrectDates: [] });
    expect(chooseReviewQuestionType(phrase, early, '2026-12-16', 'seed')).toBe('recall');
    const later = makeWordState('p1', {
      activeRecallCorrectDates: ['2026-12-10', '2026-12-11'],
    });
    expect(['recall', 'zh-en-choice']).toContain(
      chooseReviewQuestionType(phrase, later, '2026-12-16', 'seed'),
    );
  });

  it('最近错因会调整下次题型', () => {
    const word = makeWord('w1');
    const mixedEvidence = {
      activeRecallCorrectDates: ['2026-12-10', '2026-12-11'],
      spellingCorrectDates: ['2026-12-12', '2026-12-13'],
    };
    const meaning = makeWordState('w1', {
      ...mixedEvidence,
      activeWrong: true,
      recentMistakeType: 'meaning',
    });
    expect(chooseReviewQuestionType(word, meaning, '2026-12-16', 'seed')).toBe('recall');
    const spelling = makeWordState('w1', {
      ...mixedEvidence,
      activeWrong: true,
      recentMistakeType: 'spelling',
    });
    expect(chooseReviewQuestionType(word, spelling, '2026-12-16', 'seed')).toBe('spelling');
  });
});

describe('题目生成', () => {
  it('英译中和中译英选择题都有四个不重复选项，并包含正确答案', () => {
    const words = [
      makeWord('w1', { word: 'alpha', definition: 'n. 苹果' }),
      makeWord('w2', { word: 'bravo', definition: 'n. 香蕉' }),
      makeWord('w3', { word: 'charlie', definition: 'n. 橙子' }),
      makeWord('w4', { word: 'delta', definition: 'n. 葡萄' }),
      makeWord('w5', { word: 'echo', definition: 'n. 西瓜' }),
    ];
    const target = words[0];
    const enZh = buildQuestion(target, item({ questionType: 'en-zh-choice' }), words);
    expect(enZh.type).toBe('en-zh-choice');
    expect(new Set(enZh.choices).size).toBe(4);
    expect(enZh.choices).toContain(target.definition);
    expect(enZh.answer).toBe(target.definition);
    expect(enZh.choices[enZh.answerIndex]).toBe(target.definition);

    const zhEn = buildQuestion(
      target,
      item({ questionType: 'zh-en-choice', roundId: 'round-2' }),
      words,
    );
    expect(zhEn.type).toBe('zh-en-choice');
    expect(new Set(zhEn.choices).size).toBe(4);
    expect(zhEn.choices).toContain(target.word);
    expect(zhEn.answerIndex).toBeGreaterThanOrEqual(0);
    expect(zhEn.choices[zhEn.answerIndex]).toBe(target.word);
  });

  it('回忆、拼写题不包含选项；选择题题干与答案正确', () => {
    const word = makeWord('w1', { word: 'alpha', answer: 'alpha', definition: 'n. 苹果' });
    const recall = buildQuestion(word, item({ questionType: 'recall' }), [word]);
    expect(recall.choices).toEqual([]);
    expect(recall.prompt).toBe('alpha');
    expect(recall.answer).toBe('n. 苹果');
    expect(recall.promptHint).toBeUndefined();
    const spelling = buildQuestion(word, item({ questionType: 'spelling' }), [word]);
    expect(spelling.choices).toEqual([]);
    expect(spelling.prompt).toBe('n. 苹果');
    expect(spelling.answer).toBe('alpha');
  });

  it('日语选择题和回忆题使用假名题面，同音歧义才提供原词提示', () => {
    const words = [
      makeWord('jp1', {
        word: '花',
        answer: '花',
        phonetic: 'はな',
        definition: '【名】花',
      }),
      makeWord('jp2', {
        word: '鼻',
        answer: '鼻',
        phonetic: 'はな',
        definition: '【名】鼻子',
      }),
      makeWord('jp3', {
        word: '食べる',
        answer: '食べる',
        phonetic: 'たべる',
        definition: '【他動2】吃',
      }),
      makeWord('jp4', {
        word: '橋',
        answer: '橋',
        phonetic: 'はし',
        definition: '【名】桥',
      }),
      makeWord('jp5', {
        word: 'はし',
        answer: 'はし',
        phonetic: 'はし',
        definition: '【名】筷子',
        forms: ['箸'],
      }),
      makeWord('jp6', {
        word: '明日',
        answer: '明日',
        phonetic: 'あした；あす',
        definition: '【名】明天',
      }),
    ];

    const choice = buildQuestion(
      words[0],
      item({ questionType: 'en-zh-choice', roundId: 'jp-choice' }),
      words,
      'ja',
    );
    expect(choice.prompt).toBe('はな');
    expect(choice.prompt).not.toContain('花');
    expect(choice.promptHint).toBe('花');
    expect(choice.answer).toBe('【名】花');

    const unambiguous = buildQuestion(
      words[2],
      item({ questionType: 'recall', roundId: 'jp-recall' }),
      words,
      'ja',
    );
    expect(unambiguous.prompt).toBe('たべる');
    expect(unambiguous.promptHint).toBeUndefined();

    const kanaOnlyHint = buildQuestion(
      words[4],
      item({ questionType: 'en-zh-choice', roundId: 'jp-kana-hint' }),
      words,
      'ja',
    );
    expect(kanaOnlyHint.prompt).toBe('はし');
    expect(kanaOnlyHint.promptHint).toBe('箸');

    const multiReading = buildQuestion(
      words[5],
      item({ questionType: 'en-zh-choice', roundId: 'jp-multi' }),
      words,
      'ja',
    );
    expect(multiReading.prompt).toBe('あした／あす');
    expect(multiReading.promptHint).toBeUndefined();

    const zhEn = buildQuestion(
      words[0],
      item({ questionType: 'zh-en-choice', roundId: 'jp-zh-en' }),
      words,
      'ja',
    );
    expect(zhEn.choices).toHaveLength(4);
    expect(zhEn.choices).toContain('はな');
    expect(zhEn.choices.filter((choiceText) => /[\u4e00-\u9fff]/.test(choiceText))).toHaveLength(0);
    expect(new Set(zhEn.choices).size).toBe(4);
    expect(zhEn.answer).toBe('はな');
    expect(zhEn.choices[zhEn.answerIndex]).toBe('はな');

    const spelling = buildQuestion(
      words[0],
      item({ questionType: 'spelling', roundId: 'jp-spelling' }),
      words,
      'ja',
    );
    expect(spelling.prompt).toBe('【名】花');
    expect(spelling.answer).toBe('花');
  });
});
