import { useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Divider,
  LinearProgress,
  Paper,
  Stack,
  Typography,
} from '@mui/material';
import SyncOutlined from '@mui/icons-material/SyncOutlined';
import { appPaths, readTextFile } from '../../api/fs';
import { recordDesktopSyncHistory, scanAndSaveIndex } from '../../api/adapter';
import type { SkillRecord } from '@manage-skills/core';
import { EmptyState } from '../../components/EmptyState';
import { useDataStore, useUiStore } from '../../store';
import { RestoreBackupDialog } from '../backup/RestoreBackupDialog';
import { buildSyncQueue, failedQueueItems, selectionNamesToClear, summarizeQueue } from './queue';
import { executeSyncQueue, type SyncOutcome } from './execute';

type Phase = 'idle' | 'preview' | 'running' | 'done';

export function SyncView() {
  const skills = useDataStore((state) => state.skills);
  const setSkills = useDataStore((state) => state.setSkills);
  const selections = useUiStore((state) => state.selections);
  const archiveTargets = useUiStore((state) => state.archiveTargets);
  const clearSelection = useUiStore((state) => state.clearSelection);
  const clearArchiveTargets = useUiStore((state) => state.clearArchiveTargets);
  const setView = useUiStore((state) => state.setView);

  const queue = useMemo(
    () => buildSyncQueue(skills, selections, archiveTargets),
    [skills, selections, archiveTargets],
  );
  const counts = useMemo(() => summarizeQueue(queue), [queue]);
  const [phase, setPhase] = useState<Phase>('idle');
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [outcome, setOutcome] = useState<SyncOutcome | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [historyWarning, setHistoryWarning] = useState('');
  const [restoreOpen, setRestoreOpen] = useState(false);

  const refreshIndex = async (): Promise<void> => {
    try {
      const result = await scanAndSaveIndex();
      setSkills(result.skills);
    } catch {
      const paths = await appPaths();
      try {
        const text = await readTextFile(paths.index);
        const index = JSON.parse(text) as { skills?: SkillRecord[] };
        setSkills(index.skills ?? []);
      } catch {
        // 索引不存在时保持现状
      }
    }
  };

  const onExecute = async (): Promise<void> => {
    setPhase('running');
    setError('');
    setHistoryWarning('');
    setRestoreOpen(false);
    setProgress({ done: 0, total: queue.length });
    try {
      const result = await executeSyncQueue(queue, (done, total) => setProgress({ done, total }));
      setOutcome(result);
      try {
        const history = await recordDesktopSyncHistory(queue, result.results);
        setHistoryWarning(history.warnings.length > 0 ? history.warnings.join('；') : '');
      } catch (err) {
        setHistoryWarning(`同步历史写入失败：${err instanceof Error ? err.message : String(err)}`);
      }
      // 只结算成功/跳过的条目；失败条目保留选边与归档意图，返回队列后可直接重试
      const remaining = failedQueueItems(queue, result.results);
      const remainingIds = new Set(remaining.map((item) => item.id));
      const settled = queue.filter((item) => !remainingIds.has(item.id));
      for (const name of selectionNamesToClear(queue, selections, remaining)) clearSelection(name);
      clearArchiveTargets(settled.filter((item) => item.action === 'archive').map((item) => item.targetPath));
      await refreshIndex();
      setPhase('done');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setPhase('idle');
    }
  };

  const backupName = outcome?.backupDir
    ? outcome.backupDir.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? ''
    : '';

  const copyRestoreCommand = async (): Promise<void> => {
    if (!outcome?.backupDir) return;
    const command = `manage-skills sync restore --backup "${outcome.backupDir}"`;
    try {
      await navigator.clipboard.writeText(command);
      setMessage('恢复命令已复制');
    } catch {
      setMessage(command);
    }
  };

  return (
    <Box>
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      {message && <Alert severity="info" sx={{ mb: 2 }}>{message}</Alert>}
      {historyWarning && <Alert severity="warning" sx={{ mb: 2 }}>{historyWarning}</Alert>}

      {phase === 'done' && outcome ? (
        <Paper variant="outlined" sx={{ p: 2 }}>
          <Typography variant="subtitle1" sx={{ mb: 1 }}>执行结果</Typography>
          <Stack direction="row" spacing={1} sx={{ mb: 1.5, flexWrap: 'wrap' }}>
            <Chip color="success" label={`created ${outcome.summary.created}`} />
            <Chip color="success" variant="outlined" label={`updated ${outcome.summary.updated}`} />
            <Chip color="warning" variant="outlined" label={`archived ${outcome.summary.archived}`} />
            <Chip label={`skipped ${outcome.summary.skipped}`} />
            <Chip
              color={outcome.summary.failed > 0 ? 'error' : 'default'}
              label={`failed ${outcome.summary.failed}`}
            />
          </Stack>
          {outcome.results
            .filter((item) => item.status === 'failed')
            .map((item) => (
              <Typography key={item.id} variant="body2" color="error">
                [failed] {item.skillName}：{item.reason ?? ''}
              </Typography>
            ))}
          {outcome.summary.failed > 0 && (
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
              失败的 {outcome.summary.failed} 条仍保留在待执行队列中，处理原因后可返回队列重试；成功的条目已从队列移除。
            </Typography>
          )}
          <Divider sx={{ my: 1.5 }} />
          <Typography variant="body2" color="text.secondary">
            备份目录：{outcome.backupDir}
          </Typography>
          <Stack direction="row" spacing={1} sx={{ mt: 1.5 }}>
            <Button size="small" variant="outlined" onClick={() => void copyRestoreCommand()}>
              复制恢复命令
            </Button>
            {backupName && (
              <Button size="small" variant="contained" onClick={() => setRestoreOpen(true)}>
                恢复本次备份
              </Button>
            )}
            <Button size="small" onClick={() => { setPhase('idle'); setOutcome(null); setRestoreOpen(false); }}>
              返回队列
            </Button>
          </Stack>
        </Paper>
      ) : (
        <>
          <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1.5 }}>
            <Typography variant="subtitle1">待执行队列</Typography>
            <Chip size="small" label={`${queue.length} 条`} />
            {phase === 'preview' && <Chip size="small" color="warning" label="预演确认" />}
          </Stack>

          {queue.length === 0 ? (
            <EmptyState
              icon={<SyncOutlined />}
              title="暂无待同步项"
              description="在「同名冲突」或「相似组」中选择要保留的版本后，条目会出现在这里；也可以直接去这两个页面开始筛选。"
              action={
                <>
                  <Button size="small" variant="outlined" onClick={() => setView('conflicts')}>
                    去同名冲突
                  </Button>
                  <Button size="small" variant="outlined" onClick={() => setView('similar')}>
                    去相似组
                  </Button>
                </>
              }
            />
          ) : (
            <Paper variant="outlined" sx={{ mb: 2 }}>
              {queue.map((item) => (
                <Box key={item.id} sx={{ px: 1.5, py: 1, borderBottom: 1, borderColor: 'divider' }}>
                  <Stack direction="row" spacing={1} alignItems="center" sx={{ flexWrap: 'wrap' }}>
                    <Typography variant="body2" sx={{ fontWeight: 500 }}>{item.skillName}</Typography>
                    <Chip size="small" variant="outlined" label={item.direction} />
                    <Chip size="small" variant="outlined" label={item.action} />
                    <Chip size="small" variant="outlined" label={item.linkMode} />
                    <Typography variant="caption" color="text.secondary" sx={{ ml: 'auto' }}>
                      {item.targetInstance}
                    </Typography>
                  </Stack>
                  <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
                    {item.sourcePath} → {item.targetPath}
                  </Typography>
                </Box>
              ))}
            </Paper>
          )}

          {phase === 'preview' && (
            <Alert severity="info" sx={{ mb: 2 }}>
              <Typography variant="body2" sx={{ fontWeight: 500, mb: 0.5 }}>
                预演汇总：创建 {counts.create} / 更新 {counts.update} / 归档 {counts.archive} / 跳过 {counts.skip}
              </Typography>
              <Typography variant="caption" sx={{ display: 'block', mb: 0.5 }}>
                执行前会逐条备份到 ~/.manage-skills/backups/。更新会覆盖目标 SKILL.md；归档仅移除对应 SKILL.md（已先备份），不删除目录或附属文件。点击「取消」不会产生任何写入。
              </Typography>
              {queue.map((item) => (
                <Typography key={item.id} variant="caption" sx={{ display: 'block' }}>
                  [{item.action}] {item.targetPath}
                </Typography>
              ))}
            </Alert>
          )}

          {phase === 'running' && (
            <Box sx={{ mb: 2 }}>
              <LinearProgress
                variant="determinate"
                value={progress.total === 0 ? 0 : Math.round((progress.done / progress.total) * 100)}
              />
              <Typography variant="caption" color="text.secondary">
                执行中：{progress.done} / {progress.total}
              </Typography>
            </Box>
          )}

          {queue.length > 0 && (
            <Stack direction="row" spacing={1}>
              <Button
                variant="outlined"
                size="small"
                disabled={phase === 'running'}
                onClick={() => setPhase(phase === 'preview' ? 'idle' : 'preview')}
              >
                预演
              </Button>
              <Button
                variant="contained"
                size="small"
                disabled={phase !== 'preview'}
                onClick={() => void onExecute()}
              >
                确认并执行
              </Button>
              {phase === 'preview' && (
                <Button size="small" onClick={() => setPhase('idle')}>
                  取消
                </Button>
              )}
            </Stack>
          )}
        </>
      )}

      <RestoreBackupDialog
        open={restoreOpen}
        backup={backupName ? { name: backupName } : null}
        onClose={() => setRestoreOpen(false)}
        onRestored={async () => {
          await refreshIndex();
        }}
      />
    </Box>
  );
}
