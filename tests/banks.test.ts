import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  ADMIN_BANK_IDS,
  ADMIN_BANKS,
  BANK_DEFINITIONS,
  DEFAULT_ADMIN_BANK_ID,
  GAOKAO_BANK_ID,
  getBankDefinition,
} from '../src/lib/banks';
import type { WordData } from '../src/lib/types';

function loadBank(fileName: string): WordData {
  return JSON.parse(
    readFileSync(fileURLToPath(new URL(`../public/data/${fileName}`, import.meta.url)), 'utf8'),
  ) as WordData;
}

const cet4 = loadBank('cet4.json');
const jlpt = loadBank('jlpt-n5n4.json');

function expectValidBank(data: WordData): void {
  expect(data.words).toHaveLength(data.meta.count);
  expect(data.meta.counts.words + data.meta.counts.phrases).toBe(data.words.length);
  expect(data.words.filter((w) => w.kind === 'word')).toHaveLength(data.meta.counts.words);
  expect(data.words.filter((w) => w.kind === 'phrase')).toHaveLength(data.meta.counts.phrases);
  expectsUniqueIdsAndOrder(data);
}

function expectsUniqueIdsAndOrder(data: WordData): void {
  const ids = new Set<string>();
  const orders = new Set<number>();
  for (const word of data.words) {
    expect(word.id).toMatch(/^[a-z0-9-]+$/);
    expect(ids.has(word.id)).toBe(false);
    ids.add(word.id);
    expect(word.answer.trim().length).toBeGreaterThan(0);
    expect(word.definition.trim().length).toBeGreaterThan(0);
    expect(word.definition).toMatch(/[\u4e00-\u9fff]/);
    expect(Array.isArray(word.aliases)).toBe(true);
    expect(Number.isInteger(word.order)).toBe(true);
    expect(orders.has(word.order)).toBe(false);
    orders.add(word.order);
    expect(word.kind === 'word').toBe(word.spellable);
  }
  expect(Math.min(...orders)).toBe(1);
  expect(Math.max(...orders)).toBe(data.words.length);
  expect(orders.size).toBe(data.words.length);
}

describe('管理员 CET-4 词库', () => {
  it('数量、元数据和基本结构完整', () => {
    expectValidBank(cet4);
    expect(cet4.meta.title).toBe('大学英语四级词汇');
    expect(cet4.meta.source.rawRows).toBe(6190);
    expect(cet4.meta.counts).toEqual({ words: 6105, phrases: 5, spellable: 6105 });
    for (const word of cet4.words) {
      expect(word.id).toMatch(/^cet4-[0-9a-f]{12}$/);
      expect(typeof word.caseSensitive).toBe('boolean');
    }
  });

  it('保留大小写同形词和官方短语，并修正高风险词条', () => {
    const byWord = new Map(cet4.words.map((word) => [word.word, word]));
    expect(byWord.has('China')).toBe(false);
    expect(byWord.get('china')?.definition).toContain('瓷器');
    expect(byWord.get('china')?.definition).not.toContain('中国');
    expect(byWord.get('March')?.definition).toContain('3月');
    expect(byWord.get('March')?.caseSensitive).toBe(true);
    expect(byWord.get('march')?.definition).toContain('游行');
    expect(byWord.get('march')?.caseSensitive).toBe(false);
    expect(byWord.get('May')?.definition).toContain('5月');
    expect(byWord.get('May')?.caseSensitive).toBe(true);
    expect(byWord.get('may')?.caseSensitive).toBe(false);
    expect(byWord.get('Olympic')?.definition).toContain('奥林匹克的');
    expect(byWord.get('Olympics')?.definition).toContain('奥林匹克运动会');
    expect(byWord.get('gray')?.definition).toContain('灰色的');
    expect(byWord.get('résumé')?.aliases).toContain('resume');
    expect(byWord.get('a')?.aliases).toContain('an');
    expect(byWord.get('Celsius')?.aliases).toContain('celsius');
    expect(byWord.get('Celsius')?.caseSensitive).toBe(false);
    expect(byWord.get('Internet')?.aliases).toContain('internet');
    expect(byWord.get('baby boomer')?.kind).toBe('phrase');
    expect(byWord.get('according to')?.kind).toBe('phrase');
  });

  it('只恢复真实拼写变体，不把独立词条伪装成另一词条的拼写', () => {
    for (const word of cet4.words) {
      for (const alias of word.aliases) {
        expect(alias).not.toMatch(/[()\[\]{}/]/);
      }
    }
    const primaries = new Set(cet4.words.map((word) => word.word));
    const overlaps = cet4.words.flatMap((word) =>
      word.aliases.filter((alias) => primaries.has(alias)).map((alias) => `${word.word}->${alias}`),
    );
    expect(overlaps).toEqual(['résumé->resume']);
  });
});

