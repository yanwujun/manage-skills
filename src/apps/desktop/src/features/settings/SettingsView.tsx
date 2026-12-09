import { useEffect, useState, type ReactNode } from 'react';
import {
  Alert,
  Box,
  Button,
  Divider,
  List,
  ListItem,
  ListItemText,
  Paper,
  Slider,
  Stack,
  Typography,
} from '@mui/material';
import AddOutlined from '@mui/icons-material/AddOutlined';
import { open } from '@tauri-apps/plugin-dialog';
import { REGISTERED_ADAPTERS } from '@manage-skills/core';
import {
  allowRoot,
  appPaths,
  listAllowedRoots,
  listWslDistros,
  removeRoot,
  type AppPaths,
  type WslDistro,
} from '../../api/fs';
import { addDesktopScanRoot, removeDesktopScanRoot } from '../../api/adapter';
import { useUiStore } from '../../store';
import { SourceSettings } from '../sources/SourceSettings';
import { AUDIT_KIND_META } from '../audit/audit-groups';
import { AppearanceSettings } from './AppearanceSettings';
import { EmbeddingSettings } from './EmbeddingSettings';
import { TranslationSettings } from './TranslationSettings';
import { UpdateSection } from '../update/UpdateSection';

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function auditKindLabel(kind: string): string {
  return AUDIT_KIND_META.find((meta) => meta.kind === kind)?.label ?? kind;
}

function formatTime(value: string): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN', { hour12: false });
}

function Section({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 1, gap: 1 }}>
        <Typography variant="subtitle2">{title}</Typography>
        {action}
      </Stack>
      {children}
    </Paper>
  );
}

