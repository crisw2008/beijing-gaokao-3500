import type { BankLanguage } from './banks';
import {
  NEW_WORDS_PER_GROUP,
  PLAN_RETRY_GAP,
  SETTING_LIMITS,
} from './constants';
import { hashPick, hashString, seededShuffle, uuid } from './hash';
import { isEvidenceAnswer } from './mastery';
import { extraNewRoundId, planRoundId, practiceRoundId, previewRoundId } from './rounds';
import { schedulerSnapshot } from './scheduler';
import { localDateKey } from './time';
import type {
  AnswerEvent,
  AppEvent,
  DerivedProfile,
  Grade,
  LearnItem,
  LearnSession,
  LearningSettings,
  PlanGeneratedEvent,
  QuestionSnapshot,
  QuestionType,
  SchedulerSnapshot,
  Word,
  WordState,
} from './types';

// ---------------------------------------------------------------------------
// 每日计划
// ---------------------------------------------------------------------------

export interface PlanPayload {
  date: string;
  targetNew: number;
  newWordIds: string[];
  reviewWordIds: string[];
  reviewRemaining: number;
  config: SchedulerSnapshot;
}

export async function buildPlanPayload(
  words: Word[],
  state: DerivedProfile,
  settings: LearningSettings,
  date = localDateKey(),
): Promise<PlanPayload> {
  const endToday = Date.parse(`${date}T00:00:00+08:00`) + 86_400_000;

  const unlearned = words
    .filter((w) => !state.wordStates.get(w.id)?.introduced)
    .sort((a, b) => a.order - b.order);
  const targetNew = Math.min(
    Math.max(SETTING_LIMITS.dailyNewTarget.min, settings.dailyNewTarget),
    unlearned.length,
  );
  const newWordIds = unlearned.slice(0, targetNew).map((w) => w.id);

  const due = [...state.wordStates.values()]
    .filter((ws) => ws.introduced && ws.dueAt && Date.parse(ws.dueAt) <= endToday)
    .sort((a, b) => {
      const ra = a.retrievability ?? 1;
      const rb = b.retrievability ?? 1;
      if (Math.abs(ra - rb) > 1e-6) return ra - rb;
      return Date.parse(a.dueAt || '0') - Date.parse(b.dueAt || '0');
    });
  const reviewWordIds = due.slice(0, Math.max(0, settings.reviewLimit)).map((ws) => ws.wordId);
  return {
    date,
    targetNew,
    newWordIds,
    reviewWordIds,
    reviewRemaining: Math.max(0, due.length - reviewWordIds.length),
    config: await schedulerSnapshot(settings.desiredRetention),
  };
}

/** 学习队列中的随机顺序：结果可复现，并尽量避免与传入顺序完全相同。 */
function shuffledStudyOrder<T>(
  items: readonly T[],
  seed: string,
  keyOf: (item: T) => string,
): T[] {
  if (items.length <= 1) return items.slice();
  const original = items.map(keyOf).join('\u0001');
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const candidate = seededShuffle(items, `${seed}|${attempt}`);
    if (candidate.map(keyOf).join('\u0001') !== original) return candidate;
  }
  return [...items.slice(1), items[0]];
}

// ---------------------------------------------------------------------------
// 题型选择
// ---------------------------------------------------------------------------

function reviewSeed(word: Word, ws: WordState, date: string): string {
  return `${date}|${word.id}|${ws.effectiveReviews.length}|${ws.level}`;
}

export function chooseReviewQuestionType(
  word: Word,
  ws: WordState,
  date: string,
  seedOverride?: string,
): QuestionType {
  const seed = seedOverride ?? reviewSeed(word, ws, date);

  if (ws.activeWrong) {
    if (ws.recentMistakeType === 'spelling' && word.spellable) return 'spelling';
    if (ws.recentMistakeType === 'meaning') return 'recall';
  }

  if (!word.spellable) {
    if (ws.activeRecallCorrectDates.length < 2) return 'recall';
    return hashPick<QuestionType>(['recall', 'zh-en-choice'], `${seed}|unspellable`);
  }

  // L2 需要主动回忆；L3 需要两个不同日期的独立拼写；L4 需要两次主动回忆日期。
  if (ws.activeRecallCorrectDates.length === 0) return 'recall';
  if (ws.spellingCorrectDates.length < 2) return 'spelling';
  if (ws.activeRecallCorrectDates.length < 2) return 'recall';
  return hashPick<QuestionType>(
    ['spelling', 'recall', 'zh-en-choice', 'spelling', 'recall'],
    `${seed}|mixed`,
  );
}

