import { useState } from 'react';
import { FolderCheck, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui';
import { useAutoOrganize } from '@/hooks/queries/autoOrganize';
import type { AutoOrganizeReport } from '@shared/types';

/**
 * Auto-Organize v3 control panel.
 *
 * The deterministic-first path is deliberately separated from the AI tracks:
 * users can clean up a messy browser import without a model key, and the
 * resulting primary-category placements feed both `sync-pull` and
 * `/api/category/tree?format=writeback` so the browser managed folder mirrors
 * the same shallow tree.
 */
export function AutoOrganizePanel() {
  const auto = useAutoOrganize();
  const [force, setForce] = useState(false);

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-brand-line p-5 shadow-raised glass-raised">
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex h-7 w-7 items-center justify-center rounded-md bg-brand-tint text-brand-ink">
          <FolderCheck size={15} aria-hidden />
        </span>
        <h3 className="font-display text-panel font-semibold tracking-tight text-ink">
          一键自动整理
        </h3>
        <span className="rounded-full bg-brand-soft px-2 py-0.5 text-2xs font-medium text-brand-ink">
          无需模型
        </span>
        <span className="ml-auto" />
        <label className="flex cursor-pointer items-center gap-1.5 text-2xs text-ink-muted">
          <input
            type="checkbox"
            checked={force}
            onChange={(e) => setForce(e.target.checked)}
            className="focus-ring rounded-xs border border-line"
          />
          覆盖手工浏览器分类
        </label>
        <Button
          variant="secondary"
          iconLeft={<Sparkles size={14} />}
          loading={auto.isPending}
          onClick={() => auto.mutate({ force })}
        >
          立即整理并同步
        </Button>
      </div>

      <p className="text-2xs leading-relaxed text-ink-muted">
        按「站点规则 → 主题关键词 → 域名线索 → 导入目录」确定性归类，自动合并移动版与标题重复书签，
        生成「领域 › 站点」两级浅层级与主题标签，并同步到浏览器书签分类。规则无更优结果时沿用原有分类，
        不会把书签降级到「其他」。
      </p>

      {auto.data?.report && <ReportSummary report={auto.data.report} />}
    </section>
  );
}

function ReportSummary({ report }: { report: AutoOrganizeReport }) {
  const cells: Array<{ label: string; value: string }> = [
    { label: '已分类', value: String(report.classified) },
    { label: '未分类', value: String(report.uncategorized) },
    { label: '其他', value: String(report.otherCount) },
    { label: '合并重复', value: String(report.duplicatesMerged) },
    { label: '新建文件夹', value: String(report.foldersCreated) },
    { label: '可同步', value: String(report.syncReady) },
  ];
  const notes: string[] = [];
  if (report.inheritedCount > 0) {
    notes.push(`${report.inheritedCount} 条通过同域站点继承脱离「其他」`);
  }
  if (report.keptExisting > 0) {
    notes.push(`${report.keptExisting} 条沿用原有分类（规则无更优结果，不会降级为其他）`);
  }
  if (report.foldersRemoved && report.foldersRemoved > 0) {
    notes.push(`清理了 ${report.foldersRemoved} 个空的自动分类文件夹`);
  }
  if (report.skippedProtected > 0) {
    notes.push(`${report.skippedProtected} 条位于手工浏览器文件夹，已保留；需要统一整理时勾选「覆盖手工浏览器分类」`);
  }
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-line bg-surface px-3 py-2">
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {cells.map((c) => (
          <div key={c.label} className="flex flex-col gap-0.5">
            <span className="text-2xs text-ink-muted">{c.label}</span>
            <span className="text-sm font-semibold tabular-nums text-ink">{c.value}</span>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-1 border-t border-line pt-2">
        {Object.entries(report.byDomain)
          .sort((a, b) => b[1] - a[1])
          .map(([domain, count]) => (
            <span
              key={domain}
              className="rounded-full bg-brand-soft px-2 py-0.5 text-2xs text-brand-ink"
            >
              {domain} {count}
            </span>
          ))}
      </div>
      {notes.length > 0 && (
        <ul className="flex flex-col gap-0.5 border-t border-line pt-2 text-2xs text-ink-muted">
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
