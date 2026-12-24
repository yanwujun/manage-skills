import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControl,
  FormControlLabel,
  Radio,
  RadioGroup,
  Stack,
  Typography,
} from '@mui/material';
import type { RestoreReport } from '@manage-skills/core';
import {
  readBackupManifest,
  restoreDesktopBackup,
  summarizeRestoreScope,
  type DesktopBackupManifest,
} from '../../api/backup';

export interface RestoreBackupTarget {
  name: string;
}

interface RestoreBackupDialogProps {
  open: boolean;
  backup: RestoreBackupTarget | null;
  onClose: () => void;
  onRestored?: () => void | Promise<void>;
}

/** 恢复备份弹窗：展示全量/单技能范围，确认前说明 pre-restore 自动备份，结果逐条列出。 */
export function RestoreBackupDialog({
  open,
  backup,
  onClose,
  onRestored,
}: RestoreBackupDialogProps) {
  const [manifest, setManifest] = useState<DesktopBackupManifest | null>(null);
  const [selectedSkill, setSelectedSkill] = useState('');
  const [loading, setLoading] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [error, setError] = useState('');
  const [report, setReport] = useState<RestoreReport | null>(null);

  const backupName = backup?.name ?? '';

  useEffect(() => {
    if (!open || !backupName) {
      setManifest(null);
      setSelectedSkill('');
      setReport(null);
      setError('');
      setLoading(false);
      return;
    }
    let cancelled = false;
    setManifest(null);
    setSelectedSkill('');
    setReport(null);
    setError('');
    setLoading(true);
    void readBackupManifest(backupName)
      .then((value) => {
        if (!cancelled) setManifest(value);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, backupName]);

  const summary = manifest ? summarizeRestoreScope(manifest) : null;
  const scopeEntries = manifest
    ? selectedSkill
      ? manifest.entries.filter((entry) => entry.skillName === selectedSkill)
      : manifest.entries
    : [];

  const onConfirm = async (): Promise<void> => {
    if (!backupName || !manifest) return;
    setRestoring(true);
    setError('');
    setReport(null);
    try {
      const result = await restoreDesktopBackup(
        backupName,
        selectedSkill ? { skillName: selectedSkill } : {},
      );
      setReport(result);
      await onRestored?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRestoring(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={() => {
        if (!restoring) onClose();
      }}
      fullWidth
      maxWidth="md"
    >
      <DialogTitle>恢复备份：{backupName}</DialogTitle>
      <DialogContent dividers>
        {loading && (
          <Typography variant="body2" color="text.secondary">
            正在读取备份清单…
          </Typography>
        )}
        {error && (
          <Alert severity="error" sx={{ mb: 1.5 }}>
            {error}
          </Alert>
        )}
        {manifest && summary && (
          <Stack spacing={1.5}>
            <Typography variant="body2" color="text.secondary">
              共 {summary.entryCount} 条记录，涉及 {summary.skills.length} 个技能
              {summary.isFull ? '（当前为全量恢复）' : ''}。
            </Typography>
            <FormControl>
              <RadioGroup
                value={selectedSkill}
                onChange={(event) => setSelectedSkill(event.target.value)}
              >
                <FormControlLabel
                  value=""
                  control={<Radio size="small" />}
                  label="全量恢复（清单全部条目）"
                />
                {summary.skills.map((skill) => (
                  <FormControlLabel
                    key={skill}
                    value={skill}
                    control={<Radio size="small" />}
                    label={`仅恢复技能：${skill}`}
                  />
                ))}
              </RadioGroup>
            </FormControl>
            <Box>
              <Typography variant="subtitle2" sx={{ mb: 0.5 }}>
                将恢复的目标路径（{scopeEntries.length}）
              </Typography>
              <Box
                sx={{
                  maxHeight: 180,
                  overflow: 'auto',
                  border: 1,
                  borderColor: 'divider',
                  borderRadius: 1,
                  p: 1,
                }}
              >
                {scopeEntries.length === 0 ? (
                  <Typography variant="caption" color="text.secondary">
                    清单中没有可恢复条目。
                  </Typography>
                ) : (
                  scopeEntries.map((entry) => (
                    <Typography
                      key={`${entry.skillName}-${entry.originalPath}`}
                      variant="caption"
                      sx={{ display: 'block', wordBreak: 'break-all' }}
                    >
                      [{entry.skillName}] {entry.originalPath}
                    </Typography>
                  ))
                )}
              </Box>
            </Box>
            <Alert severity="warning">
              恢复前会自动把当前文件备份到本备份目录的 pre-restore 子目录，再按清单校验
              hash 后写回。恢复会覆盖目标技能当前内容。
            </Alert>
            {report && (
              <>
                <Divider />
                <Alert severity={report.failed > 0 ? 'warning' : 'success'}>
                  恢复完成：成功 {report.restored} 条，失败 {report.failed} 条。
                </Alert>
                {report.results.map((item, index) => (
                  <Typography
                    key={`${item.path}-${index}`}
                    variant="body2"
                    color={item.status === 'failed' ? 'error' : 'text.primary'}
                    sx={{ wordBreak: 'break-all' }}
                  >
                    [{item.status}] {item.path}
                    {item.reason ? `：${item.reason}` : ''}
                  </Typography>
                ))}
              </>
            )}
          </Stack>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={restoring}>
          {report ? '关闭' : '取消'}
        </Button>
        <Button
          variant="contained"
          color={selectedSkill ? 'primary' : 'warning'}
          onClick={() => void onConfirm()}
          disabled={
            !manifest || restoring || loading || Boolean(report) || scopeEntries.length === 0
          }
        >
          {restoring ? '恢复中…' : selectedSkill ? `恢复技能 ${selectedSkill}` : '确认全量恢复'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
