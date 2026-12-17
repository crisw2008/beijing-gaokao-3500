import React, { useMemo, useState } from 'react';
import type { BankLanguage } from '../lib/banks';
import type { StoreSnapshot } from '../lib/profileStore';
import type { Word, WordMeta, WordState } from '../lib/types';
import { EmptyState, Icon, LevelBadge, Phonetic, WordDetailDialog } from '../ui/shared';

type Filter = 'all' | 'wrong';

const PAGE_SIZE = 50;

function matchWord(word: Word, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const haystack = [
    word.word,
    word.answer,
    ...word.aliases,
    word.definition,
    ...(word.forms || []),
  ]
    .join(' ')
    .toLowerCase();
  return haystack.includes(q);
}

export function LibraryPage({
  snapshot,
  meta,
  language,
}: {
  snapshot: StoreSnapshot;
  meta: WordMeta;
  language: BankLanguage;
}): React.ReactElement {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const derived = snapshot.derived;
  const states = derived?.wordStates;

  const allWords = useMemo(
    () =>
      snapshot.wordById.values
        ? [...snapshot.wordById.values()].sort((a, b) =>
            a.word.localeCompare(b.word, language === 'ja' ? 'ja' : 'en'),
          )
        : [],
    [snapshot.wordById, language],
  );

  const wrongCount = useMemo(() => {
    if (!states) return 0;
    let count = 0;
    for (const word of allWords) {
      if (states.get(word.id)?.activeWrong) count += 1;
    }
    return count;
  }, [allWords, states]);

  const results = useMemo(() => {
    return allWords.filter((word) => {
      const state = states?.get(word.id);
      if (filter === 'wrong' && !state?.activeWrong) return false;
      return matchWord(word, query);
    });
  }, [allWords, filter, query, states]);

  const selectedWord = selectedId ? snapshot.wordById.get(selectedId) : undefined;
  const selectedState = selectedWord ? states?.get(selectedWord.id) : undefined;
  const selectedAnswers = selectedState?.answers ?? [];
  const visible = results.slice(0, limit);

  return (
    <main className="page library-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">词库</p>
          <h1>全部词条</h1>
          <p className="page-sub">
            {meta.title} · 共 {meta.count.toLocaleString('zh-CN')} 条
          </p>
        </div>
      </header>

      <section className="library-controls">
        <div className="search-field">
          <Icon name="search" size={18} />
          <input
            className="search-input"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setLimit(PAGE_SIZE);
            }}
            type="search"
            placeholder="搜索词条、读音或释义"
            aria-label="搜索词库"
          />
          {query ? (
            <button
              type="button"
              className="icon-btn small"
              aria-label="清空搜索"
              onClick={() => {
                setQuery('');
                setLimit(PAGE_SIZE);
              }}
            >
              <Icon name="close" size={16} />
            </button>
          ) : null}
        </div>
        <div className="segmented library-tabs" role="tablist" aria-label="词库筛选">
          <button
            type="button"
            role="tab"
            aria-selected={filter === 'all'}
            className={filter === 'all' ? 'active' : ''}
            onClick={() => {
              setFilter('all');
              setLimit(PAGE_SIZE);
            }}
          >
            全部 <span>{meta.count}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filter === 'wrong'}
            className={filter === 'wrong' ? 'active' : ''}
            onClick={() => {
              setFilter('wrong');
              setLimit(PAGE_SIZE);
            }}
          >
            错词本 <span>{wrongCount}</span>
          </button>
        </div>
      </section>

      <div className="list-summary">
        <span>
          {query ? `搜索「${query.trim()}」` : filter === 'wrong' ? '当前错词' : '全部词条'}
          {' · '}
          {results.length.toLocaleString('zh-CN')} 条
        </span>
        {filter === 'wrong' ? (
          <span className="muted small">最近一次仍未恢复的词会留在这里。</span>
        ) : null}
      </div>

      {visible.length === 0 ? (
        <EmptyState
          title={filter === 'wrong' && !query ? '目前没有错词' : '没有找到匹配的词条'}
        >
          <p className="muted">
            {filter === 'wrong' && !query
              ? '答错的词会进入错词本，连续独立答对后会恢复。'
              : '换一个关键词，或者切回「全部」再看看。'}
          </p>
        </EmptyState>
      ) : (
        <ul className="word-list">
          {visible.map((word) => {
            const state: WordState | undefined = states?.get(word.id);
            const definitionText = word.definition.replace(/\n/g, ' · ');
            return (
              <li key={word.id}>
                <button
                  type="button"
                  className="word-row"
                  onClick={() => setSelectedId(word.id)}
                >
                  <span className="word-row-main">
                    <span className="word-row-title">
                      <span className="word-row-word" lang={language === 'ja' ? 'ja' : 'en'}>
                        {word.word}
                      </span>
                      {state ? <LevelBadge level={state.level} /> : null}
                      {state?.activeWrong ? <span className="tag warning">错词</span> : null}
                    </span>
                    <span className="word-row-meta">
                      <Phonetic value={word.phonetic} />
                      <span className="word-kind">{word.kind === 'phrase' ? '短语' : '单词'}</span>
                      {state?.introduced ? (
                        <span>已学 {state.effectiveReviews.length} 次</span>
                      ) : (
                        <span>未学习</span>
                      )}
                    </span>
                    <span className="word-row-definition">{definitionText}</span>
                  </span>
                  <span className="word-row-side" aria-hidden="true">
                    <Icon name="chevron-right" size={18} />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {results.length > visible.length ? (
        <div className="load-more">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setLimit((value) => value + PAGE_SIZE)}
          >
            显示更多（剩余 {(results.length - visible.length).toLocaleString('zh-CN')} 条）
          </button>
        </div>
      ) : null}

      {selectedWord ? (
        <WordDetailDialog
          word={selectedWord}
          state={selectedState}
          answers={selectedAnswers}
          role="self"
          language={language}
          onClose={() => setSelectedId(null)}
        />
      ) : null}
    </main>
  );
}
