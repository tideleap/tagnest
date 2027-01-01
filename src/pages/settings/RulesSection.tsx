import { useState } from 'react';
import { FlaskConical, ListChecks, Play, RotateCcw, Trash2, Workflow } from 'lucide-react';
import type { RuleAction, RuleCondition, RuleConditionType, RuleDryRunResult, RuleRecord } from '@shared/types';
import { Badge, Button, Card, CardBody, CardHeader, Checkbox, EmptyState, Input, Select, Skeleton, Switch } from '@/components/ui';
import {
  useApplyRule,
  useCreateRule,
  useDeleteRule,
  useDryRunRule,
  useRules,
  useUndoRuleRun,
  useUpdateRule,
} from '@/hooks/queries/rules';
import { useCollections } from '@/hooks/queries/collections';

const CONDITION_OPTIONS = [
  { value: 'domain', label: '域名是' },
  { value: 'url_prefix', label: '网址前缀是' },
  { value: 'title_contains', label: '标题包含' },
  { value: 'has_tag', label: '已有标签' },
  { value: 'source', label: '来源是（仅新建时生效）' },
];

const SOURCE_OPTIONS = [
  { value: 'manual', label: '手动 / 扩展保存' },
  { value: 'import', label: '导入' },
  { value: 'sync', label: '浏览器同步' },
  { value: 'feed', label: 'RSS 订阅' },
];

const CONDITION_LABEL: Record<RuleConditionType, string> = {
  domain: '域名',
  url_prefix: '网址前缀',
  title_contains: '标题包含',
  has_tag: '已有标签',
  source: '来源',
};

function describeCondition(condition: RuleCondition): string {
  if (condition.type === 'source') {
    const opt = SOURCE_OPTIONS.find((o) => o.value === condition.value);
    return `来源是「${opt?.label ?? condition.value}」`;
  }
  return `${CONDITION_LABEL[condition.type]}「${condition.value}」`;
}

function describeAction(action: RuleAction): string[] {
  const parts: string[] = [];
  if (action.addTags?.length) parts.push(`加标签 ${action.addTags.join('、')}`);
  if (action.collectionId) parts.push('加入指定集合');
  if (action.archive) parts.push('移入归档');
  if (action.favorite) parts.push('标为收藏');
  return parts;
}

interface FormState {
  id: string | null;
  name: string;
  conditionType: RuleConditionType;
  conditionValue: string;
  tags: string;
  collectionId: string;
  archive: boolean;
  favorite: boolean;
  priority: number;
}

const EMPTY_FORM: FormState = {
  id: null,
  name: '',
  conditionType: 'domain',
  conditionValue: '',
  tags: '',
  collectionId: '',
  archive: false,
  favorite: false,
  priority: 100,
};

/**
 * FE-8 — automation rules. Deterministic "if … then …" transforms that run
 * server-side on every creation path (save / import / sync / RSS) before the
 * AI organise pass, and can be swept over the existing library with a
 * dry-run preview and an undo.
 */
