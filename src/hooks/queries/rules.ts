import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  RuleApplyResult,
  RuleDryRunResult,
  RuleRecord,
  RuleUndoResult,
} from '@shared/types';
import { api } from '@/lib/api';
import { toast } from '@/components/ui/Toast';
import { keys } from '@/hooks/queries/keys';

export function useRules() {
  return useQuery({
    queryKey: keys.rules,
    queryFn: () => api.get<{ rules: RuleRecord[] }>('/rules'),
  });
}

export function useCreateRule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (
      input: Pick<RuleRecord, 'name' | 'enabled' | 'priority' | 'condition' | 'action'>,
    ) => api.post<{ rule: RuleRecord }>('/rules', input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.rules });
      toast.success('规则已创建');
    },
    onError: (e: Error) => toast.error('创建失败', e.message),
  });
}

export function useUpdateRule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      ...patch
    }: {
      id: string;
      name?: string;
      enabled?: boolean;
      priority?: number;
      condition?: RuleRecord['condition'];
      action?: RuleRecord['action'];
    }) => api.patch<{ rule: RuleRecord }>(`/rules/${id}`, patch),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.rules });
      toast.success('规则已更新');
    },
    onError: (e: Error) => toast.error('更新失败', e.message),
  });
}

export function useDeleteRule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete<{ deleted: boolean }>(`/rules/${id}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.rules });
      toast.success('规则已删除');
    },
    onError: (e: Error) => toast.error('删除失败', e.message),
  });
}

export function useDryRunRule() {
  return useMutation({
    mutationFn: ({ id, limit }: { id: string; limit?: number }) =>
      api.post<RuleDryRunResult>(`/rules/${id}/dry-run`, limit ? { limit } : {}),
    onError: (e: Error) => toast.error('试运行失败', e.message),
  });
}

export function useApplyRule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, limit }: { id: string; limit?: number }) =>
      api.post<RuleApplyResult>(`/rules/${id}/apply`, limit ? { limit } : {}),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: keys.rules });
      void qc.invalidateQueries({ queryKey: keys.bookmarksRoot });
      void qc.invalidateQueries({ queryKey: keys.tags });
      toast.success('规则已应用', `扫描 ${res.scanned} 条 · 命中 ${res.matched} 条 · 实际改动 ${res.changed} 条`);
    },
    onError: (e: Error) => toast.error('应用失败', e.message),
  });
}

export function useUndoRuleRun() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, runId }: { id: string; runId?: string }) =>
      api.post<RuleUndoResult>(`/rules/${id}/undo`, runId ? { runId } : {}),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: keys.bookmarksRoot });
      void qc.invalidateQueries({ queryKey: keys.tags });
      toast.success('已撤销', `回退 ${res.reverted} 条记录`);
    },
    onError: (e: Error) => toast.error('撤销失败', e.message),
  });
}
