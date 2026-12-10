'use client';
import { useApp } from './context';
import { Empty, PageTitle, cx } from './ui';
import { AuditSettings, CheckpointSettings, RoleSettings, SystemSettings, UserSettings } from './settings-admin';
import { HistorySettings } from './settings-history';
import { TargetSettings } from './settings-target';

type Tab = 'target' | 'history' | 'checkpoint' | 'users' | 'roles' | 'audit' | 'system';

export function SettingsPage() {
  const app = useApp();
  // Settings belong to the Master account alone; the database refuses everyone else too.
  if (!app.isMaster) return <Empty>Settings hanya bisa dibuka oleh akun Master.</Empty>;
  const tabs: [Tab, string][] = [['target', 'Target tahunan'], ['history', 'Import data'], ['checkpoint', 'Checkpoint'], ['users', 'Pengguna'], ['roles', 'Hak akses'], ['audit', 'Log perubahan'], ['system', 'Sistem']];
  const tab = tabs.some(([t]) => t === app.params.tab) ? (app.params.tab as Tab) : 'target';
  return (
    <div className="min-w-0 space-y-5">
      <PageTitle title="Settings" subtitle={tabs.find(([t]) => t === tab)![1]} />
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[13rem_minmax(0,1fr)]">
        {/* Wrapping pills on small screens, a section list beside the content on wide ones. */}
        <nav aria-label="Bagian pengaturan" className="flex flex-wrap gap-1 rounded-xl border border-line bg-card p-1.5 lg:sticky lg:top-6 lg:flex-col">
          {tabs.map(([t, label]) => (
            <button key={t} type="button" aria-current={t === tab ? 'page' : undefined} onClick={() => app.go('settings', { tab: t })}
              className={cx('min-h-10 whitespace-nowrap rounded-lg px-3.5 text-left text-sm transition-colors', t === tab ? 'bg-forest font-medium text-white' : 'text-mute hover:bg-soft hover:text-ink active:bg-nonebg')}>
              {label}
            </button>
          ))}
        </nav>
        <div className="min-w-0">
          {tab === 'target' && <TargetSettings />}
          {tab === 'history' && <HistorySettings />}
          {tab === 'checkpoint' && <CheckpointSettings />}
          {tab === 'users' && <UserSettings />}
          {tab === 'roles' && <RoleSettings />}
          {tab === 'audit' && <AuditSettings />}
          {tab === 'system' && <SystemSettings />}
        </div>
      </div>
    </div>
  );
}
