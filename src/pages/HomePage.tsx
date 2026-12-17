import React, { useMemo } from 'react';
import type { BankId } from '../lib/banks';
import { APP_NAME, NEW_WORDS_PER_GROUP } from '../lib/constants';
import {
  bestTestSubmission,
  latestTestSubmission,
  testQuestionTypeLabel,
  testScorePercent,
} from '../lib/exams';
import type { DaySummary, WordMeta } from '../lib/types';
import type { StoreSnapshot } from '../lib/profileStore';
import { formatDuration, formatFullDate } from '../lib/time';
import {
  Icon,
  ProgressBar,
  Spinner,
  SyncChip,
} from '../ui/shared';

export interface HomePageProps {
  snapshot: StoreSnapshot;
  meta: WordMeta;
  starting: boolean;
  onStart: () => void;
  onContinue: () => void;
  onOpenTest: (testId: string) => void;
  onSync: () => void;
  bankShortLabel: string;
  bankChoices: Array<{ id: BankId; label: string }>;
  activeBankId?: BankId;
  onBankChange: (bankId: BankId) => void;
}

export function HomePage({
  snapshot,
  meta,
  starting,
  onStart,
  onContinue,
  onOpenTest,
  onSync,
  bankShortLabel,
  bankChoices,
  activeBankId,
  onBankChange,
}: HomePageProps): React.ReactElement {
  const derived = snapshot.derived;
  const wrongCount = useMemo(() => {
    if (!derived) return 0;
    let count = 0;
    for (const ws of derived.wordStates.values()) if (ws.activeWrong) count += 1;
    return count;
  }, [derived]);

  if (!derived) {
    return (
      <main className="page home-page">
        <Spinner label="正在准备学习状态…" />
      </main>
    );
  }

  const progress = derived.todayProgress;
  const sessionActive = Boolean(snapshot.session && snapshot.session.queue.length > 0);
  const extraSessionActive = Boolean(
    snapshot.session?.queue.some((item) => item.intent === 'extra-new'),
  );
  const planComplete = Boolean(progress?.isComplete);
  const started = Boolean(progress && progress.newDone + progress.reviewDone > 0);
  const extraAvailable = Math.max(0, derived.totalWords - derived.totalLearned);
  const nextExtraCount = Math.min(NEW_WORDS_PER_GROUP, extraAvailable);
  const extraLearnedToday = Math.max(0, derived.newLearnedToday - (progress?.newTotal ?? 0));
  const todaySummary: DaySummary | undefined = derived.days.get(derived.today);
  const tests = derived.tests ?? [];
  const orderedTests = [
    ...tests.filter((test) => test.submissions.length === 0),
    ...tests.filter((test) => test.submissions.length > 0),
  ];

  const total = Math.max(1, derived.totalWords);
  const learnedPercent = (derived.totalLearned / total) * 100;
  const masteredPercent = (derived.totalMastered / total) * 100;
  const newTotal = progress?.newTotal ?? snapshot.settings.dailyNewTarget;
  const newDone = progress?.newDone ?? 0;
  const reviewTotal = progress?.reviewTotal ?? 0;
  const reviewDone = progress?.reviewDone ?? 0;
  const newOf = Math.max(1, newTotal);
  const reviewOf = Math.max(1, reviewTotal);

  const ctaLabel = sessionActive
    ? extraSessionActive
      ? '继续学习'
      : planComplete
        ? '继续巩固'
        : '继续学习'
    : started
      ? '继续学习'
      : '开始学习';
  const showCta = sessionActive || !planComplete;
  const primaryDisabled = starting;

  return (
    <main className="page home-page">
      <header className="home-top">
        <div className="wordmark" aria-label={APP_NAME}>
          <span className="wordmark-glyph" aria-hidden="true">
            词
          </span>
          <span>
            <span className="wordmark-name">{APP_NAME}</span>
            <span className="wordmark-sub">{bankShortLabel}</span>
          </span>
        </div>
        <SyncChip sync={snapshot.sync} onClick={onSync} compact />
      </header>

      {bankChoices.length > 1 && activeBankId ? (
        <section className="bank-switch" aria-label="学习词库">
          <div className="bank-switch-copy">
            <p className="eyebrow">学习词库</p>
            <p className="muted small">每个词库有独立计划、进度和存档；切换不会删除另一个词库的数据。</p>
          </div>
          <div className="segmented bank-segment" role="radiogroup" aria-label="选择学习词库">
            {bankChoices.map((choice) => (
              <button
                key={choice.id}
                type="button"
                role="radio"
                aria-checked={choice.id === activeBankId}
                className={choice.id === activeBankId ? 'active' : ''}
                onClick={() => onBankChange(choice.id)}
                disabled={starting}
              >
                {choice.label}
              </button>
            ))}
          </div>
        </section>
      ) : null}

      <section className="home-hero">
        <p className="eyebrow">{formatFullDate(derived.today)}</p>
        <h1>今日学习</h1>
        <p className="home-lead">
          先按计划复习到期词，再把今天的新词整体预览一遍，然后逐个学习。每次只做眼前这一小步。
        </p>
        <p className="source-line">
          {meta.title} · 共 {derived.totalWords.toLocaleString('zh-CN')} 条（{meta.counts.words}{' '}
          个单词，{meta.counts.phrases} 个短语）
        </p>
      </section>

      {snapshot.sync.state === 'error' ? (
        <div className="alert danger sync-alert" role="alert">
          <span>{snapshot.sync.lastError || '存档同步失败。'}</span>
          <button type="button" className="btn btn-small" onClick={onSync}>
            重试同步
          </button>
        </div>
      ) : null}

      <section className="card plan-card">
        <div className="card-heading">
          <div>
            <h2>今日计划</h2>
            <p className="muted small">
              {progress
                ? '按北京时间生成；每日新词最低目标 15 个，完成计划后可继续加练。'
                : '每日新词最低目标 15 个；点击下方按钮开始。'}
            </p>
          </div>
          {planComplete && !sessionActive ? (
            <span className="tag success">
              <Icon name="check" size={14} /> 已完成
            </span>
          ) : null}
        </div>

        <div className="plan-rows">
          <div className="plan-row">
            <div className="plan-row-top">
              <span className="plan-label">新词</span>
              <span className="plan-count">
                {newDone} <span className="muted">/ {newTotal}</span>
              </span>
            </div>
            <ProgressBar
              value={(Math.min(newDone, newTotal) / newOf) * 100}
              label="新词进度"
            />
          </div>
          <div className="plan-row">
            <div className="plan-row-top">
              <span className="plan-label">复习</span>
              <span className="plan-count">
                {reviewDone} <span className="muted">/ {reviewTotal}</span>
              </span>
            </div>
            <ProgressBar
              value={reviewTotal === 0 ? 0 : (Math.min(reviewDone, reviewTotal) / reviewOf) * 100}
              label="复习进度"
            />
          </div>
        </div>

        <div className="plan-meta">
          <span>
            当前到期 <strong>{derived.dueToday}</strong>
            {derived.dueOverdue > 0 ? `（其中逾期 ${derived.dueOverdue}）` : ''}
          </span>
          {todaySummary && todaySummary.effectiveMs > 0 ? (
            <span>今日已学 {formatDuration(todaySummary.effectiveMs)}</span>
          ) : null}
          {extraLearnedToday > 0 ? <span>今日额外新学 {extraLearnedToday} 个</span> : null}
        </div>

        <div className="plan-cta">
          {showCta ? (
            <button
              type="button"
              className="btn btn-primary btn-lg"
              onClick={onStart}
              disabled={primaryDisabled}
            >
              {starting ? <Spinner label={ctaLabel} /> : ctaLabel}
              {starting ? null : <Icon name="arrow-right" size={18} />}
            </button>
          ) : (
            <div className="completion-state" role="status">
              <span className="completion-mark" aria-hidden="true">
                <Icon name="check" size={18} />
              </span>
              <div>
                <strong>今天的学习已经完成</strong>
                <small>
                  {extraAvailable > 0
                    ? `已达成今日新词目标，可继续加练下一组 ${nextExtraCount} 个新词。`
                    : '这本词库的新词已经全部学完，可以在「词库」回看错词。'}
                </small>
              </div>
            </div>
          )}
          {!showCta && extraAvailable > 0 ? (
            <button
              type="button"
              className="btn btn-primary btn-lg"
              onClick={onContinue}
              disabled={starting}
            >
              {starting ? (
                <Spinner label="正在准备加练…" />
              ) : (
                `继续学习（下一组 ${nextExtraCount} 个新词）`
              )}
              {!starting ? <Icon name="arrow-right" size={18} /> : null}
            </button>
          ) : null}
          {sessionActive && planComplete ? (
            <p className="muted small plan-hint">
              {extraSessionActive
                ? '加练新词还没有完成。'
                : '还有巩固练习或错词重测没有完成。'}
            </p>
          ) : null}
        </div>
      </section>

      {orderedTests.length > 0 ? (
        <section className="card exam-card">
          <div className="card-heading">
            <div>
              <h2>考试</h2>
              <p className="muted small">
                管理员发布的考试会显示在这里；提交后成绩会保存并同步给管理员。
              </p>
            </div>
            <span className="muted small">{orderedTests.length} 场</span>
          </div>
          <ul className="exam-list">
            {orderedTests.map((test) => {
              const latest = latestTestSubmission(test);
              const best = bestTestSubmission(test);
              const latestPercent = latest
                ? testScorePercent(latest.score, latest.total)
                : null;
              const bestPercent = best ? testScorePercent(best.score, best.total) : null;
              return (
                <li className="exam-item" key={test.assignment.id}>
                  <div className="exam-main">
                    <div className="exam-title">
                      <strong>{test.assignment.title}</strong>
                      {latest ? (
                        <span className="tag success">已完成</span>
                      ) : (
                        <span className="tag subtle">待完成</span>
                      )}
                      {test.assignment.allowRetake ? <span className="tag">可重考</span> : null}
                    </div>
                    <p className="exam-meta">
                      {test.assignment.wordIds.length} 题 ·{' '}
                      {test.assignment.questionTypes
                        .map((type) => testQuestionTypeLabel(type))
                        .join(' / ')}
                    </p>
                    {latest ? (
                      <p className="exam-score">
                        最近 {latest.score}/{latest.total}（{latestPercent}%）
                        {test.submissions.length > 1 && best
                          ? ` · 最高 ${best.score}/${best.total}（${bestPercent}%）`
                          : ''}
                      </p>
                    ) : (
                      <p className="muted small">尚未作答。</p>
                    )}
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary btn-small"
                    onClick={() => onOpenTest(test.assignment.id)}
                  >
                    {latest ? '查看结果' : '开始考试'}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      <section className="overview-grid">
        <div className="card metric-card">
          <span className="metric-label">已学习</span>
          <span className="metric-value">{derived.totalLearned.toLocaleString('zh-CN')}</span>
          <span className="metric-sub">/ {derived.totalWords.toLocaleString('zh-CN')} 条</span>
          <ProgressBar value={learnedPercent} label="已学习进度" />
        </div>
        <div className="card metric-card">
          <span className="metric-label">已掌握</span>
          <span className="metric-value">{derived.totalMastered.toLocaleString('zh-CN')}</span>
          <span className="metric-sub">L3 及以上</span>
          <ProgressBar value={masteredPercent} label="已掌握进度" tone="success" />
        </div>
        <div className="card metric-card">
          <span className="metric-label">错词</span>
          <span className="metric-value">{wrongCount.toLocaleString('zh-CN')}</span>
          <span className="metric-sub">需要再遇见几次</span>
          <div className="metric-foot muted small">在词库中查看全部</div>
        </div>
      </section>

      <p className="home-foot muted small">
        每日新词目标 {snapshot.settings.dailyNewTarget} · 复习上限{' '}
        {snapshot.settings.reviewLimit} · 目标保留率{' '}
        {Math.round(snapshot.settings.desiredRetention * 100)}%
      </p>
    </main>
  );
}
