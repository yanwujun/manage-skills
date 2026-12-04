import { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Divider,
  LinearProgress,
  List,
  ListItemButton,
  ListItemText,
  Stack,
  Typography,
} from '@mui/material';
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
import { scanAndSaveIndex, scanReadOnlyResourcesSafely } from './api/adapter';
import { SkillList } from './features/catalog/SkillList';
import { ReadOnlyView } from './features/catalog/ReadOnlyView';
import { SkillCompareView } from './features/compare/SkillCompareView';
import { SimilarView } from './features/similar/SimilarView';
import { SyncView } from './features/sync/SyncView';
import { buildSyncQueue } from './features/sync/queue';
import { SettingsView } from './features/settings/SettingsView';
import { SourceReviewView } from './features/sources/SourceReviewView';
import { pullDueSources } from './features/sources/service';
import { loadSharedPrefs, startSharedPrefsAutoSave } from './features/settings/prefs-sync';

const SAMPLE = '---\nname: demo\ndescription: 解析样例\n---\n\n正文内容';

const NAV_GROUPS: Array<{ title: string; views: ViewKey[] }> = [
  { title: '资源', views: ['skills', 'commands', 'memory', 'mcp', 'hooks', 'subagents'] },
  { title: '治理', views: ['conflicts', 'similar', 'sources', 'sync'] },
  { title: '系统', views: ['settings'] },
];

const READ_ONLY_VIEWS: ReadOnlyResourceKind[] = ['commands', 'memory', 'mcp', 'hooks', 'subagents'];

function isReadOnlyView(view: ViewKey): view is ReadOnlyResourceKind {
  return (READ_ONLY_VIEWS as ViewKey[]).includes(view);
}

export default function App() {
  const parsed = useMemo(() => parseSkillFile(SAMPLE), []);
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
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    // 先挂载自动写回，再载入偏好：载入只会 hydrate 而不会产生多余写入
    const stopAutoSave = startSharedPrefsAutoSave();
    void load();
    return stopAutoSave;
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
  };

  return (
    <Box sx={{ display: 'flex', height: '100vh' }}>
      <Box sx={{ width: 208, flex: 'none', borderRight: 1, borderColor: 'divider', p: 1, overflow: 'auto' }}>
        <Typography sx={{ px: 1, py: 1, fontWeight: 600 }}>manage-skills</Typography>
        {NAV_GROUPS.map((group) => (
          <Box key={group.title} sx={{ mb: 1 }}>
            <Typography sx={{ px: 1, pt: 1, pb: 0.5, fontSize: 11, color: 'text.secondary' }}>
              {group.title}
            </Typography>
            <List dense disablePadding>
              {group.views.map((key) => (
                <ListItemButton
                  key={key}
                  selected={view === key}
                  onClick={() => setView(key)}
                  sx={{ borderRadius: 1, mx: 0.5 }}
                >
                  <ListItemText primary={VIEW_LABELS[key]} />
                  {counts[key] !== undefined && (
                    <Typography variant="caption" color="text.secondary">
                      {counts[key]}
                    </Typography>
                  )}
                </ListItemButton>
              ))}
            </List>
          </Box>
        ))}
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

        {view === 'skills' ? (
          <SkillList />
        ) : view === 'conflicts' ? (
          <SkillCompareView />
        ) : view === 'similar' ? (
          <SimilarView />
        ) : view === 'sources' ? (
          <SourceReviewView onIndexChanged={() => void load()} />
        ) : view === 'sync' ? (
          <SyncView />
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
