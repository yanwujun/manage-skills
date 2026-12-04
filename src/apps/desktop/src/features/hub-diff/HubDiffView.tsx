import { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  FormControlLabel,
  Paper,
  Stack,
  Switch,
  Typography,
} from '@mui/material';
import FolderOpenOutlined from '@mui/icons-material/FolderOpenOutlined';
import PlayArrowOutlined from '@mui/icons-material/PlayArrowOutlined';
import type { HubDiffReport } from '@manage-skills/core';
import { useDataStore } from '../../store';
import { chooseHubDir, exportReport, runHubDiff } from './service';

interface SectionProps {
  title: string;
  entries: HubDiffReport['onlyInHub'];
}

function Section({ title, entries }: SectionProps) {
  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Typography variant="subtitle2" sx={{ mb: 1 }}>
        {title}（{entries.length}）
      </Typography>
      {entries.length === 0 ? (
        <Typography variant="body2" color="text.secondary">
          无
        </Typography>
      ) : (
        <Stack spacing={1}>
          {entries.map((entry) => (
            <Box key={entry.skillName} sx={{ borderBottom: 1, borderColor: 'divider', pb: 1 }}>
              <Typography variant="body2" sx={{ fontWeight: 500 }}>
                {entry.skillName}
              </Typography>
              <Stack direction="row" spacing={0.5} sx={{ mt: 0.5, flexWrap: 'wrap', gap: 0.5 }}>
                {entry.hub && <Chip size="small" variant="outlined" label={`hub · ${entry.hub.path}`} />}
                {entry.spokes.map((spoke) => (
                  <Chip
                    key={`${spoke.instanceId}-${spoke.path}`}
                    size="small"
                    variant="outlined"
                    label={`${spoke.agent} · ${spoke.path}`}
                  />
                ))}
              </Stack>
            </Box>
          ))}
        </Stack>
      )}
    </Paper>
  );
}

/** 差异报告：选择本地 hub 目录，运行 hub-and-spoke 对比并导出 md/json。 */
export function HubDiffView() {
  const skills = useDataStore((state) => state.skills);
  const [hubRoot, setHubRoot] = useState('');
  const [full, setFull] = useState(false);
  const [report, setReport] = useState<HubDiffReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const onChoose = async (): Promise<void> => {
    setError('');
    try {
      const selected = await chooseHubDir();
      if (selected) {
        setHubRoot(selected);
        setReport(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const onRun = async (): Promise<void> => {
    setError('');
    setMessage('');
    setLoading(true);
    try {
      setReport(await runHubDiff(hubRoot, skills, full));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const onExport = async (format: 'md' | 'json'): Promise<void> => {
    if (!report) return;
    setError('');
    try {
      const file = await exportReport(report, format);
      setMessage(`已导出：${file}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <Stack spacing={2}>
      <Paper variant="outlined" sx={{ p: 2 }}>
        <Stack spacing={1.5}>
          <Stack direction="row" spacing={1} alignItems="center" sx={{ flexWrap: 'wrap' }}>
            <Button size="small" variant="outlined" startIcon={<FolderOpenOutlined />} onClick={() => void onChoose()}>
              选择本地 hub 目录
            </Button>
            <Typography variant="body2" color="text.secondary" sx={{ wordBreak: 'break-all' }}>
              {hubRoot || '未选择（远程 git hub 请使用 CLI diff）'}
            </Typography>
          </Stack>
          <FormControlLabel
            control={<Switch size="small" checked={full} onChange={(event) => setFull(event.target.checked)} />}
            label={<Typography variant="body2">附带技能正文（报告体积更大）</Typography>}
          />
          <Stack direction="row" spacing={1}>
            <Button
              size="small"
              variant="contained"
              startIcon={<PlayArrowOutlined />}
              onClick={() => void onRun()}
              disabled={loading || !hubRoot || skills.length === 0}
            >
              运行对比
            </Button>
            <Button size="small" variant="outlined" onClick={() => void onExport('md')} disabled={!report}>
              导出 Markdown
            </Button>
            <Button size="small" variant="outlined" onClick={() => void onExport('json')} disabled={!report}>
              导出 JSON
            </Button>
          </Stack>
        </Stack>
      </Paper>

      {message && <Alert severity="success">{message}</Alert>}
      {error && <Alert severity="error">{error}</Alert>}

      {report && (
        <>
          <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }}>
            <Chip label={`仅在 hub ${report.counts.onlyInHub}`} />
            <Chip label={`仅在 agent ${report.counts.onlyInSpoke}`} />
            <Chip label={`同名不同内容 ${report.counts.drift}`} />
            <Chip label={`合计 ${report.counts.total}`} />
            <Chip variant="outlined" label={`布局 ${report.layout}`} />
          </Stack>
          <Section title="仅在权威库（only-in-hub）" entries={report.onlyInHub} />
          <Section title="仅在 agent 实例（only-in-spoke）" entries={report.onlyInSpoke} />
          <Section title="同名不同内容（drift）" entries={report.drift} />
        </>
      )}
    </Stack>
  );
}