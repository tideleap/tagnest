import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { AutoOrganizeOptions, AutoOrganizeReport } from '@shared/types';
import { api } from '@/lib/api';
import { toast } from '@/components/ui/Toast';
import { keys } from '@/hooks/queries/keys';

/**
 * Auto-Organize v3 — one-click deterministic clean-up & browser-ready folders.
 * Zero model dependency: works even when no AI provider is configured.
 */
export function useAutoOrganize() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (opts?: AutoOrganizeOptions) =>
      api.post<{ ok: boolean; report: AutoOrganizeReport }>('/organize/auto', opts ?? {}),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: keys.bookmarksRoot });
      void qc.invalidateQueries({ queryKey: keys.tags });
      void qc.invalidateQueries({ queryKey: keys.stats });
      void qc.invalidateQueries({ queryKey: keys.aiOverview });
      // Placements/tags moved: the category views read these two feeds.
      void qc.invalidateQueries({ queryKey: keys.categoryTree });
      void qc.invalidateQueries({ queryKey: keys.categoryWriteback });
      void qc.invalidateQueries({ queryKey: keys.aiSuggestionsRoot });
      toast.success(
        '自动整理完成',
        `分类 ${res.report.classified} 条 · 其他 ${res.report.otherCount} 条 · 合并重复 ${res.report.duplicatesMerged} 条 · 未分类 ${res.report.uncategorized}`,
      );
    },
    onError: (e: Error) => toast.error('自动整理失败', e.message),
  });
}
