import type { AiSettings } from '@shared/types';

/**
 * Live readiness diagnostic for the model track.
 *
 * Mirrors `functions/_lib/ai/config.ts#isModelReady` field for field. That
 * parity is the whole point: the backend used to gate additionally on an
 * `enabled` column this check knew nothing about, and since nothing ever set
 * that column to 1, the UI reported "ready" for a feature that was
 * unreachable. `enabled` is now derived from exactly these fields, so the two
 * cannot drift apart again.
 *
 * Returns the reasons the model is NOT usable; an empty list means it is.
 * Note this describes the *model* only — without a model, a job run still
 * produces domain-derived fallback tags for every bookmark, so the organiser
 * is never fully dead; it is just less accurate.
 *
 * Kept as a pure function so the UI logic is unit-testable.
 */
export interface AiReadinessInput {
  provider: AiSettings['provider'];
  /** true once a key has been stored server-side. */
  hasApiKey: boolean;
  /** true if the caller currently has a not-yet-saved key in the form. */
  tempKeyPresent?: boolean;
  model: string | null;
  autoTag: boolean;
  autoSummarize: boolean;
}

/**
 * Provider + key + model only — mirrors `isModelConfigured`.
 *
 * Explicit batch actions (AI 整理 page) need exactly these three; the
 * per-save automation toggles are NOT part of this check. Used by the settings
 * banner so a user who configured a key but left both toggles off is not told
 * "模型未接入" when manual organising actually works.
 */
export function modelConfigMissing(
  input: Pick<AiReadinessInput, 'provider' | 'hasApiKey' | 'tempKeyPresent' | 'model'>,
): string[] {
  const missing: string[] = [];
  if (input.provider === 'none') missing.push('未选择服务商');
  if (!input.hasApiKey && !input.tempKeyPresent) missing.push('未配置 API Key');
  if (!input.model || !input.model.trim()) missing.push('未填写模型名称');
  return missing;
}

export function aiReadiness(input: AiReadinessInput): string[] {
  const missing = modelConfigMissing(input);
  if (!input.autoTag && !input.autoSummarize) missing.push('自动摘要/自动打标签均未开启');
  return missing;
}
