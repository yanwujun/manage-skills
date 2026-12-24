import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import type { PruneBackupsResult } from '@manage-skills/core';
import BackupOutlined from '@mui/icons-material/BackupOutlined';
import { listBackups, pruneDesktopBackups, type BackupInfo } from '../../api/backup';
import { EmptyState } from '../../components/EmptyState';
import { formatTime } from '../catalog/resource-format';
import { RestoreBackupDialog } from './RestoreBackupDialog';

interface BackupViewProps {
  onIndexChanged?: () => void;
}

/** 备份管理：只读列表 + 预览后二次确认删除，保留份数默认 50（与 CLI 一致）。 */
export function BackupView({ onIndexChanged }: BackupViewProps) {
  const [backups, setBackups] = useState<BackupInfo[]>([]);
  const [keep, setKeep] = useState('50');
  const [preview, setPreview] = useState<PruneBackupsResult | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<BackupInfo | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async (): Promise<void> => {
    try {
      setBackups(await listBackups());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const keepCount = Number(keep);

  const onPreview = async (): Promise<void> => {
    setError('');
    setMessage('');
    setBusy(true);
    try {
      setPreview(await pruneDesktopBackups(keepCount, true));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const onDelete = async (): Promise<void> => {
    setBusy(true);
    setError('');
    try {
      const result = await pruneDesktopBackups(keepCount, false);
      setMessage(`已删除 ${result.removed.length} 份备份，保留最近 ${result.kept.length} 份。`);
      setPreview(null);
      setConfirming(false);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack spacing={2}>
      <Paper variant="outlined" sx={{ p: 2 }}>
        <Typography variant="subtitle2" sx={{ mb: 1 }}>
          清理旧备份
        </Typography>
        <Stack direction="row" spacing={1} alignItems="center" sx={{ flexWrap: 'wrap' }}>
          <TextField
            size="small"
            label="保留最近份数"
            value={keep}
            onChange={(event) => {
              setKeep(event.target.value);
              setPreview(null);
            }}
            sx={{ width: 140 }}
          />
          <Button
            size="small"
            variant="outlined"
            onClick={() => void onPreview()}
            disabled={busy || !Number.isInteger(keepCount) || keepCount < 1}
          >
            预览清理
          </Button>
          <Typography variant="caption" color="text.secondary">
            按目录名（时间戳）倒序保留，其余删除；预览不会改动磁盘。
          </Typography>
        </Stack>

        {preview && (
          <Alert severity={preview.removed.length > 0 ? 'warning' : 'info'} sx={{ mt: 1.5 }}>
            {preview.removed.length === 0
              ? `共 ${preview.total} 份备份，无需清理。`
              : `共 ${preview.total} 份，将删除 ${preview.removed.length} 份：${preview.removed
                  .slice(0, 5)
                  .join('、')}${preview.removed.length > 5 ? ' 等' : ''}`}
          </Alert>
        )}

        {preview && preview.removed.length > 0 && (
          <Button
            size="small"
            color="error"
            variant="contained"
            sx={{ mt: 1.5 }}
            onClick={() => setConfirming(true)}
            disabled={busy}
          >
            永久删除 {preview.removed.length} 份
          </Button>
        )}
      </Paper>

      {message && <Alert severity="success">{message}</Alert>}
      {error && <Alert severity="error">{error}</Alert>}

      <Paper variant="outlined">
        <Box sx={{ px: 2, py: 1.5, borderBottom: 1, borderColor: 'divider' }}>
          <Typography variant="subtitle2">备份列表（{backups.length}）</Typography>
        </Box>
        {backups.length === 0 ? (
          <EmptyState
            plain
            icon={<BackupOutlined />}
            title="还没有备份"
            description="~/.manage-skills/backups 下暂无备份；执行一次同步后会自动写入。"
          />
        ) : (
          <Stack divider={<Box sx={{ borderBottom: 1, borderColor: 'divider' }} />}>
            {backups.map((backup) => (
              <Stack
                key={backup.path}
                direction="row"
                spacing={2}
                alignItems="center"
                sx={{ px: 2, py: 1 }}
              >
                <Typography variant="body2" sx={{ fontWeight: 500, minWidth: 190 }}>
                  {backup.name}
                </Typography>
                <Typography variant="caption" color="text.secondary" sx={{ minWidth: 170 }}>
                  {formatTime(backup.mtimeMs)}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {backup.fileCount} 个文件
                </Typography>
                <Button
                  size="small"
                  variant="outlined"
                  sx={{ ml: 'auto' }}
                  onClick={() => setRestoreTarget(backup)}
                >
                  恢复…
                </Button>
              </Stack>
            ))}
          </Stack>
        )}
      </Paper>

      <Dialog open={confirming} onClose={() => setConfirming(false)}>
        <DialogTitle>确认永久删除</DialogTitle>
        <DialogContent>
          <DialogContentText>
            将永久删除 {preview?.removed.length ?? 0} 份备份目录，删除后无法从应用内恢复。
            保留最近 {keepCount} 份。
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirming(false)} disabled={busy}>
            取消
          </Button>
          <Button color="error" variant="contained" onClick={() => void onDelete()} disabled={busy}>
            确认删除
          </Button>
        </DialogActions>
      </Dialog>

      <RestoreBackupDialog
        open={restoreTarget !== null}
        backup={restoreTarget}
        onClose={() => setRestoreTarget(null)}
        onRestored={async () => {
          await reload();
          onIndexChanged?.();
        }}
      />
    </Stack>
  );
}