export function RulesSection() {
  const rules = useRules();
  const collections = useCollections();
  const create = useCreateRule();
  const update = useUpdateRule();
  const remove = useDeleteRule();
  const toggle = useUpdateRule();
  const dryRun = useDryRunRule();
  const apply = useApplyRule();
  const undo = useUndoRuleRun();

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [showForm, setShowForm] = useState(false);
  const [dryResult, setDryResult] = useState<Record<string, RuleDryRunResult>>({});

  const collectionOptions = [
    { value: '', label: '（不加集合）' },
    ...(collections.data ?? []).map((c) => ({ value: c.id, label: c.name })),
  ];

  const startEdit = (rule: RuleRecord) => {
    setForm({
      id: rule.id,
      name: rule.name,
      conditionType: rule.condition.type,
      conditionValue: rule.condition.value,
      tags: (rule.action.addTags ?? []).join(', '),
      collectionId: rule.action.collectionId ?? '',
      archive: rule.action.archive === true,
      favorite: rule.action.favorite === true,
      priority: rule.priority,
    });
    setShowForm(true);
  };

  const reset = () => {
    setForm(EMPTY_FORM);
    setShowForm(false);
  };

  const submit = () => {
    const action: RuleAction = {
      addTags: form.tags
        .split(/[,，]/)
        .map((t) => t.trim())
        .filter(Boolean),
      collectionId: form.collectionId || null,
      archive: form.archive,
      favorite: form.favorite,
    };
    const payload = {
      name: form.name.trim() || '未命名规则',
      enabled: true,
      priority: form.priority,
      condition: { type: form.conditionType, value: form.conditionValue.trim() },
      action,
    };
    if (form.id) update.mutate({ id: form.id, ...payload }, { onSuccess: reset });
    else create.mutate(payload, { onSuccess: reset });
  };

  const savePending = create.isPending || update.isPending;
  const canSubmit = form.name.trim().length > 0 && form.conditionValue.trim().length > 0;

  return (
    <div className="flex flex-col gap-5">
      <Card>
        <CardHeader
          title={
            <span className="inline-flex items-center gap-1.5">
              <Workflow size={14} aria-hidden />自动规则
            </span>
          }
          hint="满足条件即自动执行，先于 AI 整理且不被其覆盖；支持试运行与撤销"
          action={
            <Button size="sm" variant="secondary" onClick={() => setShowForm((v) => !v)}>
              {showForm ? '收起表单' : '新建规则'}
            </Button>
          }
        />
        <CardBody className="flex flex-col gap-4">
          {showForm && (
            <div className="flex flex-col gap-3 rounded-lg border border-line bg-sunken-wash p-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  label="规则名称"
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="例如：GitHub 一律加 dev"
                />
                <Input
                  label="优先级（小者优先）"
                  type="number"
                  min={1}
                  max={1000}
                  value={form.priority}
                  onChange={(e) => setForm((f) => ({ ...f, priority: Number(e.target.value) || 100 }))}
                />
                <Select
                  label="当…"
                  options={CONDITION_OPTIONS}
                  value={form.conditionType}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, conditionType: e.target.value as RuleConditionType }))
                  }
                />
                {form.conditionType === 'source' ? (
                  <Select
                    label="来源"
                    options={SOURCE_OPTIONS}
                    value={form.conditionValue}
                    onChange={(e) => setForm((f) => ({ ...f, conditionValue: e.target.value }))}
                  />
                ) : (
                  <Input
                    label="条件值"
                    value={form.conditionValue}
                    onChange={(e) => setForm((f) => ({ ...f, conditionValue: e.target.value }))}
                    placeholder={form.conditionType === 'domain' ? 'github.com' : '字符串片段'}
                  />
                )}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  label="加标签（逗号分隔）"
                  value={form.tags}
                  onChange={(e) => setForm((f) => ({ ...f, tags: e.target.value }))}
                  placeholder="dev, 收藏夹"
                />
                <Select
                  label="加入集合"
                  options={collectionOptions}
                  value={form.collectionId}
                  onChange={(e) => setForm((f) => ({ ...f, collectionId: e.target.value }))}
                />
              </div>
              <div className="flex flex-wrap gap-4">
                <Checkbox
                  label="移入归档"
                  checked={form.archive}
                  onChange={(e) => setForm((f) => ({ ...f, archive: e.target.checked }))}
                />
                <Checkbox
                  label="标为收藏"
                  checked={form.favorite}
                  onChange={(e) => setForm((f) => ({ ...f, favorite: e.target.checked }))}
                />
              </div>
              <div className="flex gap-2">
                <Button size="sm" onClick={submit} loading={savePending} disabled={!canSubmit}>
                  {form.id ? '保存修改' : '创建规则'}
                </Button>
                <Button size="sm" variant="secondary" onClick={reset}>
                  取消
                </Button>
              </div>
            </div>
          )}

          {rules.isLoading ? (
            <Skeleton className="h-24" />
          ) : (rules.data?.rules ?? []).length === 0 ? (
            <EmptyState
              icon={<ListChecks size={20} aria-hidden />}
              title="还没有规则"
              description="用「如果…就…」把确定性的整理交给规则，AI 只处理剩下的部分。"
            />
          ) : (
            <ul className="flex flex-col gap-2">
              {(rules.data?.rules ?? []).map((rule) => {
                const dry = dryResult[rule.id];
                return (
                  <li key={rule.id} className="rounded-md border border-line bg-surface px-3 py-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={rule.enabled ? 'positive' : 'neutral'}>
                        {rule.enabled ? '启用' : '停用'}
                      </Badge>
                      <span className="text-sm font-medium text-ink">{rule.name}</span>
                      <span className="text-2xs text-ink-muted">#{rule.priority}</span>
                      <span className="ml-auto">
                        <Switch
                          checked={rule.enabled}
                          onChange={(next) => toggle.mutate({ id: rule.id, enabled: next })}
                          label={`${rule.enabled ? '停用' : '启用'}规则 ${rule.name}`}
                        />
                      </span>
                    </div>
                    <p className="mt-1 text-2xs leading-relaxed text-ink-soft">
                      当 {describeCondition(rule.condition)} →{' '}
                      {describeAction(rule.action).join('；') || '（无动作）'}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        iconLeft={<FlaskConical size={13} />}
                        loading={dryRun.isPending && dryRun.variables?.id === rule.id}
                        onClick={() =>
                          dryRun.mutate(
                            { id: rule.id, limit: 10 },
                            { onSuccess: (res) => setDryResult((prev) => ({ ...prev, [rule.id]: res })) },
                          )
                        }
                      >
                        试运行
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        iconLeft={<Play size={13} />}
                        loading={apply.isPending && apply.variables?.id === rule.id}
                        onClick={() => apply.mutate({ id: rule.id })}
                      >
                        应用到书签库
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        iconLeft={<RotateCcw size={13} />}
                        loading={undo.isPending && undo.variables?.id === rule.id}
                        onClick={() => undo.mutate({ id: rule.id })}
                      >
                        撤销上次运行
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => startEdit(rule)}>
                        编辑
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        iconLeft={<Trash2 size={13} />}
                        loading={remove.isPending && remove.variables === rule.id}
                        onClick={() => remove.mutate(rule.id)}
                      >
                        删除
                      </Button>
                    </div>
                    {dry && (
                      <div className="mt-2 rounded-md border border-line-soft bg-sunken px-3 py-2">
                        <p className="text-2xs text-ink-muted">
                          最近 {dry.scanned} 条中命中 {dry.matched.length} 条（示例，最多 10 条）：
                        </p>
                        <ul className="mt-1 flex flex-col gap-0.5">
                          {dry.matched.map((m) => (
                            <li key={m.id} className="truncate text-2xs text-ink-soft" title={m.url}>
                              {m.title || m.url}
                            </li>
                          ))}
                          {dry.matched.length === 0 && (
                            <li className="text-2xs text-positive-ink">最近的书签没有命中。</li>
                          )}
                        </ul>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