describe('管理员日语 N5–N4 词库', () => {
  it('数量、分级、词条结构和学习顺序完整', () => {
    expectValidBank(jlpt);
    expect(jlpt.meta.title).toBe('日语 N5–N4 词汇');
    expect(jlpt.meta.counts).toEqual({ words: 1303, phrases: 0, spellable: 1303 });
    expect(jlpt.words.filter((w) => w.note === 'JLPT N5')).toHaveLength(673);
    expect(jlpt.words.filter((w) => w.note === 'JLPT N4')).toHaveLength(629);
    expect(jlpt.words.filter((w) => w.note === 'JLPT N5/N4')).toHaveLength(1);
    for (const word of jlpt.words) {
      expect(word.id).toMatch(/^jlpt-[0-9a-f]+$/);
      expect(word.kind).toBe('word');
      expect(word.spellable).toBe(true);
      expect(word.caseSensitive).toBe(false);
      expect(word.definition).toMatch(/^【[^】]+】/);
      expect(word.note).toMatch(/^JLPT N[54](\/N4)?$/);
    }
  });

  it('同音误配已修正，异读词保留读音，动词使用辞书形', () => {
    const byAnswer = (answer: string) => jlpt.words.filter((word) => word.answer === answer);
    const soap = jlpt.words.find((word) => word.word === 'せっけん');
    expect(soap?.definition).toContain('肥皂');
    expect(soap?.aliases).toContain('石鹸');

    const scold = jlpt.words.find((word) => word.word === '叱る');
    expect(scold?.phonetic).toBe('しかる');
    expect(scold?.definition).toContain('批评');
    expect(scold?.definition).not.toContain('然る');

    const kudasai = jlpt.words.find((word) => word.word === 'ください');
    expect(kudasai?.definition.startsWith('【成句】')).toBe(true);

    const tomorrow = jlpt.words.find((word) => word.word === '明日');
    expect(tomorrow?.phonetic).toContain('あした');
    expect(tomorrow?.phonetic).toContain('あす');
    expect(tomorrow?.note).toBe('JLPT N5/N4');

    const openAku = jlpt.words.find((word) => word.word === '開く（あく）');
    const openHiraku = jlpt.words.find((word) => word.word === '開く（ひらく）');
    expect(openAku?.answer).toBe('開く');
    expect(openHiraku?.answer).toBe('開く');
    expect(openAku?.phonetic).toBe('あく');
    expect(openHiraku?.phonetic).toBe('ひらく');

    const verbs = jlpt.words.filter((word) => /^【[^】]*動/.test(word.definition));
    expect(verbs.length).toBeGreaterThan(200);
    for (const verb of verbs) {
      expect(verb.answer).not.toMatch(/(ます|ました|ません|ませんでした|でしょう|ください|なさい)$/);
      expect(byAnswer(verb.answer).length).toBeGreaterThan(0);
    }
  });
});

describe('词库注册表', () => {
  it('只把 CET-4 和日语作为管理员可切换词库', () => {
    expect(BANK_DEFINITIONS.map((bank) => bank.id)).toEqual([
      'gaokao',
      'cet4',
      'jlpt-n5n4',
    ]);
    expect(GAOKAO_BANK_ID).toBe('gaokao');
    expect(ADMIN_BANK_IDS).toEqual(['cet4', 'jlpt-n5n4']);
    expect(ADMIN_BANKS.map((bank) => bank.id)).toEqual(ADMIN_BANK_IDS);
    expect(DEFAULT_ADMIN_BANK_ID).toBe('cet4');
    expect(getBankDefinition('gaokao').file).toBe('data/words.json');
    expect(getBankDefinition('cet4').file).toBe('data/cet4.json');
    expect(getBankDefinition('jlpt-n5n4').file).toBe('data/jlpt-n5n4.json');
    expect(getBankDefinition('jlpt-n5n4').language).toBe('ja');
  });
});