export function chooseRetryType(word: Word, original: QuestionType): QuestionType {
  if (original === 'en-zh-choice') return 'recall';
  if (original === 'recall') return 'en-zh-choice';
  if (original === 'zh-en-choice') return word.spellable ? 'spelling' : 'recall';
  if (original === 'spelling') return 'zh-en-choice';
  return 'recall';
}

// ---------------------------------------------------------------------------
// 会话队列
// ---------------------------------------------------------------------------

export interface SessionBuildInput {
  words: Word[];
  state: DerivedProfile;
  plan: PlanGeneratedEvent;
  date: string;
}

export function buildLearningSessionQueue(input: SessionBuildInput): LearnItem[] {
  const { words, state, plan, date } = input;
  const wordById = new Map(words.map((w) => [w.id, w]));
  const queue: LearnItem[] = [];

  const doneEffective = new Set<string>();
  const doneAnyRound = new Set<string>();
  for (const ws of state.wordStates.values()) {
    for (const e of ws.answers) {
      if (e.effective) doneEffective.add(e.roundId);
      if (e.phase !== 'retry') doneAnyRound.add(e.roundId);
    }
  }

  const makeReviewItem = (word: Word): LearnItem => {
    const ws = state.wordStates.get(word.id);
    return {
      id: uuid(),
      wordId: word.id,
      intent: 'plan-review',
      phase: 'first',
      roundId: planRoundId(date, 'plan-review', word.id),
      questionType: ws ? chooseReviewQuestionType(word, ws, date) : 'recall',
      mode: 'question',
      originalType: undefined,
    };
  };

  for (const id of plan.reviewWordIds) {
    const word = wordById.get(id);
    if (!word) continue;
    if (doneEffective.has(planRoundId(date, 'plan-review', id))) continue;
    queue.push(makeReviewItem(word));
  }

  const groups: string[][] = [];
  for (let i = 0; i < plan.newWordIds.length; i += NEW_WORDS_PER_GROUP) {
    groups.push(plan.newWordIds.slice(i, i + NEW_WORDS_PER_GROUP));
  }

  // 先把今天所有尚未正式学习的新词逐个预览一遍，再进入逐题学习。
  // 预览不是作答，不产生 answer 事件，也不推进 FSRS/掌握度。
  groups.forEach((group, index) => {
    const groupNo = index + 1;
    for (const id of group) {
      const word = wordById.get(id);
      if (!word) continue;
      if (doneEffective.has(planRoundId(date, 'plan-new', id))) continue;
      queue.push({
        id: uuid(),
        wordId: id,
        intent: 'plan-new',
        phase: 'first',
        roundId: previewRoundId(date, id),
        questionType: 'en-zh-choice',
        mode: 'preview',
        group: groupNo,
      });
    }
  });

  const groupOrderBase = `${date}|${plan.newWordIds.join(',')}`;
  const studyGroups = groups.map((ids, index) => ({
    ids,
    originalGroupNo: index + 1,
  }));
  // 组顺序和组内顺序都独立洗牌，避免检测/巩固沿用预览顺序。
  const orderedGroups = shuffledStudyOrder(
    studyGroups,
    `question-group-order|${groupOrderBase}`,
    (group) => group.ids.join('\u0001'),
  );
  orderedGroups.forEach((group, displayIndex) => {
    const displayGroupNo = displayIndex + 1;
    const formalOrder = shuffledStudyOrder(
      group.ids,
      `new-question-order|${groupOrderBase}|${group.originalGroupNo}`,
      (id) => id,
    );
    for (const id of formalOrder) {
      const word = wordById.get(id);
      if (!word) continue;
      const roundId = planRoundId(date, 'plan-new', id);
      if (doneEffective.has(roundId)) continue;
      queue.push({
        id: uuid(),
        wordId: id,
        intent: 'plan-new',
        phase: 'first',
        roundId,
        questionType: 'en-zh-choice',
        mode: 'question',
        group: displayGroupNo,
      });
    }
    const practiceOrder = shuffledStudyOrder(
      group.ids,
      `new-practice-order|${groupOrderBase}|${group.originalGroupNo}`,
      (id) => id,
    );
    for (const id of practiceOrder) {
      const word = wordById.get(id);
      if (!word) continue;
      // 组内巩固的 roundId 仍使用原始分组号，避免同一计划跨设备/恢复时重复计轮。
      const roundId = practiceRoundId(date, id, group.originalGroupNo);
      if (doneAnyRound.has(roundId)) continue;
      queue.push({
        id: uuid(),
        wordId: id,
        intent: 'practice',
        phase: 'practice',
        roundId,
        questionType: 'recall',
        mode: 'question',
        group: displayGroupNo,
      });
    }
  });

  return queue;
}

