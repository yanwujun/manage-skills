import { useEffect, useState, type ReactNode } from 'react';
import {
  Alert,
  Box,
  Button,
  ButtonGroup,
  IconButton,
  LinearProgress,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Snackbar,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import ArrowDropDownOutlined from '@mui/icons-material/ArrowDropDownOutlined';
import BackupOutlined from '@mui/icons-material/BackupOutlined';
import BrightnessAutoOutlined from '@mui/icons-material/BrightnessAutoOutlined';
import CloudDownloadOutlined from '@mui/icons-material/CloudDownloadOutlined';
import CompareArrowsOutlined from '@mui/icons-material/CompareArrowsOutlined';
import ContentCopyOutlined from '@mui/icons-material/ContentCopyOutlined';
import DarkModeOutlined from '@mui/icons-material/DarkModeOutlined';
import DashboardOutlined from '@mui/icons-material/DashboardOutlined';
import DifferenceOutlined from '@mui/icons-material/DifferenceOutlined';
import ExpandLessOutlined from '@mui/icons-material/ExpandLessOutlined';
import ExpandMoreOutlined from '@mui/icons-material/ExpandMoreOutlined';
import FactCheckOutlined from '@mui/icons-material/FactCheckOutlined';
import HubOutlined from '@mui/icons-material/HubOutlined';
import InsightsOutlined from '@mui/icons-material/InsightsOutlined';
import Inventory2Outlined from '@mui/icons-material/Inventory2Outlined';
import LightModeOutlined from '@mui/icons-material/LightModeOutlined';
import PsychologyOutlined from '@mui/icons-material/PsychologyOutlined';
import SettingsOutlined from '@mui/icons-material/SettingsOutlined';
import SmartToyOutlined from '@mui/icons-material/SmartToyOutlined';
import SyncOutlined from '@mui/icons-material/SyncOutlined';
import TerminalOutlined from '@mui/icons-material/TerminalOutlined';
import WebhookOutlined from '@mui/icons-material/WebhookOutlined';
import {
  countReadOnlyResources,
  type ReadOnlyResourceKind,
  type SkillRecord,
  type TranslationEntry,
} from '@manage-skills/core';
import { useDataStore, useUiStore, VIEW_LABELS, type ViewKey } from './store';
import { appPaths, readTextFile } from './api/fs';
import { scanSkills, type ScanProgress } from './api/scan';
import { scanAndSaveIndex, scanReadOnlyResourcesSafely } from './api/adapter';
import { PageHeader } from './components/PageHeader';
import { formatFullDateTime, formatShortDateTime } from './lib/format';
import { SkillList } from './features/catalog/SkillList';
import { ReadOnlyView } from './features/catalog/ReadOnlyView';
import { SkillCompareView } from './features/compare/SkillCompareView';
import { SimilarView } from './features/similar/SimilarView';
import { InsightsView } from './features/insights/InsightsView';
import { SyncView } from './features/sync/SyncView';
import { buildSyncQueue } from './features/sync/queue';
import { SettingsView } from './features/settings/SettingsView';
import { SourceReviewView } from './features/sources/SourceReviewView';
import { pullDueSources } from './features/sources/service';
import { loadSharedPrefs, startSharedPrefsAutoSave } from './features/settings/prefs-sync';
import {
  loadAuditSuppressionsPrefs,
  startAuditSuppressionsAutoSave,
} from './features/settings/audit-suppressions-sync';
import { OverviewView } from './features/overview/OverviewView';
import { AuditView } from './features/audit/AuditView';
import { BackupView } from './features/backup/BackupView';
import { HubDiffView } from './features/hub-diff/HubDiffView';
import { useAppTheme } from './theme/ThemeProvider';
import type { ThemePreference } from './theme/mode';
import appIcon from './assets/app-icon.svg';

const NAV_GROUPS: Array<{ title: string; views: Array<{ key: ViewKey; icon: ReactNode }> }> = [
  {
    title: '资源',
    views: [
      { key: 'skills', icon: <Inventory2Outlined fontSize="small" /> },
      { key: 'commands', icon: <TerminalOutlined fontSize="small" /> },
      { key: 'memory', icon: <PsychologyOutlined fontSize="small" /> },
      { key: 'mcp', icon: <HubOutlined fontSize="small" /> },
      { key: 'hooks', icon: <WebhookOutlined fontSize="small" /> },
      { key: 'subagents', icon: <SmartToyOutlined fontSize="small" /> },
    ],
  },
  {
    title: '治理',
    views: [
      { key: 'audit', icon: <FactCheckOutlined fontSize="small" /> },
      { key: 'conflicts', icon: <CompareArrowsOutlined fontSize="small" /> },
      { key: 'similar', icon: <ContentCopyOutlined fontSize="small" /> },
      { key: 'insights', icon: <InsightsOutlined fontSize="small" /> },
      { key: 'diff', icon: <DifferenceOutlined fontSize="small" /> },
      { key: 'sources', icon: <CloudDownloadOutlined fontSize="small" /> },
      { key: 'sync', icon: <SyncOutlined fontSize="small" /> },
    ],
  },
  {
    title: '系统',
    views: [
      { key: 'backup', icon: <BackupOutlined fontSize="small" /> },
      { key: 'settings', icon: <SettingsOutlined fontSize="small" /> },
    ],
  },
];

const THEME_CYCLE: ThemePreference[] = ['system', 'light', 'dark'];

function nextThemePreference(current: ThemePreference): ThemePreference {
  const index = THEME_CYCLE.indexOf(current);
  return THEME_CYCLE[(index + 1) % THEME_CYCLE.length]!;
}

const READ_ONLY_VIEWS: ReadOnlyResourceKind[] = ['commands', 'memory', 'mcp', 'hooks', 'subagents'];

function isReadOnlyView(view: ViewKey): view is ReadOnlyResourceKind {
  return (READ_ONLY_VIEWS as ViewKey[]).includes(view);
}

export default function App() {
  const { preference, resolved, setPreference } = useAppTheme();
  const view = useUiStore((state) => state.view);
  const setView = useUiStore((state) => state.setView);
  const selections = useUiStore((state) => state.selections);
  const archiveTargets = useUiStore((state) => state.archiveTargets);
  const skills = useDataStore((state) => state.skills);
  const setSkills = useDataStore((state) => state.setSkills);
  const setTranslations = useDataStore((state) => state.setTranslations);
  const readOnlyResources = useDataStore((state) => state.readOnlyResources);
  const setReadOnlyResources = useDataStore((state) => state.setReadOnlyResources);

  const [loading, setLoading] = useState(true);
  const [generatedAt, setGeneratedAt] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [scan, setScan] = useState<ScanProgress | null>(null);
  const [refreshMenu, setRefreshMenu] = useState<HTMLElement | null>(null);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  const refreshResources = async (): Promise<void> => {
    try {
      setReadOnlyResources(await scanReadOnlyResourcesSafely());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const load = async (): Promise<void> => {
    setLoading(true);
    setError('');
    try {
      const paths = await appPaths();
      let next: SkillRecord[] = [];
      let generated = '';
      try {
        const text = await readTextFile(paths.index);
        const index = JSON.parse(text) as { skills?: SkillRecord[]; generatedAt?: string };
        next = index.skills ?? [];
        generated = index.generatedAt ?? '';
      } catch {
        // 索引不存在：首次使用
      }
      let translations: Record<string, TranslationEntry> = {};
      try {
        const text = await readTextFile(
          `${paths.manageSkillsDir.replace(/[\\/]+$/, '')}/translations.json`,
        );
        const data = JSON.parse(text) as { entries?: Record<string, TranslationEntry> };
        translations = data.entries ?? {};
      } catch {
        // 译文文件不存在：全部显示原文
      }
      setSkills(next);
      setTranslations(translations);
      setGeneratedAt(generated);
      await refreshResources();
      try {
        await loadSharedPrefs();
      } catch (err) {
        useUiStore.getState().setPrefsError(err instanceof Error ? err.message : String(err));
      }
      await loadAuditSuppressionsPrefs();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    // 先挂载自动写回，再载入偏好：载入只会 hydrate 而不会产生多余写入
    const stopAutoSave = startSharedPrefsAutoSave();
    const stopSuppressionsAutoSave = startAuditSuppressionsAutoSave();
    void load();
    return () => {
      stopAutoSave();
      stopSuppressionsAutoSave();
    };
  }, []);

  useEffect(() => {
    document.title = `${VIEW_LABELS[view]} · manage-skills`;
  }, [view]);

  useEffect(() => {
    // 启动时检查到期源，并在运行期间每小时复查；后台执行不阻塞浏览
    const run = (): void => {
      void pullDueSources(false)
        .then((outcomes) => {
          if (outcomes.some((item) => item.updated)) void load();
        })
        .catch(() => undefined);
    };
    const timer = window.setTimeout(run, 3000);
    const interval = window.setInterval(run, 60 * 60 * 1000);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(interval);
    };
  }, []);

  const onScan = async (): Promise<void> => {
    setScan({ scanned: 0, found: 0, done: false });
    setMessage('');
    setError('');
    try {
      const found = await scanSkills((progress) => setScan(progress));
      const result = await scanAndSaveIndex();
      setSkills(result.skills);
      await refreshResources();
      setMessage(`扫描完成：发现 ${found} 个 SKILL.md，索引已更新（${result.skills.length} 条）`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setScan((current) => (current ? { ...current, done: true } : null));
    }
  };

  const rescanAfterRestore = async (): Promise<void> => {
    try {
      const result = await scanAndSaveIndex();
      setSkills(result.skills);
      await refreshResources();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const resourceCounts = countReadOnlyResources(readOnlyResources);
  const counts: Partial<Record<ViewKey, number>> = {
    skills: skills.length,
    ...resourceCounts,
    // 角标 = 实际待执行条目数（与同步队列页一致），而不是选边数量
    sync: buildSyncQueue(skills, selections, archiveTargets).length,
    // 审计角标只统计无需额外计算就能得到的无效技能数
    audit: skills.filter((record) => record.status === 'invalid').length,
  };

  const themeLabel =
    preference === 'system' ? '跟随系统' : preference === 'dark' ? '深色' : '浅色';
  const themeIcon =
    preference === 'system' ? (
      <BrightnessAutoOutlined fontSize="small" />
    ) : preference === 'dark' ? (
      <DarkModeOutlined fontSize="small" />
    ) : (
      <LightModeOutlined fontSize="small" />
    );

  const notice = error
    ? { text: error, severity: 'error' as const }
    : message
      ? { text: message, severity: 'success' as const }
      : null;

  const closeNotice = (): void => {
    setError('');
    setMessage('');
  };

  const scanning = Boolean(scan && !scan.done);

  return (
    <Box sx={{ display: 'flex', height: '100vh' }}>
      <Box
        sx={{
          width: 'var(--msk-sidebar-width)',
          flex: 'none',
          display: 'flex',
          flexDirection: 'column',
          minHeight: 0,
          borderRight: 1,
          borderColor: 'divider',
        }}
      >
        <Stack direction="row" spacing={1} alignItems="center" sx={{ px: 2, py: 1.5 }}>
          <Box component="img" src={appIcon} alt="" sx={{ width: 26, height: 26, flex: 'none' }} />
          <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontWeight: 700, lineHeight: 1.2 }}>manage-skills</Typography>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', lineHeight: 1.2 }}>
              技能与资源盘点
            </Typography>
          </Box>
        </Stack>

        <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto', px: 1 }}>
          <List dense disablePadding sx={{ mb: 1 }}>
            <ListItemButton
              selected={view === 'overview'}
              onClick={() => setView('overview')}
              sx={{ borderRadius: 1 }}
            >
              <ListItemIcon sx={{ minWidth: 32 }}>
                <DashboardOutlined fontSize="small" />
              </ListItemIcon>
              <ListItemText primary={VIEW_LABELS.overview} />
            </ListItemButton>
          </List>

          {NAV_GROUPS.map((group) => {
            const collapsed = Boolean(collapsedGroups[group.title]);
            return (
              <Box key={group.title} sx={{ mb: 1 }}>
                <Stack
                  component="button"
                  type="button"
                  direction="row"
                  alignItems="center"
                  onClick={() =>
                    setCollapsedGroups((current) => ({
                      ...current,
                      [group.title]: !collapsed,
                    }))
                  }
                  sx={{
                    width: '100%',
                    border: 0,
                    background: 'none',
                    cursor: 'pointer',
                    px: 1,
                    pt: 1,
                    pb: 0.5,
                    color: 'text.secondary',
                    font: 'inherit',
                  }}
                >
                  <Typography component="span" sx={{ flex: 1, fontSize: 11, textAlign: 'left' }}>
                    {group.title}
                  </Typography>
                  {collapsed ? (
                    <ExpandMoreOutlined sx={{ fontSize: 16 }} />
                  ) : (
                    <ExpandLessOutlined sx={{ fontSize: 16 }} />
                  )}
                </Stack>
                {!collapsed && (
                  <List dense disablePadding>
                    {group.views.map((item) => {
                      const count = counts[item.key];
                      const tone = item.key === 'audit' && (count ?? 0) > 0 ? 'error' : 'default';
                      return (
                        <ListItemButton
                          key={item.key}
                          selected={view === item.key}
                          onClick={() => setView(item.key)}
                          sx={{
                            borderRadius: 1,
                            '&.Mui-selected .MuiListItemIcon-root': { color: 'primary.main' },
                          }}
                        >
                          <ListItemIcon sx={{ minWidth: 32 }}>{item.icon}</ListItemIcon>
                          <ListItemText primary={VIEW_LABELS[item.key]} />
                          {count !== undefined && (
                            <Box
                              sx={{
                                minWidth: 20,
                                height: 20,
                                px: 0.75,
                                borderRadius: 10,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                fontSize: 11,
                                fontWeight: 600,
                                bgcolor: tone === 'error' ? 'error.main' : 'action.selected',
                                color: tone === 'error' ? 'error.contrastText' : 'text.secondary',
                                opacity: count === 0 ? 0.55 : 1,
                              }}
                            >
                              {count}
                            </Box>
                          )}
                        </ListItemButton>
                      );
                    })}
                  </List>
                )}
              </Box>
            );
          })}
        </Box>

        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            borderTop: 1,
            borderColor: 'divider',
            px: 1,
            py: 0.5,
          }}
        >
          <Typography variant="caption" color="text.secondary">
            {themeLabel}
          </Typography>
          <Tooltip
            title={`主题：${themeLabel}${
              preference === 'system' ? `（当前${resolved === 'dark' ? '深色' : '浅色'}）` : ''
            }，点击切换`}
          >
            <IconButton
              size="small"
              aria-label="切换主题"
              onClick={() => setPreference(nextThemePreference(preference))}
            >
              {themeIcon}
            </IconButton>
          </Tooltip>
        </Box>
      </Box>

      <Box sx={{ flex: 1, p: 3, overflow: 'auto' }}>
        <PageHeader
          title={VIEW_LABELS[view]}
          subtitle={generatedAt ? `索引生成于 ${formatShortDateTime(generatedAt)}` : '尚未生成索引'}
          subtitleTitle={generatedAt ? formatFullDateTime(generatedAt) : undefined}
          actions={
            <>
              {view === 'overview' && (
                <Button size="small" variant="outlined" onClick={() => setView('audit')}>
                  查看审计
                </Button>
              )}
              <ButtonGroup size="small" variant="outlined">
                <Button
                  variant="contained"
                  disableElevation
                  onClick={() => void onScan()}
                  disabled={scanning}
                >
                  扫描刷新
                </Button>
                <Button
                  aria-label="更多刷新方式"
                  aria-haspopup="menu"
                  onClick={(event) => setRefreshMenu(event.currentTarget)}
                  sx={{ minWidth: 0, px: 0.5 }}
                >
                  <ArrowDropDownOutlined fontSize="small" />
                </Button>
              </ButtonGroup>
              <Menu
                anchorEl={refreshMenu}
                open={Boolean(refreshMenu)}
                onClose={() => setRefreshMenu(null)}
              >
                <MenuItem
                  disabled={loading}
                  onClick={() => {
                    setRefreshMenu(null);
                    setMessage('');
                    void load();
                  }}
                >
                  重新读取索引（不重扫磁盘）
                </MenuItem>
              </Menu>
            </>
          }
        />

        {loading && <LinearProgress sx={{ my: 2 }} />}
        {scan && !scan.done && (
          <Box sx={{ my: 2 }}>
            <LinearProgress variant="determinate" value={Math.min(100, scan.scanned)} />
            <Typography variant="caption" color="text.secondary">
              扫描中：{scan.scanned} 个目录 · 发现 {scan.found} 个技能
            </Typography>
          </Box>
        )}

        {view === 'overview' ? (
          <OverviewView
            queueCount={counts.sync ?? 0}
            loading={loading}
            onScan={() => void onScan()}
          />
        ) : view === 'skills' ? (
          <SkillList loading={loading} />
        ) : view === 'audit' ? (
          <AuditView />
        ) : view === 'conflicts' ? (
          <SkillCompareView />
        ) : view === 'similar' ? (
          <SimilarView />
        ) : view === 'insights' ? (
          <InsightsView />
        ) : view === 'diff' ? (
          <HubDiffView />
        ) : view === 'sources' ? (
          <SourceReviewView onIndexChanged={() => void load()} />
        ) : view === 'sync' ? (
          <SyncView />
        ) : view === 'backup' ? (
          <BackupView onIndexChanged={() => void rescanAfterRestore()} />
        ) : view === 'settings' ? (
          <SettingsView onIndexChanged={() => void load()} />
        ) : isReadOnlyView(view) ? (
          <ReadOnlyView kind={view} title={VIEW_LABELS[view]} />
        ) : null}

        <Snackbar
          open={Boolean(notice)}
          autoHideDuration={5000}
          onClose={closeNotice}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
        >
          <Alert severity={notice?.severity ?? 'info'} variant="filled" onClose={closeNotice}>
            {notice?.text}
          </Alert>
        </Snackbar>
      </Box>
    </Box>
  );
}