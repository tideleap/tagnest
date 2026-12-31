import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CategoryExportPanel } from './CategoryExportPanel';

const fetchDownload = vi.fn();
const saveBlobFile = vi.fn();
const importMutate = vi.fn();
const normalizeMutate = vi.fn();

vi.mock('@/lib/api', () => ({
  downloadBlob: (...args: unknown[]) => fetchDownload(...args),
}));

vi.mock('@/lib/category-export', () => ({
  buildCategoryExportFilename: (format: string) => `tagnest-categories-fallback.${format}`,
  saveBlobFile: (...args: unknown[]) => saveBlobFile(...args),
}));

vi.mock('@/hooks/queries/category', () => ({
  useCategoryWriteback: () => ({
    data: { pages: [{ items: [], total: 4 }] },
    isLoading: false,
    isFetching: false,
    isFetchingNextPage: false,
    hasNextPage: false,
  }),
  useImportCategories: () => ({ mutateAsync: importMutate, isPending: false }),
  useNormalizeCategories: () => ({ mutateAsync: normalizeMutate, isPending: false }),
}));

function jsonFile(name: string, content: string): File {
  const file = new File([content], name, { type: 'application/json' });
  Object.defineProperty(file, 'text', { value: () => Promise.resolve(content) });
  return file;
}

describe('CategoryExportPanel', () => {
  beforeEach(() => {
    fetchDownload.mockReset();
    saveBlobFile.mockReset();
    importMutate.mockReset();
    normalizeMutate.mockReset();
  });

  it('renders the scheme explanation and current categorized count', () => {
    render(<CategoryExportPanel />);
    expect(screen.getByRole('heading', { name: /分类导出、导入与整理/ })).toBeInTheDocument();
    expect(screen.getByText(/分类固定为两级：领域 › 站点/)).toBeInTheDocument();
    expect(screen.getByText(/当前已分类 4 条/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /下载书签 HTML/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /下载结构化 JSON/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /导入分类文件/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /整理旧分类为两级/ })).toBeInTheDocument();
  });

  it('downloads the browser HTML export from the server', async () => {
    const user = userEvent.setup();
    const blob = new Blob(['<html />'], { type: 'text/html' });
    fetchDownload.mockResolvedValue({ blob, filename: 'tagnest-categories-2026-12-31.html' });
    render(<CategoryExportPanel />);

    await user.click(screen.getByRole('button', { name: /下载书签 HTML/ }));
    await waitFor(() => expect(saveBlobFile).toHaveBeenCalledWith(blob, 'tagnest-categories-2026-12-31.html'));
    expect(fetchDownload).toHaveBeenCalledWith('/category/export?format=html');
  });

  it('downloads the structured JSON export and falls back to a generated filename', async () => {
    const user = userEvent.setup();
    const blob = new Blob(['{}'], { type: 'application/json' });
    fetchDownload.mockResolvedValue({ blob, filename: null });
    render(<CategoryExportPanel />);

    await user.click(screen.getByRole('button', { name: /下载结构化 JSON/ }));
    await waitFor(() =>
      expect(saveBlobFile).toHaveBeenCalledWith(blob, 'tagnest-categories-fallback.json'),
    );
    expect(fetchDownload).toHaveBeenCalledWith('/category/export?format=json');
  });

  it('shows an inline error when the export request fails', async () => {
    const user = userEvent.setup();
    fetchDownload.mockRejectedValue(new Error('导出失败（500）'));
    render(<CategoryExportPanel />);

    await user.click(screen.getByRole('button', { name: /下载书签 HTML/ }));
    expect(await screen.findByText('导出失败（500）')).toBeInTheDocument();
    expect(saveBlobFile).not.toHaveBeenCalled();
  });

  it('imports a chosen file and renders the result summary', async () => {
    importMutate.mockResolvedValue({
      source: 'tagnest-json',
      total: 3,
      invalid: 0,
      duplicates: 0,
      matched: 2,
      imported: 2,
      unchanged: 0,
      uncategorized: 1,
      unmatched: 1,
      unmatchedSamples: ['https://unknown.example/a'],
      foldersCreated: 3,
      reparented: 0,
    });
    render(<CategoryExportPanel />);

    const input = screen.getByLabelText('选择要导入的分类文件');
    const content = '{"bookmarks":[]}';
    fireEvent.change(input, { target: { files: [jsonFile('tagnest-categories.json', content)] } });

    await waitFor(() =>
      expect(importMutate).toHaveBeenCalledWith({
        content,
        filename: 'tagnest-categories.json',
      }),
    );
    expect(await screen.findByText('导入完成')).toBeInTheDocument();
    const summary = screen.getByRole('status');
    expect(summary.textContent).toContain('写入 2 条');
    expect(summary.textContent).toContain('未匹配 1 条');
    expect(summary.textContent).toContain('新建文件夹 3 个');
    expect(summary.textContent).toContain('https://unknown.example/a');
  });

  it('shows the import error inline when the server rejects the file', async () => {
    importMutate.mockRejectedValue(new Error('文件中没有可导入的书签'));
    render(<CategoryExportPanel />);

    const input = screen.getByLabelText('选择要导入的分类文件');
    fireEvent.change(input, { target: { files: [jsonFile('empty.json', '{}')] } });

    expect(await screen.findByText('文件中没有可导入的书签')).toBeInTheDocument();
    expect(screen.queryByText('导入完成')).not.toBeInTheDocument();
  });

  it('runs the legacy-path normalisation and renders its result', async () => {
    const user = userEvent.setup();
    normalizeMutate.mockResolvedValue({
      scanned: 12,
      updated: 5,
      unchanged: 7,
      foldersCreated: 2,
      reparented: 4,
    });
    render(<CategoryExportPanel />);

    await user.click(screen.getByRole('button', { name: /整理旧分类为两级/ }));
    await waitFor(() => expect(normalizeMutate).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('整理完成')).toBeInTheDocument();
    expect(screen.getByRole('status').textContent).toContain('检查 12 条已分类书签，更新 5 条');
  });
});
