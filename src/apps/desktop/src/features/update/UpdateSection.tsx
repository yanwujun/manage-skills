import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Button,
  LinearProgress,
  List,
  ListItem,
  ListItemText,
  Paper,
  Stack,
  Typography,
} from '@mui/material';
import { appPaths } from '../../api/fs';
import {
  beginCheck,
  beginDownload,
  beginInstall,
  failUpdate,
  finishInstall,
  initialUpdateState,
  reportProgress,
  resetUpdate,
  resolveCheck,
  type UpdateState,
} from './state';
import {
  checkForUpdate,
  createTauriUpdateClient,
  downloadAndInstallUpdate,
  type UpdateClient,
  type UpdateHandle,
} from './service';

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function formatDate(value: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN');
}

const BUSY = new Set(['checking', 'downloading', 'installing']);

/** 设置页「软件更新」区块：检查、下载、安装与重启。 */
export function UpdateSection() {
  const [state, setState] = useState<UpdateState | null>(null);
  const [loadError, setLoadError] = useState('');
  const clientRef = useRef<UpdateClient | null>(null);
  const handleRef = useRef<UpdateHandle | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const paths = await appPaths();
        if (cancelled) return;
        setState(
          initialUpdateState(
            paths.version,
            import.meta.env.DEV
              ? { disabled: true, disabledReason: '开发模式不检查更新' }
              : {},
          ),
        );
      } catch (error) {
        if (!cancelled) setLoadError(errorText(error));
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const getClient = async (): Promise<UpdateClient> => {
    if (!clientRef.current) {
      clientRef.current = await createTauriUpdateClient();
    }
    return clientRef.current;
  };

  const onCheck = async (): Promise<void> => {
    if (!state || state.disabled) return;
    setLoadError('');
    setState((current) => (current ? beginCheck(current) : current));
    try {
      const result = await checkForUpdate(await getClient(), { devMode: false });
      if (result.kind === 'available') {
        handleRef.current = result.handle;
        setState((current) =>
          current ? resolveCheck(current, { kind: 'available', update: result.info }) : current,
        );
      } else {
        setState((current) => (current ? resolveCheck(current, result) : current));
      }
    } catch (error) {
      setState((current) => (current ? failUpdate(current, errorText(error)) : current));
    }
  };

  const onUpdate = async (): Promise<void> => {
    const handle = handleRef.current;
    if (!state || !handle) return;
    setState((current) => (current ? beginDownload(current) : current));
    try {
      await downloadAndInstallUpdate(await getClient(), handle, {
        onProgress: (downloaded, total) =>
          setState((current) => (current ? reportProgress(current, downloaded, total) : current)),
        onInstallStart: () => setState((current) => (current ? beginInstall(current) : current)),
      });
      setState((current) => (current ? finishInstall(current) : current));
    } catch (error) {
      setState((current) => (current ? failUpdate(current, errorText(error)) : current));
    }
  };

  const onReset = (): void => {
    setState((current) => (current ? resetUpdate(current) : current));
  };

  const busy = state ? BUSY.has(state.phase) : true;
  const percent =
    state?.progress?.total != null && state.progress.total > 0
      ? Math.round((state.progress.downloaded / state.progress.total) * 100)
      : null;

  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Typography variant="subtitle2" sx={{ mb: 1 }}>
        软件更新
      </Typography>
      {loadError && <Alert severity="error">{loadError}</Alert>}
      {state?.disabled && (
        <Alert severity="info" sx={{ mb: 1 }}>
          {state.disabledReason ?? '当前环境不支持检查更新'}
        </Alert>
      )}
      <Stack spacing={1.5}>
        <Typography variant="body2">当前版本：{state?.currentVersion ?? '—'}</Typography>

        <Stack direction="row" spacing={1} alignItems="center">
          <Button
            size="small"
            variant="contained"
            onClick={() => void onCheck()}
            disabled={!state || state.disabled || busy}
          >
            检查更新
          </Button>
          {state?.phase === 'available' && (
            <Button size="small" variant="outlined" onClick={() => void onUpdate()}>
              立即更新{state.update ? `到 ${state.update.version}` : ''}
            </Button>
          )}
          {state?.phase === 'error' && (
            <Button size="small" variant="text" onClick={onReset}>
              重试
            </Button>
          )}
        </Stack>

        {state?.phase === 'checking' && (
          <Stack spacing={0.5}>
            <LinearProgress />
            <Typography variant="body2" color="text.secondary">
              正在检查更新…
            </Typography>
          </Stack>
        )}

        {state?.phase === 'up-to-date' && <Alert severity="success">已是最新版本</Alert>}

        {state?.phase === 'available' && state.update && (
          <Alert severity="info">
            <Typography variant="body2">
              发现新版本 {state.update.version}
              {state.update.publishedAt ? `（${formatDate(state.update.publishedAt)}）` : ''}
            </Typography>
            {state.update.notes && (
              <Typography
                variant="caption"
                component="pre"
                sx={{ mt: 0.5, whiteSpace: 'pre-wrap', maxHeight: 160, overflow: 'auto' }}
              >
                {state.update.notes}
              </Typography>
            )}
          </Alert>
        )}

        {state?.phase === 'downloading' && (
          <Stack spacing={0.5}>
            <LinearProgress
              variant={percent === null ? 'indeterminate' : 'determinate'}
              value={percent ?? undefined}
            />
            <Typography variant="body2" color="text.secondary">
              正在下载更新
              {state.progress
                ? `（${Math.round(state.progress.downloaded / 1024 / 1024)} MB${
                    state.progress.total
                      ? ` / ${Math.round(state.progress.total / 1024 / 1024)} MB`
                      : ''
                  }）`
                : '…'}
            </Typography>
          </Stack>
        )}

        {state?.phase === 'installing' && (
          <Alert severity="info">正在安装更新，完成后应用将自动重启…</Alert>
        )}

        {state?.phase === 'done' && <Alert severity="success">更新完成，应用将重启</Alert>}

        {state?.phase === 'error' && <Alert severity="error">{state.error ?? '更新失败'}</Alert>}

        {state && state.phase !== 'error' && (
          <List dense disablePadding sx={{ borderTop: 1, borderColor: 'divider', pt: 0.5 }}>
            <ListItem disableGutters>
              <ListItemText
                primary="更新方式"
                secondary="从 GitHub Releases 获取最新签名安装包，下载后自动安装并重启。"
              />
            </ListItem>
          </List>
        )}
      </Stack>
    </Paper>
  );
}