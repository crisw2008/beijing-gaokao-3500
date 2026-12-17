import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { BankLanguage } from '../lib/banks';
import { GRADE_LABEL, LEVEL_LABEL, NEW_WORDS_PER_GROUP } from '../lib/constants';
import type { ProfileStore, SubmitAnswerResult } from '../lib/profileStore';
import { buildQuestion, spellingIssues } from '../lib/study';
import { formatDuration } from '../lib/time';
import type {
  Grade,
  LearnItem,
  QuestionSnapshot,
  Word,
} from '../lib/types';
import { Definition, Icon, Phonetic, ProgressBar, Spinner, SyncChip } from '../ui/shared';

type Stage = 'preview' | 'card' | 'question' | 'feedback' | 'summary';

export interface LearnPageProps {
  store: ProfileStore;
  snapshot: ReturnType<ProfileStore['getSnapshot']>;
  words: Word[];
  language: BankLanguage;
  onExit: () => void;
}

function accuracy(correct: number, attempts: number): string {
  if (attempts <= 0) return '—';
  return `${Math.round((correct / attempts) * 100)}%`;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function stageForItem(item: LearnItem | null): Stage {
  if (!item) return 'summary';
  if (item.mode === 'preview') return 'preview';
  if (item.mode === 'learn') return 'card';
  return 'question';
}

function questionContext(item: LearnItem): string {
  if (item.mode === 'preview') return item.intent === 'extra-new' ? '加练预览' : '新词预览';
  if (item.phase === 'retry') return '错词重测';
  if (item.intent === 'plan-review') return '到期复习';
  if (item.intent === 'plan-new') return `新词 · 第 ${item.group ?? 1} 组`;
  if (item.intent === 'practice') return `组内巩固 · 第 ${item.group ?? 1} 组`;
  if (item.intent === 'extra-new') {
    return item.phase === 'practice' ? '加练巩固' : '加练新词';
  }
  if (item.intent === 'test') return '测试';
  return '练习';
}

function firstLetterHint(word: Word, language: BankLanguage): string {
  const answer = word.answer || word.word;
  const first = answer.trim()[0] || '';
  const label = language === 'ja' ? '首字' : '首字母';
  return `${label}「${first}」 · ${answer.length} 个字符`;
}

function feedbackTone(result: SubmitAnswerResult): 'ok' | 'warn' | 'bad' {
  if (!result.correct) return 'bad';
  if (result.hintUsed || result.grade === 2) return 'warn';
  return 'ok';
}

function feedbackTitle(result: SubmitAnswerResult): string {
  if (!result.correct) return result.selfAssessed ? '这次没想起来' : '这次没答对';
  if (result.hintUsed) return '答对了，使用了提示';
  if (result.grade === 2) return result.selfAssessed ? '想起来了一点，还不够熟' : '答对了，但有些吃力';
  if (result.grade === 4) return '很熟，答得轻松';
  return '回答正确';
}

export function LearnPage({ store, snapshot, words, language, onExit }: LearnPageProps): React.ReactElement {
  const initialItem = store.getCurrentItem();
  const initialWord = initialItem ? snapshot.wordById.get(initialItem.wordId) : undefined;
  const initialQuestion =
    initialItem && initialItem.mode === 'question' && initialWord
      ? buildQuestion(initialWord, initialItem, words, language)
      : null;

  const isJapanese = language === 'ja';
  const spellingLabel = isJapanese ? '独立书写' : '独立拼写';
  const spellingAction = isJapanese ? '书写' : '拼写';

  const [item, setItem] = useState<LearnItem | null>(initialItem);
  const [stage, setStage] = useState<Stage>(() => stageForItem(initialItem));
  const [question, setQuestion] = useState<QuestionSnapshot | null>(initialQuestion);
  const [selectedChoice, setSelectedChoice] = useState<number | null>(null);
  const [textAnswer, setTextAnswer] = useState('');
  const [hintUsed, setHintUsed] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<SubmitAnswerResult | null>(null);
  const [submittedResponse, setSubmittedResponse] = useState('');
  const [hasNext, setHasNext] = useState(false);
  const [continuingExtra, setContinuingExtra] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const startedAtRef = useRef(performance.now());
  const inputRef = useRef<HTMLInputElement>(null);
  const continueRef = useRef<HTMLButtonElement>(null);

  const word = item ? snapshot.wordById.get(item.wordId) : undefined;
  const derived = snapshot.derived;
  const progress = derived?.todayProgress;
  const summary = derived ? derived.days.get(derived.today) : undefined;

  const activePreviewDone = snapshot.session?.previewDone ?? 0;
  const remainingPreviews =
    snapshot.session?.queue.filter((entry) => entry.mode === 'preview').length ?? 0;
  const previewTotal =
    snapshot.session?.previewTotal ?? activePreviewDone + remainingPreviews;
  const previewIndex =
    previewTotal > 0 ? Math.min(previewTotal, activePreviewDone + 1) : 0;
  const previewPercent = previewTotal > 0 ? (activePreviewDone / previewTotal) * 100 : 0;
  const isLastPreview =
    stage === 'preview' &&
    (remainingPreviews <= 1 ||
      (previewTotal > 0 && activePreviewDone + 1 >= previewTotal));

  const resetQuestionState = useCallback(() => {
    setSelectedChoice(null);
    setTextAnswer('');
    setHintUsed(false);
    setShowHint(false);
    setSubmittedResponse('');
    setFeedback(null);
    setActionError(null);
    setHasNext(false);
  }, []);

  const startQuestion = useCallback(
    (nextItem: LearnItem): boolean => {
      const nextWord = snapshot.wordById.get(nextItem.wordId);
      if (!nextWord) {
        setQuestion(null);
        setActionError('找不到这道题对应的词条，请返回首页后重试。');
        return false;
      }
      setQuestion(buildQuestion(nextWord, nextItem, words, language));
      resetQuestionState();
      setStage('question');
      setItem(nextItem);
      return true;
    },
    [language, resetQuestionState, snapshot.wordById, words],
  );

  useEffect(() => {
    if (stage === 'question') startedAtRef.current = performance.now();
  }, [stage, item?.id]);

  const handleCardContinue = useCallback(() => {
    if (!item) return;
    startQuestion(item);
  }, [item, startQuestion]);

  const enterItem = useCallback(
    (nextItem: LearnItem): boolean => {
      if (nextItem.mode === 'question') {
        return startQuestion(nextItem);
      }
      const nextWord = snapshot.wordById.get(nextItem.wordId);
      if (!nextWord) {
        setQuestion(null);
        setActionError('找不到卡片对应的词条，请返回首页后重试。');
        return false;
      }
      resetQuestionState();
      setQuestion(null);
      setItem(nextItem);
      setStage(nextItem.mode === 'preview' ? 'preview' : 'card');
      return true;
    },
    [resetQuestionState, snapshot.wordById, startQuestion],
  );

  const handlePreviewContinue = useCallback(async () => {
    if (!item || item.mode !== 'preview' || submitting) return;
    setSubmitting(true);
    setActionError(null);
    try {
      await store.completePreview(item);
      const next = store.getCurrentItem();
      if (!next) {
        setItem(null);
        setQuestion(null);
        setFeedback(null);
        setHasNext(false);
        setSubmittedResponse('');
        setStage('summary');
      } else {
        enterItem(next);
      }
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '记录预览进度时出错，请稍后重试。');
    } finally {
      setSubmitting(false);
    }
  }, [enterItem, item, store, submitting]);

  const openFeedback = useCallback((result: SubmitAnswerResult) => {
    setFeedback(result);
    setHasNext(Boolean(store.getCurrentItem()));
    setStage('feedback');
  }, [store]);

  const handleNext = useCallback(() => {
    const next = store.getCurrentItem();
    if (!next) {
      setItem(null);
      setQuestion(null);
      setFeedback(null);
      setHasNext(false);
      setStage('summary');
      return;
    }
    enterItem(next);
  }, [enterItem, store]);

  const handleContinueExtra = useCallback(async () => {
    if (continuingExtra) return;
    setContinuingExtra(true);
    setActionError(null);
    try {
      const result = await store.startExtraNewSession();
      const next = store.getCurrentItem();
      if (result.session && next) {
        enterItem(next);
      } else if (result.planComplete) {
        setActionError('这本词库的新词已经全部学完了。');
      } else {
        setActionError('请先完成今天的计划，再继续学习新词。');
      }
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '无法继续学习，请稍后重试。');
    } finally {
      setContinuingExtra(false);
    }
  }, [continuingExtra, enterItem, store]);

  const submitCurrent = useCallback(
    async (
      response: string,
      opts: { recallRating?: Grade; recallResponse?: string; responseForDisplay?: string } = {},
    ) => {
      if (!item || !question || submitting) return;
      setSubmitting(true);
      setActionError(null);
      try {
        const result = await store.submitAnswer(item, question, response, {
          hintUsed,
          recallRating: opts.recallRating,
          recallResponse: opts.recallResponse,
          durationMs: performance.now() - startedAtRef.current,
        });
        setSubmittedResponse(opts.responseForDisplay ?? response);
        openFeedback(result);
      } catch (error) {
        setActionError(error instanceof Error ? error.message : '记录作答时出错，请稍后重试。');
      } finally {
        setSubmitting(false);
      }
    },
    [hintUsed, item, openFeedback, question, store, submitting],
  );

  const handleRecall = useCallback(
    (rating: Grade) => {
      if (submitting) return;
      void submitCurrent('', {
        recallRating: rating,
        recallResponse: GRADE_LABEL[rating],
        responseForDisplay: GRADE_LABEL[rating],
      });
    },
    [submitCurrent, submitting],
  );

  const handleChoiceSubmit = useCallback(() => {
    if (!question || selectedChoice === null || submitting) return;
    const response = question.choices[selectedChoice];
    void submitCurrent(response, { responseForDisplay: response });
  }, [question, selectedChoice, submitCurrent, submitting]);

  const handleSpellingSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!question || submitting) return;
    const value = textAnswer.trim();
    if (!value) return;
    void submitCurrent(value, { responseForDisplay: value });
  };

  // 键盘操作：选项 1-4；Enter 提交/继续；自评题 1-4 直接评分。
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target;
      const editable = isEditableTarget(target);
      const tag = target instanceof HTMLElement ? target.tagName : '';
      if (editable) return;

      if (stage === 'preview' && event.key === 'Enter' && tag !== 'BUTTON' && tag !== 'A') {
        event.preventDefault();
        if (!submitting) void handlePreviewContinue();
        return;
      }

      if (stage === 'card' && event.key === 'Enter' && tag !== 'BUTTON' && tag !== 'A') {
        event.preventDefault();
        handleCardContinue();
        return;
      }

      if (stage === 'question' && question) {
        if (/^[1-4]$/.test(event.key)) {
          const n = Number(event.key);
          if (question.type === 'recall') {
            event.preventDefault();
            handleRecall(n as Grade);
          } else if (question.choices.length >= n) {
            event.preventDefault();
            setSelectedChoice(n - 1);
          }
          return;
        }
        if (event.key === 'Enter') {
          if (tag === 'BUTTON' || tag === 'A') return;
          if (question.choices.length > 0 && selectedChoice !== null) {
            event.preventDefault();
            handleChoiceSubmit();
          }
        }
        return;
      }

      if (stage === 'feedback' && event.key === 'Enter' && tag !== 'BUTTON' && tag !== 'A') {
        event.preventDefault();
        if (!submitting) handleNext();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleCardContinue,
    handleChoiceSubmit,
    handleNext,
    handlePreviewContinue,
    handleRecall,
    question,
    selectedChoice,
    stage,
    submitting,
  ]);

  useEffect(() => {
    if (stage === 'feedback') {
      continueRef.current?.focus();
    }
  }, [stage, feedback]);

  useEffect(() => {
    if (stage === 'question' && question?.type === 'spelling') {
      inputRef.current?.focus();
    }
  }, [stage, question?.type, item?.id]);

  // 切屏统计：学习界面尚未进入小结时监听页面进入后台。
  // 浏览器只在切到其他标签/应用或锁屏时把页面标为 hidden；返回首页、
  // 点击浏览器地址栏等仍保持页面可见的操作不会被记录。
  useEffect(() => {
    if (stage === 'summary') return;
    const onVisibilityChange = () => {
      if (document.visibilityState !== 'hidden') return;
      void store.recordFocusLoss().catch((error) => {
        console.warn('记录切屏失败', error);
      });
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [stage, store]);

  // 软键盘：用视口高度变化撑出底部留白，避免提交按钮被遮挡。
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => {
      const inset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      document.documentElement.style.setProperty('--vv-inset', `${Math.round(inset)}px`);
    };
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    update();
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
      document.documentElement.style.removeProperty('--vv-inset');
    };
  }, []);

  const focusSpellingInput = () => {
    window.setTimeout(() => {
      inputRef.current?.scrollIntoView({
        block: 'center',
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      });
    }, 160);
  };

  const totalPlan = progress ? progress.newTotal + progress.reviewTotal : 0;
  const donePlan = progress ? progress.newDone + progress.reviewDone : 0;
  const planPercent = totalPlan > 0 ? (donePlan / totalPlan) * 100 : 100;
  const previewTitle = item?.intent === 'extra-new' ? '加练预览' : '新词预览';
  const previewContext =
    stage === 'preview'
      ? previewTotal > 0
        ? `${previewTitle} · 第 ${previewIndex} / ${previewTotal} 个`
        : previewTitle
      : null;
  const context =
    stage === 'summary'
      ? '学习小结'
      : previewContext ??
        (item ? questionContext(item) : '学习');
  const extraAvailable = derived ? Math.max(0, derived.totalWords - derived.totalLearned) : 0;
  const nextExtraCount = Math.min(NEW_WORDS_PER_GROUP, extraAvailable);
  const headerProgressValue = stage === 'preview' ? previewPercent : planPercent;
  const headerProgressLabel =
    stage === 'preview' ? `${previewTitle}进度` : '今日计划进度';

  if (stage === 'summary') {
    const progressComplete = Boolean(progress?.isComplete);
    const firstAccuracy = summary
      ? accuracy(summary.firstObjectiveCorrect, summary.firstObjectiveAttempts)
      : '—';
    const spellingAccuracy = summary
      ? accuracy(summary.spellingCorrect, summary.spellingAttempts)
      : '—';
    return (
      <div className="learn-screen">
        <header className="learn-top">
          <div className="learn-top-inner">
            <div className="learn-top-row">
              <button type="button" className="icon-btn" onClick={onExit} aria-label="返回首页">
                <Icon name="arrow-left" />
              </button>
              <div className="learn-top-title">
                <span className="learn-top-kicker">词轴</span>
                <span className="learn-top-label">学习小结</span>
              </div>
              <SyncChip sync={snapshot.sync} compact />
            </div>
          </div>
        </header>
        <main className="learn-main summary-main">
          <section className="summary-hero">
            <span className="summary-mark" aria-hidden="true">
              <Icon name={progressComplete ? 'check' : 'book'} size={22} />
            </span>
            <p className="eyebrow">{derived?.today ? `${derived.today}` : ''}</p>
            <h1>{progressComplete ? '今天的计划完成了' : '这一轮练习完成了'}</h1>
            <p className="muted">
              {progressComplete
                ? '学习记录已经保存在本机，并会自动同步到你的 GitHub 私有存档。'
                : '今日计划还有剩余内容，回到首页可以继续。'}
            </p>
          </section>

          <section className="card summary-card">
            <div className="summary-plan-head">
              <h2>今日计划</h2>
              <span className="muted small">
                {donePlan} / {totalPlan} 项
              </span>
            </div>
            <ProgressBar value={planPercent} label="今日计划完成度" />
            <div className="summary-plan-grid">
              <div>
                <span className="metric-label">新词</span>
                <strong>
                  {progress?.newDone ?? 0}{' '}
                  <span className="muted">/ {progress?.newTotal ?? 0}</span>
                </strong>
              </div>
              <div>
                <span className="metric-label">复习</span>
                <strong>
                  {progress?.reviewDone ?? 0}{' '}
                  <span className="muted">/ {progress?.reviewTotal ?? 0}</span>
                </strong>
              </div>
            </div>
            {derived && derived.newLearnedToday > (progress?.newTotal ?? 0) ? (
              <p className="muted small">
                今日额外新学 {derived.newLearnedToday - (progress?.newTotal ?? 0)} 个新词。
              </p>
            ) : null}
          </section>

          <section className="summary-stats">
            <div className="card metric-card">
              <span className="metric-label">首次客观题正确率</span>
              <span className="metric-value">{firstAccuracy}</span>
              <span className="metric-sub">
                {summary?.firstObjectiveCorrect ?? 0} / {summary?.firstObjectiveAttempts ?? 0} 次
              </span>
            </div>
            <div className="card metric-card">
              <span className="metric-label">{spellingLabel}正确率</span>
              <span className="metric-value">{spellingAccuracy}</span>
              <span className="metric-sub">
                {summary?.spellingCorrect ?? 0} / {summary?.spellingAttempts ?? 0} 次
              </span>
            </div>
            <div className="card metric-card">
              <span className="metric-label">今日错词</span>
              <span className="metric-value">{summary?.errorWords ?? 0}</span>
              <span className="metric-sub">已记入词库错词本</span>
            </div>
            <div className="card metric-card">
              <span className="metric-label">新掌握</span>
              <span className="metric-value">{summary?.newlyMastered ?? 0}</span>
              <span className="metric-sub">达到 L3 及以上</span>
            </div>
            <div className="card metric-card">
              <span className="metric-label">学习时长</span>
              <span className="metric-value">
                {summary ? formatDuration(summary.effectiveMs) : '0 分钟'}
              </span>
              <span className="metric-sub">
                {summary ? `${summary.answerCount} 次作答` : '暂无作答'}
              </span>
            </div>
            <div className="card metric-card">
              <span className="metric-label">当前计划到期</span>
              <span className="metric-value">{derived?.dueToday ?? 0}</span>
              <span className="metric-sub">
                {derived && derived.dueOverdue > 0 ? `其中逾期 ${derived.dueOverdue}` : '没有逾期'}
              </span>
            </div>
          </section>

          <div className="summary-actions">
            {progressComplete && extraAvailable > 0 ? (
              <button
                type="button"
                className="btn btn-primary btn-lg"
                onClick={() => void handleContinueExtra()}
                disabled={continuingExtra}
              >
                {continuingExtra ? (
                  <Spinner label="正在准备加练…" />
                ) : (
                  `继续学习（下一组 ${nextExtraCount} 个新词）`
                )}
                {!continuingExtra ? <Icon name="arrow-right" size={18} /> : null}
              </button>
            ) : null}
            <button
              type="button"
              className={
                progressComplete && extraAvailable > 0 ? 'btn btn-secondary btn-lg' : 'btn btn-primary btn-lg'
              }
              onClick={onExit}
            >
              返回首页
              <Icon name="arrow-right" size={18} />
            </button>
            {actionError ? (
              <div className="alert danger" role="alert">
                {actionError}
              </div>
            ) : null}
            <p className="muted small">
              {snapshot.sync.state === 'synced'
                ? '今日记录已同步。'
                : snapshot.sync.state === 'error'
                  ? '存档同步暂时失败，记录已保存在本机，稍后会自动重试。'
                  : '记录会先保存在本机，并自动同步到 GitHub。'}
            </p>
          </div>
        </main>
      </div>
    );
  }

  if (!item || !word) {
    return (
      <div className="learn-screen">
        <header className="learn-top">
          <div className="learn-top-inner">
            <div className="learn-top-row">
              <button type="button" className="icon-btn" onClick={onExit} aria-label="返回首页">
                <Icon name="arrow-left" />
              </button>
              <div className="learn-top-title">
                <span className="learn-top-kicker">词轴</span>
                <span className="learn-top-label">学习</span>
              </div>
            </div>
          </div>
        </header>
        <main className="learn-main">
          <section className="card empty-panel">
            <h1>暂时没有进行中的学习</h1>
            <p className="muted">回到首页点击开始学习即可继续。</p>
            <button type="button" className="btn btn-primary" onClick={onExit}>
              返回首页
            </button>
          </section>
        </main>
      </div>
    );
  }

  return (
    <div className="learn-screen">
      <header className="learn-top">
        <div className="learn-top-inner">
          <div className="learn-top-row">
            <button type="button" className="icon-btn" onClick={onExit} aria-label="返回首页">
              <Icon name="arrow-left" />
            </button>
            <div className="learn-top-title">
              <span className="learn-top-kicker">词轴 · 今日计划</span>
              <span className="learn-top-label">{context}</span>
            </div>
            <SyncChip sync={snapshot.sync} compact />
          </div>
          <div className="learn-progress">
            <ProgressBar value={headerProgressValue} label={headerProgressLabel} />
          </div>
        </div>
      </header>

      <main className="learn-main">
        {actionError ? (
          <div className="alert danger" role="alert">
            {actionError}
          </div>
        ) : null}

        {stage === 'preview' ? (
          <>
            <section
              className="card word-card preview-card"
              aria-labelledby="preview-card-title"
            >
              <div className="card-heading">
                <div>
                  <p className="eyebrow">
                    {previewTotal > 0
                      ? `${previewTitle} · 第 ${previewIndex} / ${previewTotal} 个`
                      : previewTitle}
                  </p>
                  <h1
                    id="preview-card-title"
                    className="word-display"
                    lang={isJapanese ? 'ja' : 'en'}
                  >
                    {word.word}
                  </h1>
                </div>
                <span className="tag subtle">{word.kind === 'word' ? '单词' : '短语'}</span>
              </div>
              <Phonetic value={word.phonetic} lang={isJapanese ? 'ja' : 'en'} />
              <Definition value={word.definition} />
              {word.forms && word.forms.length > 0 ? (
                <div className="forms">
                  {word.forms.map((form) => (
                    <span className="tag" key={form}>
                      {form}
                    </span>
                  ))}
                </div>
              ) : null}
              <p className="muted small word-card-tip">
                新词会先整体过一遍；全部看完后再开始逐个学习。
              </p>
            </section>
            <div className="learn-actions">
              <button
                type="button"
                className="btn btn-primary btn-lg"
                onClick={() => void handlePreviewContinue()}
                disabled={submitting}
              >
                {submitting ? (
                  <Spinner label="正在继续…" />
                ) : isLastPreview ? (
                  '全部看完了，开始学习'
                ) : (
                  '看完了，下一个'
                )}
                {!submitting ? <Icon name="arrow-right" size={18} /> : null}
              </button>
              <p className="keyboard-hint">按 Enter 继续</p>
            </div>
          </>
        ) : null}

        {stage === 'card' ? (
          <>
            <section className="card word-card" aria-labelledby="word-card-title">
              <div className="card-heading">
                <div>
                  <p className="eyebrow">新词</p>
                  <h1 id="word-card-title" className="word-display" lang={isJapanese ? 'ja' : 'en'}>
                    {word.word}
                  </h1>
                </div>
                <span className="tag subtle">{word.kind === 'word' ? '单词' : '短语'}</span>
              </div>
              <Phonetic value={word.phonetic} lang={isJapanese ? 'ja' : 'en'} />
              <Definition value={word.definition} />
              {word.forms && word.forms.length > 0 ? (
                <div className="forms">
                  {word.forms.map((form) => (
                    <span className="tag" key={form}>
                      {form}
                    </span>
                  ))}
                </div>
              ) : null}
              <p className="muted small word-card-tip">
                先读一遍，记住词形和主要释义；接下来会立刻检测。
              </p>
            </section>
            <div className="learn-actions">
              <button
                type="button"
                className="btn btn-primary btn-lg"
                onClick={handleCardContinue}
              >
                记住了，开始检测
                <Icon name="arrow-right" size={18} />
              </button>
              <p className="keyboard-hint">按 Enter 继续</p>
            </div>
          </>
        ) : null}

        {stage === 'question' && question ? (
          <section className="question-wrap">
            {question.type === 'en-zh-choice' ? (
              <>
                <p className="eyebrow">选择正确释义</p>
                <h1 className="prompt-word" lang={isJapanese ? 'ja' : 'en'}>{question.prompt}</h1>
                {isJapanese ? (
                  <p className="question-note">本题默认只显示假名，避免汉字直接提示中文；作答后显示完整词形。</p>
                ) : null}
              </>
            ) : null}
            {question.type === 'zh-en-choice' ? (
              <>
                <p className="eyebrow">选择对应{isJapanese ? '读音' : '英文'}</p>
                <div className="prompt-definition">
                  <Definition value={question.prompt} />
                </div>
                {isJapanese ? (
                  <p className="question-note">选项只显示假名读音；作答后显示完整词形。</p>
                ) : null}
              </>
            ) : null}
            {question.type === 'recall' ? (
              <>
                <p className="eyebrow">主动回忆</p>
                <h1 className="prompt-word" lang={isJapanese ? 'ja' : 'en'}>{question.prompt}</h1>
                <p className="muted prompt-hint">先不要看答案，在脑中回忆它的词性和中文释义。</p>
                {isJapanese ? (
                  <p className="question-note">本题默认只显示假名，避免汉字直接提示中文；作答后显示完整词形。</p>
                ) : null}
              </>
            ) : null}
            {question.type === 'spelling' ? (
              <>
                <p className="eyebrow">{spellingLabel}</p>
                <div className="prompt-definition">
                  <Definition value={question.prompt} />
                </div>
                {word.caseSensitive ? (
                  <p className="case-note">这个词条区分大小写，请注意书写。</p>
                ) : null}
              </>
            ) : null}

            {question.promptHint ? (
              <div className="kana-hint-row">
                {showHint ? (
                  <span className="hint-text">
                    原词：
                    <span lang={isJapanese ? 'ja' : undefined}>{question.promptHint}</span>
                  </span>
                ) : (
                  <span className="muted small">
                    该假名可能对应多个词；显示原词会记为使用提示，并影响本次掌握判定。
                  </span>
                )}
                {showHint ? (
                  <span className="tag">已使用提示</span>
                ) : (
                  <button
                    type="button"
                    className="btn btn-ghost btn-small"
                    onClick={() => {
                      setHintUsed(true);
                      setShowHint(true);
                    }}
                    disabled={submitting}
                  >
                    显示原词
                  </button>
                )}
              </div>
            ) : null}

            {question.choices.length > 0 ? (
              <div className="choice-list" role="group" aria-label="选项">
                {question.choices.map((choice, index) => (
                  <button
                    type="button"
                    key={`${choice}-${index}`}
                    className={`choice-button ${selectedChoice === index ? 'selected' : ''}`}
                    aria-pressed={selectedChoice === index}
                    onClick={() => setSelectedChoice(index)}
                    disabled={submitting}
                  >
                    <span className="choice-key" aria-hidden="true">
                      {index + 1}
                    </span>
                    <span
                      className="choice-text"
                      lang={
                        question.type === 'zh-en-choice' ? (isJapanese ? 'ja' : 'en') : undefined
                      }
                    >
                      {choice}
                    </span>
                  </button>
                ))}
              </div>
            ) : null}

            {question.type === 'recall' ? (
              <div className="rating-section">
                <div className="rating-grid" role="group" aria-label="回忆自评">
                  {([1, 2, 3, 4] as Grade[]).map((rating) => (
                    <button
                      key={rating}
                      type="button"
                      className={`rating-button rating-${rating}`}
                      onClick={() => handleRecall(rating)}
                      disabled={submitting}
                    >
                      <strong>{GRADE_LABEL[rating]}</strong>
                      <small>
                        {rating === 1
                          ? '完全想不起来'
                          : rating === 2
                            ? '想得很费劲'
                            : rating === 3
                              ? '正常想起来'
                              : '很轻松'}
                      </small>
                      <span className="rating-key" aria-hidden="true">
                        {rating}
                      </span>
                    </button>
                  ))}
                </div>
                <p className="keyboard-hint">按 1-4 直接自评</p>
              </div>
            ) : null}

            {question.type === 'spelling' ? (
              <form className="spelling-form" onSubmit={handleSpellingSubmit}>
                <label htmlFor="spelling-input" className="sr-only">
                  输入{isJapanese ? '日文' : '英文'}
                </label>
                <input
                  id="spelling-input"
                  ref={inputRef}
                  className="input spelling-input"
                  value={textAnswer}
                  onChange={(event) => setTextAnswer(event.target.value)}
                  onFocus={focusSpellingInput}
                  autoFocus
                  autoComplete="off"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="done"
                  lang={isJapanese ? 'ja' : 'en'}
                  placeholder={isJapanese ? '写出完整词形' : '写出完整单词'}
                  disabled={submitting}
                />
                <div className="spelling-hint-row">
                  {showHint ? (
                    <span className="hint-text">提示：{firstLetterHint(word, language)}</span>
                  ) : (
                    <span className="muted small">
                      想不起来时可以看{isJapanese ? '首字' : '首字母'}提示，但会计入提示记录。
                    </span>
                  )}
                  <button
                    type="button"
                    className="btn btn-ghost btn-small"
                    onClick={() => {
                      setHintUsed(true);
                      setShowHint(true);
                    }}
                    disabled={showHint || submitting}
                  >
                    {showHint ? '已使用提示' : '显示提示'}
                  </button>
                </div>
                <button
                  type="submit"
                  className="btn btn-primary btn-lg"
                  disabled={submitting || !textAnswer.trim()}
                >
                  {submitting ? <Spinner label="正在提交…" /> : `提交${spellingAction}`}
                </button>
              </form>
            ) : null}

            {question.choices.length > 0 ? (
              <div className="learn-actions">
                <button
                  type="button"
                  className="btn btn-primary btn-lg"
                  onClick={handleChoiceSubmit}
                  disabled={submitting || selectedChoice === null}
                >
                  {submitting ? <Spinner label="正在提交…" /> : '提交答案'}
                  {!submitting ? <Icon name="arrow-right" size={18} /> : null}
                </button>
                <p className="keyboard-hint">按 1-4 选择，Enter 提交</p>
              </div>
            ) : null}
          </section>
        ) : null}

        {stage === 'feedback' && feedback ? (
          <>
            <section className={`feedback-card ${feedbackTone(feedback)}`}>
              <p className="eyebrow">本次作答</p>
              <h1>{feedbackTitle(feedback)}</h1>
              <p className="feedback-message">
                {feedbackTone(feedback) === 'ok'
                  ? '保持这个节奏。'
                  : feedbackTone(feedback) === 'warn'
                    ? '这次借助了提示或还不够熟，稍后会换一种方式再测一次。'
                    : '没关系，正确答案就在下面；稍后会换一种方式再出现。'}
              </p>
              <div className="feedback-tags">
                {feedback.hintUsed ? <span className="tag">使用了提示</span> : null}
                {feedback.willRetry ? <span className="tag warning">稍后重测</span> : null}
                {item.phase === 'retry' ? <span className="tag">纠错重答</span> : null}
                {item.phase === 'practice' ? <span className="tag">练习</span> : null}
                {item.phase === 'first' ? <span className="tag">有效轮次</span> : null}
              </div>
            </section>

            {question?.type === 'spelling' ? (
              <section className="card spelling-compare-card">
                <div className="spelling-compare row">
                  <span>正确{spellingAction}</span>
                  <strong lang={isJapanese ? 'ja' : 'en'}>{word.answer}</strong>
                </div>
                <div className="spelling-compare row">
                  <span>你的{spellingAction}</span>
                  <strong className={feedback.correct ? '' : 'wrong'} lang={isJapanese ? 'ja' : 'en'}>
                    {submittedResponse || '—'}
                  </strong>
                </div>
                {!feedback.correct ? (
                  <p className="muted small">
                    检查：{spellingIssues(word.answer, submittedResponse, language).join('、')}
                  </p>
                ) : null}
              </section>
            ) : feedbackTone(feedback) !== 'ok' && submittedResponse ? (
              <p className="submitted-response muted small">你的作答：{submittedResponse}</p>
            ) : null}

            <section className="card reveal-card">
              <div className="reveal-head">
                <div>
                  <p className="eyebrow">词条回顾</p>
                  <h2 className="reveal-word" lang={isJapanese ? 'ja' : 'en'}>{word.word}</h2>
                  <Phonetic value={word.phonetic} lang={isJapanese ? 'ja' : 'en'} />
                </div>
                <span className="tag subtle">{LEVEL_LABEL[derived?.wordStates.get(word.id)?.level ?? 0]}</span>
              </div>
              <Definition value={word.definition} />
              {word.forms && word.forms.length > 0 ? (
                <div className="forms">
                  {word.forms.map((form) => (
                    <span className="tag" key={form}>
                      {form}
                    </span>
                  ))}
                </div>
              ) : null}
            </section>

            <div className="learn-actions">
              <button
                ref={continueRef}
                type="button"
                className="btn btn-primary btn-lg"
                onClick={handleNext}
                autoFocus
              >
                {hasNext ? '继续' : '查看今日小结'}
                <Icon name="arrow-right" size={18} />
              </button>
              <p className="keyboard-hint">按 Enter 继续</p>
            </div>
          </>
        ) : null}
      </main>
    </div>
  );
}
