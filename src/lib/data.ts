import type { WordData } from './types';

export async function loadWordData(): Promise<WordData> {
  const url = new URL('data/words.json', document.baseURI).toString();
  const response = await fetch(url, { cache: 'no-cache' });
  if (!response.ok) {
    throw new Error(`词库加载失败（HTTP ${response.status}）。`);
  }
  const data = (await response.json()) as WordData;
  if (!data || !Array.isArray(data.words) || data.words.length === 0) {
    throw new Error('词库数据为空或格式不正确。');
  }
  return data;
}

export function splitDefinition(definition: string): string[] {
  return definition
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}