export interface ExtraNewQueueInput {
  words: Word[];
  state: DerivedProfile;
  date: string;
  /** 每次点击“继续学习”增加的新词数，最多一组。 */
  size?: number;
}

/**
 * 完成当日计划后继续学习的一组新词。
 * 继续复用当天的新词学习流程：先整体预览，再正式检测，最后做组内巩固。
 * 这些词使用 extra-new 意图，不改变当日计划目标的进度，但会进入正式调度。
 */
export function buildExtraNewQueue(input: ExtraNewQueueInput): LearnItem[] {
  const { words, state, date } = input;
  const size = Math.min(
    NEW_WORDS_PER_GROUP,
    Math.max(1, Math.floor(input.size ?? NEW_WORDS_PER_GROUP)),
  );
  const selected = words
    .filter((word) => !state.wordStates.get(word.id)?.introduced)
    .sort((a, b) => a.order - b.order)
    .slice(0, size);
  if (selected.length === 0) return [];

  const queue: LearnItem[] = [];
  const group = 1;
  const studySeed = `${date}|${selected.map((word) => word.id).join(',')}`;

  // 与正式新词一致：先把这一组全部预览完，再进入检测。
  for (const word of selected) {
    queue.push({
      id: uuid(),
      wordId: word.id,
      intent: 'extra-new',
      phase: 'first',
      roundId: previewRoundId(date, word.id),
      questionType: 'en-zh-choice',
      mode: 'preview',
      group,
    });
  }

  const formalOrder = shuffledStudyOrder(
    selected,
    `extra-question-order|${studySeed}`,
    (word) => word.id,
  );
  for (const word of formalOrder) {
    queue.push({
      id: uuid(),
      wordId: word.id,
      intent: 'extra-new',
      phase: 'first',
      roundId: extraNewRoundId(date, word.id),
      questionType: 'en-zh-choice',
      mode: 'question',
      group,
    });
  }

  const practiceOrder = shuffledStudyOrder(
    selected,
    `extra-practice-order|${studySeed}`,
    (word) => word.id,
  );
  for (const word of practiceOrder) {
    queue.push({
      id: uuid(),
      wordId: word.id,
      intent: 'extra-new',
      phase: 'practice',
      roundId: practiceRoundId(date, word.id, group, 'extra'),
      questionType: 'recall',
      mode: 'question',
      group,
    });
  }

  return queue;
}

export function makeRetryItem(
  original: LearnItem,
  word: Word,
  originalType: QuestionType,
): LearnItem {
  return {
    id: uuid(),
    wordId: original.wordId,
    intent: original.intent,
    phase: 'retry',
    roundId: original.roundId,
    questionType: chooseRetryType(word, originalType),
    mode: 'question',
    group: original.group,
    originalType,
  };
}

export function retryInsertIndex(queueLength: number): number {
  return Math.min(PLAN_RETRY_GAP, Math.max(0, queueLength));
}

/**
 * 重测插入位置。除常规“隔三题”外，插在完整的新词预览块之后，
 * 避免刚答错一道复习题的重测打断新词逐个预览的顺序。
 */
export function retryInsertIndexForQueue(queue: readonly LearnItem[]): number {
  const base = retryInsertIndex(queue.length);
  let lastPreviewIndex = -1;
  for (let i = 0; i < queue.length; i += 1) {
    if (queue[i].mode === 'preview') lastPreviewIndex = i;
  }
  return Math.max(base, lastPreviewIndex + 1);
}

