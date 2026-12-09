import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  Divider,
  FormControlLabel,
  List,
  ListItem,
  ListItemText,
  MenuItem,
  Paper,
  Select,
  Stack,
  Typography,
} from '@mui/material';
import { sourceIdFor, type SourceConfig } from '@manage-skills/core';
import CheckCircleOutlineOutlined from '@mui/icons-material/CheckCircleOutlineOutlined';
import FactCheckOutlined from '@mui/icons-material/FactCheckOutlined';
import { EmptyState } from '../../components/EmptyState';
import {
  confirmReview,
  loadReview,
  loadSourceContext,
  type ReviewData,
} from './service';

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export interface SourceReviewViewProps {
  onIndexChanged?: () => void;
}

/** 按源展示上游变更：技能级新增/修改/删除，可勾选跳过，确认后写回审阅基准。 */
export function SourceReviewView({ onIndexChanged }: SourceReviewViewProps) {
  const [sources, setSources] = useState<SourceConfig[]>([]);
  const [sourceId, setSourceId] = useState('');
  const [data, setData] = useState<ReviewData | null>(null);
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const reloadSources = useCallback(async (): Promise<void> => {
    const ctx = await loadSourceContext();
    const confirmed = ctx.sources.filter((source) => {
      const id = sourceIdFor(source.url, source.id);
      return ctx.state.sources[id]?.confirmed;
    });
    setSources(confirmed);
    if (!sourceId && confirmed[0]) setSourceId(sourceIdFor(confirmed[0].url, confirmed[0].id));
  }, [sourceId]);

  useEffect(() => {
    void reloadSources().catch((err) => setError(errorText(err)));
  }, [reloadSources]);

  const reload = useCallback(async (id: string): Promise<void> => {
    if (!id) return;
    setData(await loadReview(id));
    setSkipped(new Set());
  }, []);

  useEffect(() => {
    void reload(sourceId).catch((err) => {
      setData(null);
      setError(errorText(err));
    });
  }, [sourceId, reload]);

  const onConfirm = async (): Promise<void> => {
    if (!data) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await confirmReview(data.id, [...skipped]);
      setMessage('审阅结果已确认。');
      await reload(data.id);
      onIndexChanged?.();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const toggle = (dir: string): void => {
    setSkipped((current) => {
      const next = new Set(current);
      if (next.has(dir)) next.delete(dir);
      else next.add(dir);
      return next;
    });
  };

  return (
    <Stack spacing={2}>
      {error && <Alert severity="error">{error}</Alert>}
      {message && <Alert severity="success">{message}</Alert>}

      <Stack direction="row" spacing={1} alignItems="center">
        <Typography variant="body2">源：</Typography>
        <Select size="small" displayEmpty value={sourceId} onChange={(event) => setSourceId(event.target.value)}>
          <MenuItem value="">选择已接入的源</MenuItem>
          {sources.map((source) => {
            const id = sourceIdFor(source.url, source.id);
            return (
              <MenuItem key={id} value={id}>
                {source.label ?? id}
              </MenuItem>
            );
          })}
        </Select>
        <Button
          size="small"
          variant="contained"
          onClick={() => void onConfirm()}
          disabled={!data || data.changes.length === 0 || busy}
        >
          确认勾选项
        </Button>
        <Typography variant="caption" color="text.secondary">
          {data ? `${data.changes.length} 个待审技能` : ''}
        </Typography>
      </Stack>

      <Divider />

      {!data || data.changes.length === 0 ? (
        <EmptyState
          plain
          icon={sources.length === 0 ? <FactCheckOutlined /> : <CheckCircleOutlineOutlined />}
          title={sources.length === 0 ? '尚未接入已确认的源' : '没有待审变更'}
          description={
            sources.length === 0
              ? '先在「来源」页拉取并确认一个源，再回到这里审阅上游新增或修改的技能。'
              : '已确认源的上游内容与审阅基准一致；上游发生变化后会自动出现在这里。'
          }
        />
      ) : (
        <Paper variant="outlined">
          <List dense disablePadding>
            {data.changes.map((change) => (
              <ListItem key={change.relativeDir} divider alignItems="flex-start">
                <Box sx={{ mr: 1, mt: 0.5 }}>
                  <FormControlLabel
                    control={
                      <Checkbox
                        size="small"
                        checked={!skipped.has(change.relativeDir)}
                        onChange={() => toggle(change.relativeDir)}
                      />
                    }
                    label=""
                  />
                </Box>
                <ListItemText
                  primary={
                    <Stack direction="row" spacing={1} alignItems="center">
                      <Typography variant="body2">{change.relativeDir}</Typography>
                      <Chip
                        size="small"
                        color={change.change === 'deleted' ? 'error' : change.change === 'added' ? 'success' : 'warning'}
                        label={change.change}
                      />
                      <Typography variant="caption" color="text.secondary">
                        {change.name}
                      </Typography>
                    </Stack>
                  }
                  secondary={
                    <Box component="span" sx={{ display: 'block', mt: 0.5 }}>
                      {change.files.length === 0 ? (
                        <Typography variant="caption" color="text.secondary">
                          无文件级变更（或无法比较）
                        </Typography>
                      ) : (
                        change.files.slice(0, 20).map((file) => (
                          <Typography key={file} variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                            {file}
                          </Typography>
                        ))
                      )}
                    </Box>
                  }
                />
              </ListItem>
            ))}
          </List>
        </Paper>
      )}
    </Stack>
  );
}