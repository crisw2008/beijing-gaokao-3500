import React, { useEffect, useRef, useState } from 'react';
import type { BankLanguage } from '../lib/banks';
import { GRADE_LABEL, LEVEL_LABEL, QUESTION_TYPE_LABEL, QUESTION_TYPE_LABEL_JA } from '../lib/constants';
import { splitDefinition } from '../lib/data';
import { formatDateTime } from '../lib/time';
import type {
  AnswerEvent,
  MasteryLevel,
  QuestionType,
  SyncStatus,
  Word,
  WordState,
} from '../lib/types';

export type IconName =
  | 'home'
  | 'library'
  | 'stats'
  | 'user'
  | 'arrow-left'
  | 'arrow-right'
  | 'refresh'
  | 'check'
  | 'close'
  | 'search'
  | 'shield'
  | 'calendar'
  | 'download'
  | 'logout'
  | 'clock'
  | 'warning'
  | 'chevron-right'
  | 'chevron-down'
  | 'book';

export function Icon({
  name,
  size = 20,
  className,
}: {
  name: IconName;
  size?: number;
  className?: string;
}): React.ReactElement {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
    className,
  };
  switch (name) {
    case 'home':
      return (
        <svg {...common}>
          <path d="M3.5 10.8 12 3.5l8.5 7.3" />
          <path d="M5.5 9.7V20.5h13V9.7" />
          <path d="M9.8 20.5v-6.2h4.4v6.2" />
        </svg>
      );
    case 'library':
      return (
        <svg {...common}>
          <path d="M4 5.7A2.2 2.2 0 0 1 6.2 3.5H20v15.2H6.2A2.2 2.2 0 0 0 4 20.9z" />
          <path d="M4 18.7a2.2 2.2 0 0 1 2.2-2.2H20" />
          <path d="M8 7.2h7.5" />
        </svg>
      );
    case 'stats':
      return (
        <svg {...common}>
          <path d="M4 20V11" />
          <path d="M10 20V4.5" />
          <path d="M16 20v-6.5" />
          <path d="M2.8 20h18.4" />
        </svg>
      );
    case 'user':
      return (
        <svg {...common}>
          <circle cx="12" cy="8" r="3.6" />
          <path d="M4.8 20.2c.7-3.5 3.6-5.5 7.2-5.5s6.5 2 7.2 5.5" />
        </svg>
      );
    case 'arrow-left':
      return (
        <svg {...common}>
          <path d="M19 12H5" />
          <path d="m11 18-6-6 6-6" />
        </svg>
      );
    case 'arrow-right':
      return (
        <svg {...common}>
          <path d="M5 12h14" />
          <path d="m13 6 6 6-6 6" />
        </svg>
      );
    case 'refresh':
      return (
        <svg {...common}>
          <path d="M20 11a8 8 0 0 0-13.6-4.8L4 8.6" />
          <path d="M4 4.5v4.1h4.1" />
          <path d="M4 13a8 8 0 0 0 13.6 4.8L20 15.4" />
          <path d="M20 19.5v-4.1h-4.1" />
        </svg>
      );
    case 'check':
      return (
        <svg {...common}>
          <path d="m4.5 12.7 4.7 4.7L19.5 6.9" />
        </svg>
      );
    case 'close':
      return (
        <svg {...common}>
          <path d="m6 6 12 12" />
          <path d="M18 6 6 18" />
        </svg>
      );
    case 'search':
      return (
        <svg {...common}>
          <circle cx="10.8" cy="10.8" r="6.6" />
          <path d="m16 16 4.3 4.3" />
        </svg>
      );
    case 'shield':
      return (
        <svg {...common}>
          <path d="M12 3.2 19 6v5.1c0 4.3-2.6 7.6-7 9.6-4.4-2-7-5.3-7-9.6V6z" />
          <path d="m9 12 2.1 2.1 4.1-4.3" />
        </svg>
      );
    case 'calendar':
      return (
        <svg {...common}>
          <rect x="3.5" y="5.2" width="17" height="15.3" rx="2.2" />
          <path d="M7.5 3v4.2M16.5 3v4.2M3.5 10h17" />
        </svg>
      );
    case 'download':
      return (
        <svg {...common}>
          <path d="M12 3.5v11" />
          <path d="m8 10.6 4 4 4-4" />
          <path d="M4.5 16.8v2.3c0 .8.6 1.4 1.4 1.4h12.2c.8 0 1.4-.6 1.4-1.4v-2.3" />
        </svg>
      );
    case 'logout':
      return (
        <svg {...common}>
          <path d="M10 4.5H6.2A1.7 1.7 0 0 0 4.5 6.2v11.6a1.7 1.7 0 0 0 1.7 1.7H10" />
          <path d="M14 8.2 18 12l-4 3.8" />
          <path d="M9.6 12h14" />
        </svg>
      );
    case 'clock':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M12 7.5V12l3.2 2" />
        </svg>
      );
    case 'warning':
      return (
        <svg {...common}>
          <path d="m12 3.7 9 16H3z" />
          <path d="M12 9.2v4.7" />
          <path d="M12 17.1h.01" />
        </svg>
      );
    case 'chevron-right':
      return (
        <svg {...common}>
          <path d="m9 5 7 7-7 7" />
        </svg>
      );
    case 'chevron-down':
      return (
        <svg {...common}>
          <path d="m5 9 7 7 7-7" />
        </svg>
      );
    case 'book':
      return (
        <svg {...common}>
          <path d="M12 6.2C10.2 4.9 7.8 4.4 4.5 4.6v14c3.3-.2 5.7.3 7.5 1.6 1.8-1.3 4.2-1.8 7.5-1.6v-14c-3.3-.2-5.7.3-7.5 1.6z" />
          <path d="M12 6.2v14" />
        </svg>
      );
    default:
      return <svg {...common} />;
  }
}

