import type { Grade, LearningSettings, MasteryLevel, QuestionType, SchedulerSnapshot } from './types';

export const APP_NAME = '词轴';
export const APP_VERSION = '0.7.0';

export const DEFAULT_OWNER = 'crisw2008';
export const DEFAULT_ADMIN_REPO = 'beijing-gaokao-3500-save-admin';
export const DEFAULT_LEARNER_REPO = 'beijing-gaokao-3500-save-learner';

export const STORAGE_KEYS = {
  connection: 'cizhou:connection:v1',
  theme: 'cizhou:theme:v1',
  deviceAdmin: 'cizhou:device:admin:v1',
  deviceLearner: 'cizhou:device:learner:v1',
  learnerNotice: 'cizhou:learner-notice:v1',
  adminBank: 'cizhou:admin-bank:v1',
} as const;

export const ADMIN_REPO_ROLE = 'admin';
export const LEARNER_REPO_ROLE = 'learner';

export const FSRS_ENGINE = 'ts-fsrs' as const;
export const FSRS_PACKAGE_VERSION = '6.0.1';
export const FSRS_MODEL = 'FSRS-6' as const;
export const FSRS_MAX_INTERVAL = 36500;
export const TS_FSRS_VERSION = '6.0.1';

export const SCHEDULER_SNAPSHOT: SchedulerSnapshot = {
  engine: FSRS_ENGINE,
  packageVersion: FSRS_PACKAGE_VERSION,
  model: FSRS_MODEL,
  desiredRetention: 0.9,
  enableShortTerm: false,
  enableFuzz: false,
  maximumInterval: FSRS_MAX_INTERVAL,
};

export const NEW_WORDS_PER_GROUP = 5;

export const SETTING_LIMITS = {
  dailyNewTarget: { min: 15, max: 80, step: 1 },
  desiredRetention: { min: 0.75, max: 0.97, step: 0.01 },
  reviewLimit: { min: 0, max: 200, step: 5 },
} as const;

export const PLAN_RETRY_GAP = 3;

/** 掌握度规则：所有阈值都在这里，便于复核与测试。 */
export const MASTERY_RULES = {
  l1: '建立有效学习记录（首次学习/复习）',
  l2: {
    requiredActiveRecallRounds: 1,
    requiredQualityCorrectRounds: 2,
    description: '至少一次无提示主动回忆正确，且在不同轮次中累计至少两次独立正确',
  },
  l3: {
    requiredCorrectDays: 2,
    requiredSpellingDays: 2,
    description: '跨两日以上有独立正确记录，并在至少两个不同日期独立拼写正确',
  },
  l4: {
    requiredCorrectDays: 4,
    requiredCorrectWeeks: 2,
    requiredSpanDays: 14,
    requiredActiveRecallDays: 2,
    requiredSpellingDays: 2,
    requiredQualityCorrectRounds: 6,
    description: '跨两周以上、至少四个不同日期独立正确，包含主动回忆与独立拼写',
  },
  reset: '最近一次证据性作答为 Again（遗忘）后，L2 以上条件须重新累计；等级随之降级。',
} as const;

export const QUESTION_TYPE_LABEL: Record<QuestionType, string> = {
  'en-zh-choice': '英译中选择',
  'zh-en-choice': '中译英选择',
  recall: '主动回忆释义',
  spelling: '独立拼写',
  cloze: '语境填空',
  confusable: '易混词辨析',
};

export const QUESTION_TYPE_LABEL_JA: Record<QuestionType, string> = {
  'en-zh-choice': '假名辨义选择',
  'zh-en-choice': '看义选读音',
  recall: '假名回忆释义',
  spelling: '独立书写',
  cloze: '语境填空',
  confusable: '易混词辨析',
};

export const GRADE_LABEL: Record<Grade, string> = {
  1: '忘了',
  2: '吃力',
  3: '记得',
  4: '很熟',
};

export const LEVEL_LABEL: Record<MasteryLevel, string> = {
  0: '未学习',
  1: '初识',
  2: '熟悉',
  3: '掌握',
  4: '稳固',
};

export const DEFAULT_PLAN_DATE_LABEL = '今日';

/** 新词目标校验 */
export function sanitizeSettings(patch: Partial<LearningSettings>): Partial<LearningSettings> {
  const out: Partial<LearningSettings> = {};
  if (typeof patch.dailyNewTarget === 'number' && Number.isFinite(patch.dailyNewTarget)) {
    out.dailyNewTarget = Math.max(
      SETTING_LIMITS.dailyNewTarget.min,
      Math.min(SETTING_LIMITS.dailyNewTarget.max, Math.round(patch.dailyNewTarget)),
    );
  }
  if (typeof patch.desiredRetention === 'number' && Number.isFinite(patch.desiredRetention)) {
    out.desiredRetention = Math.max(
      SETTING_LIMITS.desiredRetention.min,
      Math.min(SETTING_LIMITS.desiredRetention.max, Math.round(patch.desiredRetention * 100) / 100),
    );
  }
  if (typeof patch.reviewLimit === 'number' && Number.isFinite(patch.reviewLimit)) {
    out.reviewLimit = Math.max(
      SETTING_LIMITS.reviewLimit.min,
      Math.min(SETTING_LIMITS.reviewLimit.max, Math.round(patch.reviewLimit)),
    );
  }
  return out;
}

export const LS_KEYS = {
  wordsVersion: 'cizhou:words-version:v1',
};
