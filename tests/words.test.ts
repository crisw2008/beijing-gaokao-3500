import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { WordData } from '../src/lib/types';

const data = JSON.parse(
  readFileSync(fileURLToPath(new URL('../public/data/words.json', import.meta.url)), 'utf8'),
) as WordData;

describe('审核后的词库数据', () => {
  it('词库数量与元数据一致', () => {
    expect(data.words).toHaveLength(4206);
    expect(data.meta.count).toBe(4206);
    expect(data.words.filter((w) => w.kind === 'word')).toHaveLength(3761);
    expect(data.words.filter((w) => w.kind === 'phrase')).toHaveLength(445);
    expect(data.words.filter((w) => w.spellable)).toHaveLength(3761);
    expect(data.meta.counts).toEqual({ words: 3761, phrases: 445, spellable: 3761 });
    expect(data.meta.source.rawRows).toBe(4223);
  });

  it('每个词条都有唯一 id、有效顺序、非空释义和完整答案', () => {
    const ids = new Set<string>();
    const orders = new Set<number>();
    for (const word of data.words) {
      expect(word.id).toMatch(/^[mp]\d+[a-z]?$/);
      expect(ids.has(word.id)).toBe(false);
      ids.add(word.id);
      expect(Number.isInteger(word.order)).toBe(true);
      expect(orders.has(word.order)).toBe(false);
      orders.add(word.order);
      expect(word.answer.trim().length).toBeGreaterThan(0);
      expect(word.definition.trim().length).toBeGreaterThan(0);
      expect(Array.isArray(word.aliases)).toBe(true);
      expect(typeof word.caseSensitive).toBe('boolean');
      expect(word.kind === 'word').toBe(word.spellable);
    }
    expect(ids.size).toBe(data.words.length);
    expect(Math.min(...orders)).toBe(1);
    expect(Math.max(...orders)).toBe(data.words.length);
    expect(orders.size).toBe(data.words.length);
  });

  it('学习顺序不是字母顺序，且关键人工勘误确实写入数据', () => {
    const byOrder = [...data.words].sort((a, b) => a.order - b.order);
    const firstTen = byOrder.slice(0, 10).map((w) => w.word);
    expect(firstTen[0]).toBe('spiritual');
    expect(firstTen).not.toEqual([...firstTen].sort());

    const byWord = new Map(data.words.map((w) => [w.word, w]));
    expect(byWord.get('cafe')?.aliases).toContain('café');
    expect(byWord.get('anchor')?.definition).toContain('锚');
    expect(byWord.get('cancer')?.definition).toContain('癌');
    expect(byWord.get('AD')?.caseSensitive).toBe(true);
    expect(byWord.get('AD')?.phonetic).toBe('ˌeɪ ˈdiː');
    expect(byWord.get('according to')?.definition).toContain('prep.');
  });
});