export function LevelBadge({ level }: { level: MasteryLevel }): React.ReactElement {
  return (
    <span className={`level-badge level-${level}`}>
      L{level} · {LEVEL_LABEL[level]}
    </span>
  );
}

export function Phonetic({
  value,
  lang,
}: {
  value: string;
  lang?: string;
}): React.ReactElement | null {
  if (!value) return null;
  const parts = value
    .split(/[;；]/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;
  return (
    <span className="phonetic" lang={lang}>
      {parts.map((part, i) => (
        <span key={`${part}-${i}`} className="phonetic-part">
          /{part}/
        </span>
      ))}
    </span>
  );
}

export function Definition({ value }: { value: string }): React.ReactElement {
  const lines = splitDefinition(value);
  return (
    <div className="definition">
      {lines.map((line, i) => (
        <div key={i} className="definition-line">
          {line}
        </div>
      ))}
    </div>
  );
}

export function ProgressBar({
  value,
  label,
  tone = 'accent',
}: {
  value: number;
  label: string;
  tone?: 'accent' | 'success' | 'warning';
}): React.ReactElement {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
  return (
    <div
      className={`progress ${tone}`}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped)}
    >
      <div className="progress-fill" style={{ width: `${clamped}%` }} />
    </div>
  );
}

export function SyncChip({
  sync,
  onClick,
  compact = false,
}: {
  sync: SyncStatus;
  onClick?: () => void;
  compact?: boolean;
}): React.ReactElement {
  const labels: Record<SyncStatus['state'], string> = {
    disconnected: '未连接',
    offline: '离线',
    syncing: '同步中',
    synced: '已同步',
    pending: '待同步',
    error: '同步异常',
  };
  const label = labels[sync.state];
  const pending = sync.state === 'pending' && sync.pending > 0 ? ` ${sync.pending}` : '';
  const content = (
    <>
      <span className={`sync-dot state-${sync.state}`} aria-hidden="true" />
      <span>
        {label}
        {pending}
      </span>
    </>
  );
  if (onClick) {
    return (
      <button
        type="button"
        className={`sync-chip ${compact ? 'compact' : ''}`}
        onClick={onClick}
        title={sync.lastError || '同步存档'}
      >
        {content}
      </button>
    );
  }
  return (
    <span className={`sync-chip ${compact ? 'compact' : ''}`} title={sync.lastError || '存档状态'}>
      {content}
    </span>
  );
}

function answerLabel(event: AnswerEvent): string {
  if (event.phase === 'retry') return '重测';
  if (event.phase === 'practice') return event.intent === 'extra-new' ? '加练巩固' : '练习';
  if (event.intent === 'plan-new') return '新词检测';
  if (event.intent === 'plan-review') return '复习';
  if (event.intent === 'extra-new') return '加练新词';
  if (event.intent === 'test') return '测试';
  return '练习';
}

function responseDisplay(event: AnswerEvent): string {
  if (event.selfAssessed) {
    return event.response || (event.grade ? GRADE_LABEL[event.grade] : '—');
  }
  return event.response || '—';
}

function localizedQuestionTypeLabel(type: QuestionType, language: BankLanguage): string {
  return language === 'ja' ? QUESTION_TYPE_LABEL_JA[type] : QUESTION_TYPE_LABEL[type];
}

