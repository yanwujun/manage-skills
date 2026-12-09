import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Divider,
  IconButton,
  LinearProgress,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import BackupOutlined from '@mui/icons-material/BackupOutlined';
import BrightnessAutoOutlined from '@mui/icons-material/BrightnessAutoOutlined';
import CloudDownloadOutlined from '@mui/icons-material/CloudDownloadOutlined';
import CompareArrowsOutlined from '@mui/icons-material/CompareArrowsOutlined';
import ContentCopyOutlined from '@mui/icons-material/ContentCopyOutlined';
import DarkModeOutlined from '@mui/icons-material/DarkModeOutlined';
import DashboardOutlined from '@mui/icons-material/DashboardOutlined';
import DifferenceOutlined from '@mui/icons-material/DifferenceOutlined';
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
import { open } from '@tauri-apps/plugin-dialog';
import {
  countReadOnlyResources,
  REGISTERED_ADAPTERS,
  parseSkillFile,
  type ReadOnlyResourceKind,
  type SkillRecord,
  type TranslationEntry,
} from '@manage-skills/core';
import { useDataStore, useUiStore, VIEW_LABELS, type ViewKey } from './store';
import { allowRoot, appPaths, listWslDistros, readTextFile, type WslDistro } from './api/fs';
import { scanSkills, type ScanProgress } from './api/scan';
import { scanAndSaveIndex, addDesktopScanRoot, scanReadOnlyResourcesSafely } from './api/adapter';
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

const SAMPLE = '---\nname: demo\ndescription: 解析样例\n---\n\n正文内容';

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
  const parsed = useMemo(() => parseSkillFile(SAMPLE), []);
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
  const [wsl, setWsl] = useState<WslDistro[]>([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [scan, setScan] = useState<ScanProgress | null>(null);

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
      setWsl(await listWslDistros());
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

  const onAddRoot = async (): Promise<void> => {
    const selected = await open({ directory: true, multiple: false });
    if (typeof selected === 'string') {
      try {
        await addDesktopScanRoot(selected);
        await allowRoot(selected);
        setMessage(`已授权扫描根：${selected}（可在「设置」中管理）`);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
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
        <Typography sx={{ px: 2, py: 1.5, fontWeight: 600 }}>manage-skills</Typography>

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

          {NAV_GROUPS.map((group) => (
            <Box key={group.title} sx={{ mb: 1 }}>
              <Typography sx={{ px: 1, pt: 1, pb: 0.5, fontSize: 11, color: 'text.secondary' }}>
                {group.title}
              </Typography>
              <List dense disablePadding>
                {group.views.map((item) => (
                  <ListItemButton
                    key={item.key}
                    selected={view === item.key}
                    onClick={() => setView(item.key)}
                    sx={{ borderRadius: 1 }}
                  >
                    <ListItemIcon sx={{ minWidth: 32 }}>{item.icon}</ListItemIcon>
                    <ListItemText primary={VIEW_LABELS[item.key]} />
                    {counts[item.key] !== undefined && (
                      <Typography variant="caption" color="text.secondary">
                        {counts[item.key]}
                      </Typography>
                    )}
                  </ListItemButton>
                ))}
              </List>
            </Box>
          ))}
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
        <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 1 }}>
          <Typography variant="h6">{VIEW_LABELS[view]}</Typography>
          <Typography variant="caption" color="text.secondary">
            {generatedAt ? `索引生成于 ${generatedAt}` : '尚未生成索引'}
          </Typography>
        </Stack>

        {loading && <LinearProgress sx={{ my: 2 }} />}
        {scan && !scan.done && (
          <Box sx={{ my: 2 }}>
            <LinearProgress variant="determinate" value={Math.min(100, scan.scanned)} />
            <Typography variant="caption" color="text.secondary">
              扫描中：{scan.scanned} 个目录 · 发现 {scan.found} 个技能
            </Typography>
          </Box>
        )}
        {error && <Alert severity="error" sx={{ my: 2 }}>{error}</Alert>}
        {message && <Alert severity="success" sx={{ my: 2 }}>{message}</Alert>}

        <Stack direction="row" spacing={1} sx={{ mb: 1.5, flexWrap: 'wrap' }}>
          {REGISTERED_ADAPTERS.map((id) => (
            <Chip key={id} label={id} size="small" variant="outlined" />
          ))}
          {wsl.length > 0 && (
            <Chip
              size="small"
              variant="outlined"
              label={`WSL: ${wsl.map((item) => `${item.name}${item.reachable ? '' : '(不可达)'}`).join(' ')}`}
            />
          )}
          <Chip size="small" variant="outlined" label={`样例解析 ${parsed.status}`} />
        </Stack>
        <Divider sx={{ mb: 2 }} />

        {view === 'overview' ? (
          <OverviewView
            generatedAt={generatedAt}
            queueCount={counts.sync ?? 0}
            loading={loading}
            scanning={Boolean(scan && !scan.done)}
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
          <BackupView />
        ) : view === 'settings' ? (
          <SettingsView onIndexChanged={() => void load()} />
        ) : isReadOnlyView(view) ? (
          <ReadOnlyView kind={view} title={VIEW_LABELS[view]} />
        ) : null}

        <Stack direction="row" spacing={1} sx={{ mt: 2 }}>
          <Button variant="outlined" size="small" onClick={() => void load()} disabled={loading}>
            重新读取索引
          </Button>
          <Button
            variant="contained"
            size="small"
            onClick={() => void onScan()}
            disabled={Boolean(scan && !scan.done)}
          >
            扫描刷新
          </Button>
          <Button variant="outlined" size="small" onClick={() => void onAddRoot()}>
            添加扫描根…
          </Button>
        </Stack>
      </Box>
    </Box>
  );
}
