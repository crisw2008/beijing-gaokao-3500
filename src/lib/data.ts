import { getBankDefinition, type BankId } from './banks';
import type { WordData } from './types';

export async function loadBankData(bankId: BankId): Promise<WordData> {
  const definition = getBankDefinition(bankId);
  const url = new URL(definition.file, document.baseURI).toString();
  const response = await fetch(url, { cache: 'no-cache' });
  if (!response.ok) {
    throw new Error(`${definition.label}词库加载失败（HTTP ${response.status}）。`);
  }
  const data = (await response.json()) as WordData;
  if (!data || !Array.isArray(data.words) || data.words.length === 0) {
    throw new Error(`${definition.label}词库数据为空或格式不正确。`);
  }
  return data;
}

/** Backwards-compatible helper for callers that only need the original gaokao bank. */
export async function loadWordData(): Promise<WordData> {
  return loadBankData('gaokao');
}

export function splitDefinition(definition: string): string[] {
  return definition
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}