/** 设置页：数据目录与版本、已授权扫描根、相似度阈值与已忽略对。无同步/编辑占位文案。 */
export function SettingsView({ onIndexChanged }: { onIndexChanged?: () => void }) {
  const threshold = useUiStore((state) => state.similarityThreshold);
  const setThreshold = useUiStore((state) => state.setSimilarityThreshold);
  const ignoredPairs = useUiStore((state) => state.ignoredPairs);
  const unignorePair = useUiStore((state) => state.unignorePair);
  const prefsError = useUiStore((state) => state.prefsError);
  const auditSuppressions = useUiStore((state) => state.auditSuppressions);
  const unsuppressAuditFinding = useUiStore((state) => state.unsuppressAuditFinding);
  const suppressionsError = useUiStore((state) => state.suppressionsError);

  const [paths, setPaths] = useState<AppPaths | null>(null);
  const [roots, setRoots] = useState<string[]>([]);
  const [wsl, setWsl] = useState<WslDistro[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const reloadRoots = async (): Promise<void> => {
    setRoots(await listAllowedRoots());
  };

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const [nextPaths, nextRoots, nextWsl] = await Promise.all([
          appPaths(),
          listAllowedRoots(),
          listWslDistros().catch(() => [] as WslDistro[]),
        ]);
        if (!cancelled) {
          setPaths(nextPaths);
          setRoots(nextRoots);
          setWsl(nextWsl);
        }
      } catch (err) {
        if (!cancelled) setError(errorText(err));
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const onAddRoot = async (): Promise<void> => {
    const selected = await open({ directory: true, multiple: false });
    if (typeof selected !== 'string') return;
    setError('');
    setNotice('');
    try {
      await addDesktopScanRoot(selected);
      await allowRoot(selected);
      await reloadRoots();
      setNotice(`已添加扫描根：${selected}`);
    } catch (err) {
      setError(errorText(err));
    }
  };

  const onRemoveRoot = async (path: string): Promise<void> => {
    setError('');
    setNotice('');
    try {
      await removeDesktopScanRoot(path);
      await removeRoot(path);
      await reloadRoots();
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <Stack spacing={2}>
      {error && <Alert severity="error">{error}</Alert>}
      {notice && <Alert severity="success">{notice}</Alert>}
      {prefsError && <Alert severity="warning">{prefsError}</Alert>}

      <Section title="外观">
        <AppearanceSettings />
      </Section>

      <SourceSettings onIndexChanged={onIndexChanged} />

      <EmbeddingSettings />

      <Section title="中文译文">
        <TranslationSettings />
      </Section>

      <Section title="基本信息">
        <Stack spacing={0.5}>
          <Typography variant="body2">数据目录：{paths?.manageSkillsDir ?? '—'}</Typography>
          <Typography variant="body2">共享配置（CLI 与桌面端共用）：{paths?.config ?? '—'}</Typography>
          <Typography variant="body2">桌面授权配置：{paths?.desktopSettings ?? '—'}</Typography>
          <Typography variant="body2">应用版本：{paths?.version ?? '—'}</Typography>
          <Typography variant="body2">已识别的 Agent：{REGISTERED_ADAPTERS.join(' / ')}</Typography>
          <Typography variant="body2">
            WSL 实例：
            {wsl.length > 0
              ? wsl.map((item) => `${item.name}${item.reachable ? '' : '（不可达）'}`).join('、')
              : '未检测到'}
          </Typography>
        </Stack>
      </Section>

      <UpdateSection />

      <Section
        title="已授权扫描根"
        action={
          <Button
            size="small"
            variant="outlined"
            startIcon={<AddOutlined />}
            onClick={() => void onAddRoot()}
          >
            添加扫描根…
          </Button>
        }
      >
        {roots.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            尚未添加自定义扫描根。默认的 Agent 目录（.claude / .cursor / .codex / .hermes）始终可读。
          </Typography>
        ) : (
          <Paper variant="outlined">
            <List dense disablePadding>
              {roots.map((root) => (
                <ListItem
                  key={root}
                  divider
                  secondaryAction={
                    <Button size="small" color="error" onClick={() => void onRemoveRoot(root)}>
                      移除
                    </Button>
                  }
                >
                  <ListItemText primary={root} primaryTypographyProps={{ noWrap: true, title: root }} />
                </ListItem>
              ))}
            </List>
          </Paper>
        )}
      </Section>

      <Section title="相似度展示阈值（与 CLI audit 共享）">
        <Stack direction="row" spacing={2} alignItems="center">
          <Typography variant="body2" sx={{ minWidth: 80 }}>
            当前：{threshold.toFixed(2)}
          </Typography>
          <Box sx={{ width: 260 }}>
            <Slider
              size="small"
              min={0.3}
              max={0.95}
              step={0.05}
              value={threshold}
              onChange={(_, value) => {
                if (typeof value === 'number') setThreshold(value);
              }}
              aria-label="默认相似度展示阈值"
            />
          </Box>
          <Button size="small" variant="text" onClick={() => setThreshold(0.6)}>
            恢复默认 0.60
          </Button>
        </Stack>
      </Section>

      <Section title={`已忽略的相似对（${ignoredPairs.length}）`}>
        <Divider sx={{ mb: 1 }} />
        {ignoredPairs.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            暂无忽略记录。在「相似组」中标记「不是重复」后会出现在这里。
          </Typography>
        ) : (
          <Paper variant="outlined">
            <List dense disablePadding>
              {ignoredPairs.map((key) => {
                const [a = key, b = ''] = key.split('|');
                return (
                  <ListItem
                    key={key}
                    divider
                    secondaryAction={
                      <Button size="small" onClick={() => unignorePair(key)}>
                        撤销忽略
                      </Button>
                    }
                  >
                    <ListItemText
                      primary={`${a}`}
                      secondary={`↔ ${b}`}
                      primaryTypographyProps={{ noWrap: true, title: a }}
                      secondaryTypographyProps={{ noWrap: true, title: b }}
                    />
                  </ListItem>
                );
              })}
            </List>
          </Paper>
        )}
      </Section>

      <Section title={`已忽略的审计项（${auditSuppressions.length}）`}>
        <Divider sx={{ mb: 1 }} />
        {suppressionsError && (
          <Alert severity="warning" sx={{ mb: 1 }}>
            {suppressionsError}
          </Alert>
        )}
        {auditSuppressions.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            暂无忽略记录。在「审计」中逐条忽略后出现在这里。
          </Typography>
        ) : (
          <Paper variant="outlined">
            <List dense disablePadding>
              {auditSuppressions.map((entry) => {
                const paths = entry.sides.map((side) => side.path).join('、');
                return (
                  <ListItem
                    key={entry.key}
                    divider
                    secondaryAction={
                      <Button size="small" onClick={() => unsuppressAuditFinding(entry.key)}>
                        撤销忽略
                      </Button>
                    }
                  >
                    <ListItemText
                      primary={`${auditKindLabel(entry.kind)} · ${paths}`}
                      secondary={`忽略于 ${formatTime(entry.createdAt)}`}
                      primaryTypographyProps={{ noWrap: true, title: paths }}
                      secondaryTypographyProps={{ noWrap: true }}
                    />
                  </ListItem>
                );
              })}
            </List>
          </Paper>
        )}
      </Section>
    </Stack>
  );
}
