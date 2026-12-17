import React, { useMemo } from 'react';
import type { BankLanguage } from '../lib/banks';
import { LEVEL_LABEL } from '../lib/constants';
import type { StoreSnapshot } from '../lib/profileStore';
import { addDays, endOfDayMs, formatDuration, localDateKey, startOfDayMs } from '../lib/time';
import type { MasteryLevel } from '../lib/types';
import { EmptyState, ProgressBar } from '../ui/shared';

function percentText(correct: number, attempts: number): string {
  if (attempts <= 0) return '—';
  return `${Math.round((correct / attempts) * 100)}%`;
}

function dateShort(date: string): string {
  return date.slice(5).replace('-', '/');
}

function barHeight(value: number, max: number): string {
  if (max <= 0) return '0%';
  return `${Math.max(3, Math.round((value / max) * 100))}%`;
}

export function StatsPage({
  snapshot,
  language,
}: {
  snapshot: StoreSnapshot;
  language: BankLanguage;
}): React.ReactElement {
  const derived = snapshot.derived;
  const stats = useMemo(() => {
    if (!derived) return null;
    const levels: Record<MasteryLevel, number> = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0 };
    let wrong = 0;
    let retentionSum = 0;
    let retentionCount = 0;
    for (const ws of derived.wordStates.values()) {
      levels[ws.level] += 1;
      if (ws.activeWrong) wrong += 1;
      if (ws.retrievability !== null) {
        retentionSum += ws.retrievability;
        retentionCount += 1;
      }
    }

    let firstAttempts = 0;
    let firstCorrect = 0;
    let spellingAttempts = 0;
    let spellingCorrect = 0;
    for (const day of derived.days.values()) {
      firstAttempts += day.firstObjectiveAttempts;
      firstCorrect += day.firstObjectiveCorrect;
      spellingAttempts += day.spellingAttempts;
      spellingCorrect += day.spellingCorrect;
    }

    const last7 = Array.from({ length: 7 }, (_, index) =>
      addDays(derived.today, -6 + index),
    ).map((date) => {
      const day = derived.days.get(date);
      return {
        date,
        label: dateShort(date),
        newLearned: day?.newLearned ?? 0,
        reviews: day?.reviewsDone ?? 0,
      };
    });
    const maxLast7 = Math.max(1, ...last7.flatMap((day) => [day.newLearned, day.reviews]));

    const todayStart = startOfDayMs(derived.today);
    const future = Array.from({ length: 7 }, (_, index) => {
      const date = addDays(derived.today, index);
      const end = endOfDayMs(date);
      let count = 0;
      if (index === 0) {
        for (const ws of derived.wordStates.values()) {
          if (ws.introduced && ws.dueAt && Date.parse(ws.dueAt) <= end) count += 1;
        }
      } else {
        for (const ws of derived.wordStates.values()) {
          if (ws.introduced && ws.dueAt && localDateKey(ws.dueAt) === date) count += 1;
        }
      }
      return { date, label: dateShort(date), count };
    });
    const maxFuture = Math.max(1, ...future.map((day) => day.count));
    const overdue = [...derived.wordStates.values()].filter(
      (ws) => ws.introduced && ws.dueAt && Date.parse(ws.dueAt) < todayStart,
    ).length;

    return {
      levels,
      wrong,
      firstAttempts,
      firstCorrect,
      spellingAttempts,
      spellingCorrect,
      averageRetention: retentionCount > 0 ? retentionSum / retentionCount : null,
      last7,
      maxLast7,
      future,
      maxFuture,
      overdue,
    };
  }, [derived]);

  if (!derived || !stats) {
    return (
      <main className="page stats-page">
        <EmptyState title="暂时没有统计数据">
          <p className="muted">完成一次学习后，这里会显示进度和趋势。</p>
        </EmptyState>
      </main>
    );
  }

  const total = Math.max(1, derived.totalWords);
  const learnedPercent = (derived.totalLearned / total) * 100;
  const masteredPercent = (derived.totalMastered / total) * 100;
  const levelOrder: MasteryLevel[] = [4, 3, 2, 1, 0];

  return (
    <main className="page stats-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">统计</p>
          <h1>学习状态</h1>
          <p className="page-sub">由真实作答记录计算；模型估计项已特别标注。</p>
        </div>
      </header>

      <section className="card stats-progress-card">
        <div className="stats-progress-row">
          <div>
            <span className="metric-label">已学习</span>
            <strong>
              {derived.totalLearned.toLocaleString('zh-CN')}{' '}
              <span className="muted">/ {derived.totalWords.toLocaleString('zh-CN')}</span>
            </strong>
          </div>
          <span className="muted small">{Math.round(learnedPercent)}%</span>
        </div>
        <ProgressBar value={learnedPercent} label="已学习比例" />
        <div className="stats-progress-row">
          <div>
            <span className="metric-label">已掌握（L3 及以上）</span>
            <strong>
              {derived.totalMastered.toLocaleString('zh-CN')}{' '}
              <span className="muted">/ {derived.totalWords.toLocaleString('zh-CN')}</span>
            </strong>
          </div>
          <span className="muted small">{Math.round(masteredPercent)}%</span>
        </div>
        <ProgressBar value={masteredPercent} label="已掌握比例" tone="success" />
      </section>

      <section className="stats-grid stats-accuracy-grid">
        <div className="card metric-card">
          <span className="metric-label">首次客观题正确率</span>
          <span className="metric-value">
            {percentText(stats.firstCorrect, stats.firstAttempts)}
          </span>
          <span className="metric-sub">
            {stats.firstCorrect} / {stats.firstAttempts} 次
          </span>
        </div>
        <div className="card metric-card">
          <span className="metric-label">
            {language === 'ja' ? '独立书写正确率' : '独立拼写正确率'}
          </span>
          <span className="metric-value">
            {percentText(stats.spellingCorrect, stats.spellingAttempts)}
          </span>
          <span className="metric-sub">
            {stats.spellingCorrect} / {stats.spellingAttempts} 次
          </span>
        </div>
        <div className="card metric-card">
          <span className="metric-label">平均预计保留率</span>
          <span className="metric-value">
            {stats.averageRetention === null
              ? '—'
              : `${Math.round(stats.averageRetention * 100)}%`}
          </span>
          <span className="metric-sub">FSRS 模型估计</span>
        </div>
        <div className="card metric-card">
          <span className="metric-label">当前错词</span>
          <span className="metric-value">{stats.wrong}</span>
          <span className="metric-sub">仍在恢复中</span>
        </div>
      </section>

      <section className="card chart-card">
        <div className="card-heading">
          <div>
            <h2>掌握度分布</h2>
            <p className="muted small">L0 是尚未学习或尚未形成有效记录。</p>
          </div>
        </div>
        <div className="level-bars">
          {levelOrder.map((level) => {
            const count = stats.levels[level];
            const percent = (count / total) * 100;
            return (
              <div className="level-bar-row" key={level}>
                <span className="level-bar-label">
                  L{level} · {LEVEL_LABEL[level]}
                </span>
                <div className="level-bar-track">
                  <div
                    className={`level-bar-fill level-${level}`}
                    style={{ width: `${percent}%` }}
                  />
                </div>
                <span className="level-bar-count">{count.toLocaleString('zh-CN')}</span>
              </div>
            );
          })}
        </div>
      </section>

      <section className="chart-pair">
        <div className="card chart-card">
          <div className="card-heading">
            <div>
              <h2>未来 7 天到期</h2>
              <p className="muted small">
                今天含逾期；{stats.overdue > 0 ? `当前逾期 ${stats.overdue} 条。` : '没有逾期。'}
              </p>
            </div>
          </div>
          <div className="bar-chart" role="img" aria-label="未来 7 天到期词数柱状图">
            {stats.future.map((day, index) => (
              <div className="bar-column" key={day.date}>
                <span className="bar-value">{day.count}</span>
                <div className="bar-track">
                  <div
                    className="bar-fill due"
                    style={{ height: barHeight(day.count, stats.maxFuture) }}
                  />
                </div>
                <span className="bar-label">{index === 0 ? '今天' : day.label}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="card chart-card">
          <div className="card-heading">
            <div>
              <h2>最近 7 天学习</h2>
              <p className="muted small">
                新学与复习的有效完成量。
              </p>
            </div>
            <div className="chart-legend">
              <span>
                <i className="legend-dot new" /> 新学
              </span>
              <span>
                <i className="legend-dot review" /> 复习
              </span>
            </div>
          </div>
          <div className="bar-chart" role="img" aria-label="最近 7 天新学与复习柱状图">
            {stats.last7.map((day) => (
              <div className="bar-column" key={day.date}>
                <span className="bar-value">
                  {day.newLearned + day.reviews > 0 ? `${day.newLearned}/${day.reviews}` : '0'}
                </span>
                <div className="bar-pair">
                  <div className="bar-track narrow">
                    <div
                      className="bar-fill new"
                      style={{ height: barHeight(day.newLearned, stats.maxLast7) }}
                    />
                  </div>
                  <div className="bar-track narrow">
                    <div
                      className="bar-fill review"
                      style={{ height: barHeight(day.reviews, stats.maxLast7) }}
                    />
                  </div>
                </div>
                <span className="bar-label">{day.label}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <p className="stats-foot muted small">
        今日已记录 <strong>{derived.newLearnedToday}</strong> 个新词和{' '}
        <strong>{derived.reviewsDoneToday}</strong> 个复习；今日有效学习时长{' '}
        {formatDuration(derived.effectiveMsToday)}。等级与首次正确率只采用证据性作答，自评与纠错重答不混入首次客观正确率。
      </p>
    </main>
  );
}