export function WordDetailDialog({
  word,
  state,
  answers,
  role = 'self',
  language = 'en',
  onClose,
}: {
  word: Word;
  state?: WordState;
  answers: AnswerEvent[];
  role?: 'self' | 'admin';
  language?: BankLanguage;
  onClose: () => void;
}): React.ReactElement {
  const [expanded, setExpanded] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const ordered = answers.slice().sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const shown = expanded ? ordered : ordered.slice(0, 8);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal" role="dialog" aria-modal="true" aria-label={`${word.word} 词条详情`}>
        <div className="modal-head">
          <div>
            <div className="modal-kicker">
              {word.kind === 'word' ? '单词' : '短语'} · 序号 {word.order}
            </div>
            <h2 className="modal-word" lang={language === 'ja' ? 'ja' : 'en'}>{word.word}</h2>
            <div className="word-meta">
              <Phonetic value={word.phonetic} />
              {state ? <LevelBadge level={state.level} /> : null}
              {state?.activeWrong ? <span className="tag warning">错词</span> : null}
            </div>
          </div>
          <button
            ref={closeRef}
            type="button"
            className="icon-btn"
            aria-label="关闭"
            onClick={onClose}
          >
            <Icon name="close" />
          </button>
        </div>

        <div className="modal-body">
          <section className="detail-section">
            <h3>释义</h3>
            <Definition value={word.definition} />
            {word.forms && word.forms.length > 0 ? (
              <div className="forms">
                {word.forms.map((form) => (
                  <span key={form} className="tag">
                    {form}
                  </span>
                ))}
              </div>
            ) : null}
            {role === 'admin' && word.note ? (
              <p className="audit-note">审核备注：{word.note}</p>
            ) : null}
          </section>

          <section className="detail-section">
            <h3>当前状态</h3>
            {state ? (
              <dl className="state-grid">
                <div>
                  <dt>到期</dt>
                  <dd>
                    {state.introduced
                      ? state.dueAt
                        ? formatDateTime(state.dueAt)
                        : '—'
                      : '尚未学习'}
                  </dd>
                </div>
                <div>
                  <dt>上次作答</dt>
                  <dd>{state.lastReviewAt ? formatDateTime(state.lastReviewAt) : '—'}</dd>
                </div>
                <div>
                  <dt>有效复习</dt>
                  <dd>{state.effectiveReviews.length} 次</dd>
                </div>
                <div>
                  <dt>预计保留</dt>
                  <dd>
                    {state.retrievability !== null && state.retrievability !== undefined
                      ? `${Math.round(state.retrievability * 100)}%（模型估计）`
                      : '—'}
                  </dd>
                </div>
                <div>
                  <dt>独立正确</dt>
                  <dd>{state.independentCorrectCount} 次</dd>
                </div>
                <div>
                  <dt>{language === 'ja' ? '书写正确日期' : '拼写正确日期'}</dt>
                  <dd>{state.spellingCorrectDates.length} 天</dd>
                </div>
              </dl>
            ) : (
              <p className="muted">暂无状态信息。</p>
            )}
          </section>

          <section className="detail-section">
            <h3>作答记录</h3>
            {ordered.length === 0 ? (
              <p className="muted">还没有作答记录。</p>
            ) : (
              <>
                <ol className="answer-timeline">
                  {shown.map((event) => (
                    <li key={event.id} className={`timeline-item ${event.correct ? 'ok' : 'bad'}`}>
                      <div className="timeline-top">
                        <span className="timeline-status">
                          <span aria-hidden="true">{event.correct ? '✓' : '×'}</span>
                          {event.correct ? '正确' : '错误'}
                        </span>
                        <span className="muted small">
                          {answerLabel(event)} · {localizedQuestionTypeLabel(event.questionType, language)} ·{' '}
                          {formatDateTime(event.at)}
                        </span>
                      </div>
                      <div className="timeline-q">
                        {event.question.prompt}
                      </div>
                      <div className="timeline-a">
                        你的作答：{responseDisplay(event)}
                        {!event.correct ? (
                          <>
                            <br />
                            正确答案：{event.question.answer}
                          </>
                        ) : null}
                      </div>
                      <div className="timeline-tags">
                        {event.hintUsed ? <span className="tag">使用提示</span> : null}
                        {event.selfAssessed ? <span className="tag">自评</span> : null}
                        {event.effective ? <span className="tag">有效调度</span> : null}
                        {event.evidence ? <span className="tag">证据</span> : null}
                        {event.retryOf ? <span className="tag">纠错重答</span> : null}
                      </div>
                    </li>
                  ))}
                </ol>
                {ordered.length > 8 ? (
                  <button
                    type="button"
                    className="btn btn-ghost btn-small"
                    onClick={() => setExpanded((value) => !value)}
                  >
                    {expanded ? '收起记录' : `查看全部 ${ordered.length} 条`}
                  </button>
                ) : null}
              </>
            )}
          </section>

          {role === 'admin' ? (
            <p className="audit-note">
              来源：PDF 第 {word.sourceSeq} 行；原编号 {word.sourceNo}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function Spinner({ label = '加载中' }: { label?: string }): React.ReactElement {
  return (
    <span className="spinner-wrap" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

export function EmptyState({
  title,
  children,
}: {
  title: string;
  children?: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="empty-state">
      <div className="empty-mark" aria-hidden="true">
        <Icon name="book" size={26} />
      </div>
      <h3>{title}</h3>
      {children}
    </div>
  );
}

export { GRADE_LABEL, LEVEL_LABEL, QUESTION_TYPE_LABEL };
