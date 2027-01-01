import { NavLink, useNavigate, useParams } from 'react-router-dom';
import {
  Camera,
  CreditCard,
  Database,
  DatabaseBackup,
  Info,
  KeyRound,
  Keyboard,
  ListChecks,
  Palette,
  Share2,
  Sparkles,
  Timer,
  User,
  Workflow,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { cx } from '@/lib/cx';
import { Select } from '@/components/ui';
import { PAGE_META } from '@/lib/pageMeta';
import { AccountSection } from './settings/AccountSection';
import { ApiKeysSection } from './settings/ApiKeysSection';
import { SharesSection } from './settings/SharesSection';
import { AppearanceSection } from './settings/AppearanceSection';
import { AiSection } from './settings/AiSection';
import { AutoClearSection } from './settings/AutoClearSection';
import { SnapshotsSection } from './settings/SnapshotsSection';
import { StorageSection } from './settings/StorageSection';
import { JobsSection } from './settings/JobsSection';
import { ShortcutsSection } from './settings/ShortcutsSection';
import { AboutSection } from './settings/AboutSection';
import { RulesSection } from './settings/RulesSection';
import { BackupSection } from './settings/BackupSection';
import { BillingSection } from './settings/BillingSection';

interface SettingsSection {
  id: string;
  label: string;
  icon: LucideIcon;
}

/**
 * The 13 settings panes grouped by the question the user is actually asking.
 * The old flat list forced people to scan 13 equal rows to find "快照" or
 * "备份"; the groups turn it into four short, scannable clusters. Route ids
 * (`/settings/:section`) are unchanged — only the navigation is reorganised.
 */
const SECTION_GROUPS: { id: string; label: string; items: SettingsSection[] }[] = [
  {
    id: 'account',
    label: '账户与安全',
    items: [
      { id: 'account', label: '账户', icon: User },
      { id: 'keys', label: '密钥', icon: KeyRound },
      { id: 'shares', label: '分享', icon: Share2 },
      { id: 'billing', label: '用量与订阅', icon: CreditCard },
    ],
  },
  {
    id: 'experience',
    label: '体验与 AI',
    items: [
      { id: 'appearance', label: '外观', icon: Palette },
      { id: 'ai', label: 'AI 助手', icon: Sparkles },
      { id: 'rules', label: '自动规则', icon: Workflow },
      { id: 'shortcuts', label: '快捷键', icon: Keyboard },
    ],
  },
  {
    id: 'data',
    label: '数据与存储',
    items: [
      { id: 'jobs', label: '任务', icon: ListChecks },
      { id: 'snapshots', label: '快照', icon: Camera },
      { id: 'storage', label: '存储', icon: Database },
      { id: 'autoclear', label: '自动清空', icon: Timer },
      { id: 'backup', label: '备份', icon: DatabaseBackup },
    ],
  },
  {
    id: 'about',
    label: '其他',
    items: [{ id: 'about', label: '关于', icon: Info }],
  },
];

const SECTIONS = SECTION_GROUPS.flatMap((g) => g.items);

type SectionId = (typeof SECTIONS)[number]['id'];

export function SettingsPage() {
  const { section } = useParams();
  const navigate = useNavigate();
  const active: SectionId = SECTIONS.some((s) => s.id === section)
    ? (section as SectionId)
    : 'account';

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6 lg:flex-row lg:gap-10">
      <div className="flex shrink-0 flex-col gap-4 lg:w-48">
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="atelier-eyebrow mb-2">{PAGE_META.settings.section}</p>
            <h1 className="atelier-display atelier-display--3 text-ink">{PAGE_META.settings.label}</h1>
          </div>
          <span aria-hidden className="atelier-index hidden pb-2 md:block">
            {PAGE_META.settings.index}
          </span>
        </div>

        {/* Phones: one picker instead of a 13-item horizontal scroller — the
            scroller hid most panes off-screen with no affordance. */}
        <Select
          aria-label="设置分区"
          value={active}
          onChange={(e) => navigate(`/settings/${e.target.value}`)}
          options={SECTIONS.map((s) => ({ value: s.id, label: s.label }))}
          containerClassName="lg:hidden"
        />

        <nav aria-label="设置分区" className="hidden lg:block">
          <ul className="flex flex-col gap-4">
            {SECTION_GROUPS.map((group) => (
              <li key={group.id}>
                <p className="nav-section mb-1 px-3">{group.label}</p>
                <ul className="flex flex-col gap-0.5">
                  {group.items.map(({ id, label, icon: Icon }) => (
                    <li key={id}>
                      <NavLink
                        to={`/settings/${id}`}
                        aria-current={active === id ? 'page' : undefined}
                        className={cx('nav-row h-9 px-3', active === id && 'is-active')}
                      >
                        <span className="nav-row__bar" aria-hidden />
                        <Icon size={16} aria-hidden className="nav-row__icon" />
                        {label}
                      </NavLink>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </nav>
      </div>

      <div className="min-w-0 flex-1">
        {active === 'account' && <AccountSection />}
        {active === 'keys' && <ApiKeysSection />}
        {active === 'shares' && <SharesSection />}
        {active === 'appearance' && <AppearanceSection />}
        {active === 'ai' && <AiSection />}
        {active === 'rules' && <RulesSection />}
        {active === 'billing' && <BillingSection />}
        {active === 'jobs' && <JobsSection />}
        {active === 'snapshots' && <SnapshotsSection />}
        {active === 'storage' && <StorageSection />}
        {active === 'autoclear' && <AutoClearSection />}
        {active === 'shortcuts' && <ShortcutsSection />}
        {active === 'about' && <AboutSection />}
        {active === 'backup' && <BackupSection />}
      </div>
    </div>
  );
}
