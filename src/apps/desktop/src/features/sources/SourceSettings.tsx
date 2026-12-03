import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Divider,
  List,
  ListItem,
  ListItemText,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import {
  ensureTargetRepo,
  getTargetRepoConfig,
  loadConfig,
  sourceIdFor,
  updateTargetRepoConfig,
  type SourceConfig,
  type TargetRepoConfig,
} from '@manage-skills/core';
import { appPaths } from '../../api/fs';
import { desktopGitRunner } from '../../api/git';
import { createDesktopFs } from '../../api/adapter';
import {
  addSource,
  confirmImport,
  loadSourceContext,
  pullDueSources,
  pullSource,
  removeSource,
  type SourceSummary,
} from './service';

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export interface SourceSettingsProps {
  onIndexChanged?: () => void;
}

/** 源仓库与目标仓库设置：添加、首次确认、拉取、移除与目标 clone 状态。 */
export function SourceSettings({ onIndexChanged }: SourceSettingsProps) {
  const [sources, setSources] = useState<SourceConfig[]>([]);
  const [states, setStates] = useState<Record<string, { confirmed: boolean; lastSuccessAt?: string; error?: string | null }>>({});
  const [url, setUrl] = useState('');
  const [label, setLabel] = useState('');
  const [pending, setPending] = useState<SourceSummary | null>(null);
  const [target, setTarget] = useState<TargetRepoConfig | null>(null);
  const [targetUrl, setTargetUrl] = useState('');
  const [targetPath, setTargetPath] = useState('');
  const [targetStatus, setTargetStatus] = useState<{ root: string; branch?: string; dirty?: number } | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const reload = useCallback(async (): Promise<void> => {
    const ctx = await loadSourceContext();
    setSources(ctx.sources);
    setStates(ctx.state.sources);
    const loaded = await loadConfig(ctx.fs, ctx.configPath);
    if (loaded.error) throw new Error(loaded.error);
    const configured = getTargetRepoConfig(loaded.config);
    setTarget(configured);
    setTargetUrl(configured?.url ?? '');
    setTargetPath(configured?.localPath ?? '');
  }, []);

  useEffect(() => {
    void reload().catch((err) => setError(errorText(err)));
  }, [reload]);

  const run = async (name: string, action: () => Promise<void>): Promise<void> => {
    setBusy(name);
    setError('');
    setMessage('');
    try {
      await action();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy('');
    }
  };

  const onAdd = async (): Promise<void> => {
    await run('add', async () => {
      const summary = await addSource(url.trim(), label.trim() || undefined);
      setPending(summary);
      setUrl('');
      setLabel('');
      await reload();
    });
  };

  const onConfirm = async (): Promise<void> => {
    if (!pending) return;
    await run('confirm', async () => {
      await confirmImport(pending.id);
      setPending(null);
      setMessage('源已接入索引。');
      await reload();
      onIndexChanged?.();
    });
  };

  const onPull = async (source: SourceConfig): Promise<void> => {
    await run(`pull:${source.url}`, async () => {
      const outcome = await pullSource(source);
      if (!outcome.ok) throw new Error(outcome.error ?? '拉取失败');
      setMessage(`${outcome.id} 拉取完成：${outcome.skills} 个技能。`);
      await reload();
      if (outcome.updated) onIndexChanged?.();
    });
  };

  const onPullAll = async (): Promise<void> => {
    await run('pull-all', async () => {
      const outcomes = await pullDueSources(true);
      const failed = outcomes.filter((item) => !item.ok);
      setMessage(`已拉取 ${outcomes.length - failed.length} 个源，失败 ${failed.length} 个。`);
      await reload();
      if (outcomes.some((item) => item.updated)) onIndexChanged?.();
    });
  };

  const onRemove = async (id: string): Promise<void> => {
    await run(`remove:${id}`, async () => {
      await removeSource(id);
      await reload();
      onIndexChanged?.();
    });
  };

  const onSaveTarget = async (): Promise<void> => {
    await run('target', async () => {
      const paths = await appPaths();
      const fs = createDesktopFs();
      const saved = await updateTargetRepoConfig(fs, paths.config, {
        url: targetUrl.trim(),
        ...(targetPath.trim() ? { localPath: targetPath.trim() } : {}),
      });
      if (!saved) throw new Error('目标仓库 URL 非法');
      const resolved = await ensureTargetRepo(fs, desktopGitRunner, saved, paths.home);
      const status = await desktopGitRunner.status?.(resolved.root);
      setTarget(saved);
      setTargetStatus({ root: resolved.root, branch: status?.branch, dirty: status?.dirty });
      setMessage('目标仓库已保存。');
    });
  };

  return (
    <Stack spacing={2}>
      {error && <Alert severity="error">{error}</Alert>}
      {message && <Alert severity="success">{message}</Alert>}

      <Paper variant="outlined" sx={{ p: 2 }}>
        <Typography variant="subtitle2" sx={{ mb: 1 }}>
          源仓库
        </Typography>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ mb: 1 }}>
          <TextField
            size="small"
            label="git 地址"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            sx={{ flex: 1 }}
          />
          <TextField
            size="small"
            label="展示名（可选）"
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            sx={{ width: 180 }}
          />
          <Button variant="contained" onClick={() => void onAdd()} disabled={!url.trim() || Boolean(busy)}>
            添加
          </Button>
          <Button variant="outlined" onClick={() => void onPullAll()} disabled={Boolean(busy) || sources.length === 0}>
            立即拉取
          </Button>
        </Stack>

        {pending && (
          <Alert
            severity="info"
            sx={{ mb: 1 }}
            action={
              <Stack direction="row" spacing={1}>
                <Button color="inherit" size="small" onClick={() => void onConfirm()} disabled={Boolean(busy)}>
                  确认接入
                </Button>
                <Button color="inherit" size="small" onClick={() => setPending(null)}>
                  稍后
                </Button>
              </Stack>
            }
          >
            首次接入 {pending.id}：{pending.skills} 个技能（发现 {pending.totalFound}，截断 {pending.truncated}），
            LICENSE：{pending.license ?? '未声明'}
          </Alert>
        )}

        {sources.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            尚未配置源仓库。
          </Typography>
        ) : (
          <Paper variant="outlined">
            <List dense disablePadding>
              {sources.map((source) => {
                const id = sourceIdFor(source.url, source.id);
                const state = states[id];
                return (
                  <ListItem
                    key={id}
                    divider
                    secondaryAction={
                      <Stack direction="row" spacing={1}>
                        <Button size="small" onClick={() => void onPull(source)} disabled={Boolean(busy)}>
                          拉取
                        </Button>
                        <Button size="small" color="error" onClick={() => void onRemove(id)} disabled={Boolean(busy)}>
                          移除
                        </Button>
                      </Stack>
                    }
                  >
                    <ListItemText
                      primary={
                        <Stack direction="row" spacing={1} alignItems="center">
                          <Typography variant="body2">{source.label ?? id}</Typography>
                          <Chip size="small" label={state?.confirmed ? '已接入' : '待确认'} />
                          {state?.error && <Chip size="small" color="error" label="错误" />}
                        </Stack>
                      }
                      secondary={`${source.url} · 上次成功：${state?.lastSuccessAt ?? '未拉取'}${
                        state?.error ? ` · ${state.error}` : ''
                      }`}
                    />
                  </ListItem>
                );
              })}
            </List>
          </Paper>
        )}
      </Paper>

      <Divider />

      <Paper variant="outlined" sx={{ p: 2 }}>
        <Typography variant="subtitle2" sx={{ mb: 1 }}>
          目标权威仓库
        </Typography>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
          <TextField
            size="small"
            label="git 地址"
            value={targetUrl}
            onChange={(event) => setTargetUrl(event.target.value)}
            sx={{ flex: 1 }}
          />
          <TextField
            size="small"
            label="本地 clone 路径（可选，需在 ~/.manage-skills 下）"
            value={targetPath}
            onChange={(event) => setTargetPath(event.target.value)}
            sx={{ flex: 1 }}
          />
          <Button variant="contained" onClick={() => void onSaveTarget()} disabled={!targetUrl.trim() || Boolean(busy)}>
            保存并检查
          </Button>
        </Stack>
        {target && (
          <Box sx={{ mt: 1 }}>
            <Typography variant="body2" color="text.secondary">
              本地路径：{targetStatus?.root ?? target.localPath ?? '默认路径'}
              {targetStatus?.branch ? ` · 分支 ${targetStatus.branch}` : ''}
              {targetStatus?.dirty !== undefined ? ` · 未提交 ${targetStatus.dirty}` : ''}
            </Typography>
          </Box>
        )}
      </Paper>
    </Stack>
  );
}