// ---------------------------------------------------------------------------
// 题目生成
// ---------------------------------------------------------------------------

const STOP_CHARS = new Set(['的', '地', '得', '了', '和', '与', '及', '或', '等']);

function cjkSet(text: string): Set<string> {
  const set = new Set<string>();
  for (const ch of text) {
    if (/[\u4e00-\u9fff]/.test(ch) && !STOP_CHARS.has(ch)) set.add(ch);
  }
  return set;
}

function stripPosAndParens(text: string): string {
  let t = text;
  t = t.replace(/\([^)]*\)/g, ' ');
  t = t.replace(/（[^）]*）/g, ' ');
  t = t.replace(
    /(?:modal\s*v|interj|prep|conj|pron|adj|adv|aux|num|art|int|vt|vi|n|v|a|ad|abbr)\./gi,
    ' ',
  );
  t = t.replace(/[A-Za-z0-9]/g, ' ');
  return t;
}

function definitionsTooSimilar(a: string, b: string): boolean {
  const ca = cjkSet(stripPosAndParens(a));
  const cb = cjkSet(stripPosAndParens(b));
  if (ca.size === 0 || cb.size === 0) return false;
  let inter = 0;
  for (const ch of ca) if (cb.has(ch)) inter += 1;
  if (inter === 0) return false;
  const targetCoverage = inter / ca.size;
  const jaccard = inter / (ca.size + cb.size - inter);
  return targetCoverage >= 0.85 || jaccard >= 0.65;
}

