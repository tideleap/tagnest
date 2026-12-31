// src/components/organize/CategoryExportPanel.tsx
//
// Transfer panel for the scheme v2 category tree (领域 › 站点, max depth 2).
//
// Three capabilities, all backed by the same server-side transfer layer the
// extension / API clients use (functions/_lib/category-transfer.ts):
//
//   1. Export — `GET /api/category/export?format=html|json`.
//        - HTML: Netscape Bookmark File Format, importable in every browser
//          without the TagNest extension (书签栏 › 会话文件夹 › 领域 › 站点 › 书签).
//        - JSON: the structured `CategoryExportDocument` (folder tree + flat
//          bookmark list with canonical two-level `categoryPath`).
//      Every live, non-private bookmark is included; uncategorized ones go to
//      the 「未分类」 bucket so nothing is dropped.
//
//   2. Import — `POST /api/category/import { content, filename }`.
//      Accepts the HTML or JSON export above (or any generic JSON / HTML / CSV
//      bookmark file with folder paths). Entries are matched to the user's own
//      bookmarks by URL; unmatched entries are reported, never deleted, and a
//      repeated import is a no-op.
//
//   3. Normalize — `POST /api/category/normalize`.
//      One-shot repair for pre-v2 placements: collapses legacy >2-level paths
//      onto 领域 › 站点 in place.
//
// What this is not:
//   - not a live sync (re-export after a categorize run);
//   - not an undo path for the browser-native import.

import { useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { Download, ExternalLink, FileJson, FolderTree, Upload } from 'lucide-react';
import type { CategoryImportResult, CategoryNormalizeResult } from '@shared/types';
import { Button } from '@/components/ui';
import {
  useCategoryWriteback,
  useImportCategories,
  useNormalizeCategories,
} from '@/hooks/queries/category';
import { downloadBlob as fetchBlob } from '@/lib/api';
import { buildCategoryExportFilename, saveBlobFile } from '@/lib/category-export';

/** Mirrors MAX_CATEGORY_IMPORT_CHARS on the server (client-side early check). */
const MAX_IMPORT_CHARS = 8 * 1024 * 1024;

/**
 * Renders the "export / import / normalize categories" panel. Only meaningful
 * in the categorize track; mount conditionally in OrganizePage.
 */
export function CategoryExportPanel() {
  const writeback = useCategoryWriteback();
  const importCategories = useImportCategories();
  const normalizeCategories = useNormalizeCategories();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [busy, setBusy] = useState<'html' | 'json' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [importResult, setImportResult] = useState<CategoryImportResult | null>(null);
  const [normalizeResult, setNormalizeResult] = useState<CategoryNormalizeResult | null>(null);

  const onDownload = async (format: 'html' | 'json') => {
    setError(null);
    setBusy(format);
    try {
      const { blob, filename } = await fetchBlob(`/category/export?format=${format}`);
      saveBlobFile(blob, filename ?? buildCategoryExportFilename(format));
    } catch (e) {
      setError(e instanceof Error ? e.message : '导出失败，请稍后重试');
    } finally {
      setBusy(null);
    }
  };

  const onPickFile = () => {
    setError(null);
    const input = fileInputRef.current;
    if (!input) return;
    input.value = '';
    input.click();
  };

  const onFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setError(null);
    setImportResult(null);
    try {
      const content = await file.text();
      if (content.length > MAX_IMPORT_CHARS) {
        setError('分类文件过大，请控制在 8MB 以内');
        return;
      }
      const result = await importCategories.mutateAsync({ content, filename: file.name });
      setImportResult(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : '导入失败，请稍后重试');
    }
  };

  const onNormalize = async () => {
    setError(null);
    setNormalizeResult(null);
    try {
      const result = await normalizeCategories.mutateAsync();
      setNormalizeResult(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : '整理失败，请稍后重试');
    }
  };

  const totalRows = writeback.data?.pages?.[0]?.total ?? 0;
  const exporting = busy !== null;

  return (
    <section className="spotlight glass-raised flex flex-col gap-3 rounded-xl border border-line p-5 shadow-raised">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <FolderTree size={17} className="shrink-0 text-brand-accent" aria-hidden />
          <h2 className="font-display text-panel font-semibold tracking-tight text-ink">
            分类导出、导入与整理
          </h2>
        </div>
      </div>

      <p className="text-xs leading-relaxed text-ink-soft">
        分类固定为两级：领域 › 站点（13 个领域，站点由网址自动识别）。可以导出标准书签 HTML 或结构化 JSON，也可以把之前导出的文件再导入回来，按网址匹配书签并恢复分类。
        {totalRows > 0 ? `当前已分类 ${totalRows} 条。` : ''}
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="primary"
          iconLeft={<Download size={15} />}
          onClick={() => void onDownload('html')}
          disabled={exporting}
        >
          {busy === 'html' ? '正在生成…' : '下载书签 HTML'}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          iconLeft={<FileJson size={15} />}
          onClick={() => void onDownload('json')}
          disabled={exporting}
        >
          {busy === 'json' ? '正在生成…' : '下载结构化 JSON'}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          iconLeft={<Upload size={15} />}
          onClick={onPickFile}
          disabled={importCategories.isPending}
        >
          {importCategories.isPending ? '正在导入…' : '导入分类文件'}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          iconLeft={<FolderTree size={15} />}
          onClick={() => void onNormalize()}
          disabled={normalizeCategories.isPending}
        >
          {normalizeCategories.isPending ? '正在整理…' : '整理旧分类为两级'}
        </Button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,.html,.htm,.csv,application/json,text/html,text/csv"
          className="sr-only"
          aria-label="选择要导入的分类文件"
          tabIndex={-1}
          onChange={(e) => void onFileChange(e)}
        />
      </div>

      {importResult && (
        <div
          role="status"
          className="rounded-lg border border-line bg-surface px-3 py-2.5 text-xs leading-relaxed text-ink-soft"
        >
          <p className="font-medium text-ink">导入完成</p>
          <p className="mt-1">
            识别 {importResult.total} 条（无效 {importResult.invalid} · 重复{' '}
            {importResult.duplicates}），匹配 {importResult.matched} 条：写入 {importResult.imported}{' '}
            条，保持不变 {importResult.unchanged} 条；未匹配 {importResult.unmatched} 条，无分类{' '}
            {importResult.uncategorized} 条；新建文件夹 {importResult.foldersCreated} 个。
          </p>
          {importResult.imported === 0 && importResult.unmatched > 0 && (
            <p className="mt-1 text-ink-muted">
              未匹配的网址不在当前书签库中，已跳过，不会删除任何书签。
            </p>
          )}
          {importResult.unmatchedSamples.length > 0 && (
            <p
              className="mt-1 truncate font-mono text-2xs text-ink-muted"
              title={importResult.unmatchedSamples.join('\n')}
            >
              未匹配示例：{importResult.unmatchedSamples.slice(0, 3).join('、')}
            </p>
          )}
        </div>
      )}

      {normalizeResult && (
        <div
          role="status"
          className="rounded-lg border border-line bg-surface px-3 py-2.5 text-xs leading-relaxed text-ink-soft"
        >
          <p className="font-medium text-ink">整理完成</p>
          <p className="mt-1">
            检查 {normalizeResult.scanned} 条已分类书签，更新 {normalizeResult.updated} 条，新建文件夹{' '}
            {normalizeResult.foldersCreated} 个。
          </p>
        </div>
      )}

      <ol className="flex flex-col gap-1.5 text-2xs leading-relaxed text-ink-muted">
        <li>
          <span className="mr-1 font-mono text-ink-soft">1.</span>
          点击「下载书签 HTML」得到{' '}
          <code className="rounded-xs bg-sunken px-1 py-px text-2xs">tagnest-categories-*.html</code>
        </li>
        <li>
          <span className="mr-1 font-mono text-ink-soft">2.</span>
          打开 <code className="rounded-xs bg-sunken px-1 py-px text-2xs">chrome://bookmarks/</code>
          （或 Edge / Firefox 同等入口）→ 右上角{' '}
          <span className="font-medium text-ink-soft">⋮</span> →{' '}
          <span className="font-medium text-ink-soft">导入书签</span> → 选刚下载的 HTML
        </li>
        <li>
          <span className="mr-1 font-mono text-ink-soft">3.</span>
          导入会落到「其他书签」根；从那里把{' '}
          <span className="font-medium text-ink-soft">书签栏 › 会话文件夹</span>{' '}
          整体拖到「书签栏」即可，或只保留需要的领域子文件夹
        </li>
      </ol>

      <p className="flex items-center gap-1.5 text-2xs text-ink-muted">
        <ExternalLink size={11} aria-hidden />
        提示：每次导出的书签 HTML 都带一个独立的会话文件夹，重复导入只增加新会话；再导入回
        TagNest 时会自动忽略「书签栏」与旧会话文件夹，只取领域和站点两级。
      </p>

      {error && (
        <p className="rounded-md bg-critical-soft px-3 py-2 text-xs text-critical-ink">{error}</p>
      )}
    </section>
  );
}
