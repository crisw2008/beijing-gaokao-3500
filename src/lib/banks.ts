import { STORAGE_KEYS } from './constants';

export type BankId = 'gaokao' | 'cet4' | 'jlpt-n5n4';
export type BankLanguage = 'en' | 'ja';

export interface BankDefinition {
  id: BankId;
  /** 管理员词库选择器里的短标签 */
  label: string;
  /** 顶部品牌位置的简短词库名 */
  shortLabel: string;
  /** public 目录下的数据文件名 */
  file: string;
  language: BankLanguage;
  /** 是否出现在管理员自己的学习词库选择器里 */
  adminSelectable: boolean;
}

export const BANK_DEFINITIONS: BankDefinition[] = [
  {
    id: 'gaokao',
    label: '高考英语',
    shortLabel: '高考英语词汇',
    file: 'data/words.json',
    language: 'en',
    adminSelectable: false,
  },
  {
    id: 'cet4',
    label: 'CET-4 英语',
    shortLabel: 'CET-4 英语词汇',
    file: 'data/cet4.json',
    language: 'en',
    adminSelectable: true,
  },
  {
    id: 'jlpt-n5n4',
    label: '日语 N5–N4',
    shortLabel: '日语 N5–N4 词汇',
    file: 'data/jlpt-n5n4.json',
    language: 'ja',
    adminSelectable: true,
  },
];

export const GAOKAO_BANK_ID: BankId = 'gaokao';
export const ADMIN_BANKS: BankDefinition[] = BANK_DEFINITIONS.filter((bank) => bank.adminSelectable);
export const ADMIN_BANK_IDS: BankId[] = ADMIN_BANKS.map((bank) => bank.id);
export const DEFAULT_ADMIN_BANK_ID: BankId = 'cet4';

export function getBankDefinition(bankId: BankId): BankDefinition {
  const found = BANK_DEFINITIONS.find((bank) => bank.id === bankId);
  if (!found) throw new Error(`未知词库：${bankId}`);
  return found;
}

/** 管理员本机上的“当前学习词库”选择。各词库的学习数据仍分别存档。 */
export function loadAdminBankChoice(): BankId {
  try {
    const stored = localStorage.getItem(STORAGE_KEYS.adminBank);
    if (stored && ADMIN_BANK_IDS.includes(stored as BankId)) return stored as BankId;
  } catch {
    // localStorage unavailable in some test contexts
  }
  return DEFAULT_ADMIN_BANK_ID;
}

export function saveAdminBankChoice(bankId: BankId): void {
  try {
    localStorage.setItem(STORAGE_KEYS.adminBank, bankId);
  } catch {
    // ignore storage failures
  }
}