function compact(text: string): string {
  return text.toLowerCase().replace(/[\s\-_.,;:!?'"()（）／；・]/g, '');
}

function normalizedReadings(word: Word): string[] {
  return (word.phonetic || '')
    .split(/[;；]/)
    .map((part) => part.normalize('NFKC').trim())
    .filter(Boolean);
}

/** 日语题面使用假名（包括一个词条记录的多个读音），英文仍使用单词原形。 */
function questionWordForm(word: Word, language: BankLanguage): string {
  if (language !== 'ja') return word.word;
  const parts = normalizedReadings(word);
  return parts.length ? parts.join('／') : word.word;
}

function hasKanji(text: string): boolean {
  return /[\u4e00-\u9fff]/.test(text);
}

/** 同一假名读音如果也属于另一词条，假名题面就需要额外的词形提示来消歧。 */
function hasJapaneseReadingConflict(target: Word, allWords: Word[]): boolean {
  const readings = new Set(normalizedReadings(target));
  if (readings.size === 0) return false;
  return allWords.some(
    (word) =>
      word.id !== target.id && normalizedReadings(word).some((reading) => readings.has(reading)),
  );
}

/** 同音词提示优先显示原词，其次显示词条记录的其他汉字写法（例如 はし → 箸）。 */
function japaneseWordHint(target: Word): string | undefined {
  if (hasKanji(target.word)) return target.word;
  for (const form of [...(target.forms ?? []), ...target.aliases]) {
    if (hasKanji(form)) return form;
  }
  return undefined;
}

function pickChoiceDistractors(
  target: Word,
  allWords: Word[],
  mode: 'definition' | 'word',
  seed: string,
  language: BankLanguage,
): string[] {
  const chosen: string[] = [];
  const targetOption = questionWordForm(target, language);
  const targetKey = compact(targetOption);
  const shuffled = seededShuffle(allWords, seed);

  const tryAdd = (word: Word, strict: boolean): boolean => {
    if (word.id === target.id) return false;
    if (mode === 'definition') {
      if (!word.definition.trim()) return false;
      const c = compact(word.definition);
      if (chosen.some((x) => compact(x) === c)) return false;
      if (strict && definitionsTooSimilar(target.definition, word.definition)) return false;
      chosen.push(word.definition);
      return true;
    }
    const option = questionWordForm(word, language);
    if (!option.trim()) return false;
    if (compact(option) === targetKey) return false;
    if (chosen.some((x) => compact(x) === compact(option))) return false;
    if (strict && definitionsTooSimilar(target.definition, word.definition)) return false;
    chosen.push(option);
    return true;
  };

  for (const strict of [true, false]) {
    for (const word of shuffled) {
      if (chosen.length >= 3) break;
      tryAdd(word, strict);
    }
    if (chosen.length >= 3) break;
  }
  // 极端兜底：即使有同义风险，也补足三个不同词
  if (chosen.length < 3) {
    for (const word of shuffled) {
      if (chosen.length >= 3) break;
      const text = mode === 'definition' ? word.definition : questionWordForm(word, language);
      if (!text || word.id === target.id) continue;
      if (chosen.includes(text)) continue;
      chosen.push(text);
    }
  }
  return chosen.slice(0, 3);
}

export function buildQuestion(
  target: Word,
  item: LearnItem,
  allWords: Word[],
  language: BankLanguage = 'en',
): QuestionSnapshot {
  const seed = `${item.roundId}|${item.questionType}|${item.phase}`;
  const japanese = language === 'ja';
  const promptWord = questionWordForm(target, language);
  const promptHint =
    japanese && hasJapaneseReadingConflict(target, allWords)
      ? japaneseWordHint(target)
      : undefined;

  if (item.questionType === 'en-zh-choice') {
    const distractors = pickChoiceDistractors(target, allWords, 'definition', seed, language);
    const options = seededShuffle([target.definition, ...distractors], `${seed}|shuffle`);
    return {
      type: item.questionType,
      prompt: promptWord,
      choices: options,
      answer: target.definition,
      answerIndex: options.indexOf(target.definition),
      ...(promptHint ? { promptHint } : {}),
    };
  }

  if (item.questionType === 'zh-en-choice') {
    const distractors = pickChoiceDistractors(target, allWords, 'word', seed, language);
    const options = seededShuffle([promptWord, ...distractors], `${seed}|shuffle`);
    return {
      type: item.questionType,
      prompt: target.definition,
      choices: options,
      answer: promptWord,
      answerIndex: options.indexOf(promptWord),
    };
  }

  if (item.questionType === 'recall') {
    return {
      type: 'recall',
      prompt: promptWord,
      choices: [],
      answer: target.definition,
      answerIndex: -1,
      ...(promptHint ? { promptHint } : {}),
    };
  }

  if (item.questionType === 'spelling') {
    return {
      type: 'spelling',
      prompt: target.definition,
      choices: [],
      answer: target.answer,
      answerIndex: -1,
    };
  }

  if (item.questionType === 'cloze') {
    return {
      type: 'cloze',
      prompt: target.definition,
      choices: [],
      answer: target.answer,
      answerIndex: -1,
    };
  }

  // confusable 暂未启用时回退到回忆题
  return {
    type: 'recall',
    prompt: promptWord,
    choices: [],
    answer: target.definition,
    answerIndex: -1,
    ...(promptHint ? { promptHint } : {}),
  };
}

// ---------------------------------------------------------------------------
// 作答判定
// ---------------------------------------------------------------------------

export interface Evaluation {
  correct: boolean;
  grade: Grade | null;
  independent: boolean;
  selfAssessed: boolean;
  hintUsed: boolean;
}

function normalizeSpellingInput(value: string): string {
  return (value || '').normalize('NFKC').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
}

function compactSpelling(value: string, preserveCase = false): string {
  const normalized = normalizeSpellingInput(value);
  return (preserveCase ? normalized : normalized.toLowerCase()).replace(
    /[\s\-_.,;:!?'"()（）]/g,
    '',
  );
}

export function acceptedSpellings(word: Word): string[] {
  return [word.answer, ...word.aliases].map((x) => x.trim()).filter(Boolean);
}

export function isSpellingAccepted(word: Word, input: string): boolean {
  const user = normalizeSpellingInput(input);
  if (!user) return false;
  const candidates = acceptedSpellings(word);
  for (const candidate of candidates) {
    const expected = normalizeSpellingInput(candidate);
    if (word.caseSensitive) {
      // 专有名词/缩写：标点和空格可以有容错，但大小写必须一致。
      if (user === expected) return true;
      if (compactSpelling(user, true) === compactSpelling(expected, true)) return true;
    } else {
      if (user.toLowerCase() === expected.toLowerCase()) return true;
      if (compactSpelling(user) === compactSpelling(expected)) return true;
    }
  }
  return false;
}

export function evaluateObjective(
  question: QuestionSnapshot,
  response: string,
  hintUsed = false,
): Evaluation {
  const correct = response === question.answer;
  const grade: Grade = correct ? (hintUsed ? 2 : 3) : 1;
  return {
    correct,
    grade,
    independent: correct && !hintUsed,
    selfAssessed: false,
    hintUsed,
  };
}

export function evaluateRecall(rating: Grade, hintUsed = false): Evaluation {
  return {
    correct: rating >= 2,
    grade: hintUsed ? (Math.min(rating, 2) as Grade) : rating,
    independent: !hintUsed && rating >= 3,
    selfAssessed: true,
    hintUsed,
  };
}

export function evaluateSpelling(word: Word, response: string, hintUsed: boolean): Evaluation {
  const correct = isSpellingAccepted(word, response);
  const grade: Grade = correct ? (hintUsed ? 2 : 3) : 1;
  return {
    correct,
    grade,
    independent: correct && !hintUsed,
    selfAssessed: false,
    hintUsed,
  };
}

export function evaluateResponse(
  word: Word,
  question: QuestionSnapshot,
  response: string,
  options: { hintUsed?: boolean; recallRating?: Grade } = {},
): Evaluation {
  if (question.type === 'recall') {
    if (!options.recallRating) throw new Error('recall 需要自评分数');
    return evaluateRecall(options.recallRating, Boolean(options.hintUsed));
  }
  if (question.type === 'spelling') {
    return evaluateSpelling(word, response, Boolean(options.hintUsed));
  }
  return evaluateObjective(question, response, Boolean(options.hintUsed));
}

export function isRetryWorthy(evaluation: Evaluation, phase: string, grade: Grade | null): boolean {
  if (phase === 'retry') return false;
  if (!evaluation.correct) return true;
  if (evaluation.hintUsed) return true;
  if (grade === 1 || grade === 2) return true;
  return false;
}

// ---------------------------------------------------------------------------
// 学习会话
// ---------------------------------------------------------------------------

export function sessionIsActive(session: LearnSession | null | undefined, date: string): boolean {
  return Boolean(session && session.date === date && session.queue.length > 0);
}

// 把新词初识题和复习题保持在同一个明确的状态集合里，避免 UI 误用
export function isFormalItem(item: LearnItem): boolean {
  return item.phase === 'first';
}

export function itemWordId(item: LearnItem): string {
  return item.wordId;
}

// ---------------------------------------------------------------------------
// 拼写反馈（V1：给出可信的正确拼写与粗略错误分类）
// ---------------------------------------------------------------------------

function isSubsequence(short: string, long: string): boolean {
  let i = 0;
  for (const ch of long) {
    if (i < short.length && ch === short[i]) i += 1;
  }
  return i === short.length;
}

export function spellingIssues(correct: string, user: string, language: 'en' | 'ja' = 'en'): string[] {
  const c = compactSpelling(correct);
  const u = compactSpelling(user);
  if (!u || u === c) return [];
  if (u === c) return [];
  const unit = language === 'ja' ? '字符' : '字母';
  const issues: string[] = [];
  if (u.length < c.length && isSubsequence(u, c)) issues.push(`遗漏${unit}`);
  if (u.length > c.length && isSubsequence(c, u)) issues.push(`多写${unit}`);
  if (u.length === c.length) {
    let mismatches = 0;
    for (let i = 0; i < c.length; i += 1) if (c[i] !== u[i]) mismatches += 1;
    if (mismatches === 2) issues.push(`${unit}顺序或替换有误`);
    else if (mismatches > 0) issues.push(`${unit}替换有误`);
  }
  if (issues.length === 0) issues.push(language === 'ja' ? '书写与目标词不一致' : '拼写与目标词不一致');
  return issues;
}

export function questionSeedForDisplay(item: LearnItem): string {
  return `${item.roundId}|${item.questionType}|${item.phase}`;
}

export function definitionCjkKey(def: string): string {
  return [...cjkSet(stripPosAndParens(def))].sort().join('');
}

export function wordHashForType(wordId: string, seed: string): number {
  return hashString(`${wordId}|${seed}`);
}

export function unusedEventGuard(event: AppEvent): boolean {
  return event.type === 'answer.recorded' && isEvidenceAnswer(event as AnswerEvent);
}
