import { useCallback, useEffect, useState, type ReactElement } from 'react';
import {
  Alert,
  Box,
  Button,
  LinearProgress,
  Paper,
  Stack,
  Typography,
} from '@mui/material';
import CompareArrowsOutlined from '@mui/icons-material/CompareArrowsOutlined';
import ContentCopyOutlined from '@mui/icons-material/ContentCopyOutlined';
import ErrorOutlineOutlined from '@mui/icons-material/ErrorOutlineOutlined';
import LinkOffOutlined from '@mui/icons-material/LinkOffOutlined';
import UpdateOutlined from '@mui/icons-material/UpdateOutlined';
import { buildAuditReport, type AuditReport, type FindingKind } from '@manage-skills/core';
import { loadHistoryData } from '../../api/history';
import { useDataStore, useUiStore } from '../../store';
import { buildAuditGroups, type AuditGroup } from './audit-groups';

const ICONS: Record<FindingKind, ReactElement> = {
  drift: <CompareArrowsOutlined />,
  dup: <ContentCopyOutlined />,
  invalid: <ErrorOutlineOutlined />,
  'name-path-conflict': <LinkOffOutlined />,
  'version-drift': <UpdateOutlined />,
  similar: <CompareArrowsOutlined />,
};

/** 审计汇总：五类检测分组，点击跳转到技能列表并按路径聚焦。 */
export function AuditView() {
  const skills = useDataStore((state) => state.skills);
  const setView = useUiStore((state) => state.setView);
  const setSearch = useUiStore((state) => state.setSearch);
  const setFilters = useUiStore((state) => state.setFilters);
  const setAuditFocus = useUiStore((state) => state.setAuditFocus);

  const [report, setReport] = useState<AuditReport | null>(null);
  const [groups, setGroups] = useState<AuditGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const run = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError('');
    try {
      const { entries } = await loadHistoryData();
      const next = await buildAuditReport(skills, { history: entries });
      setReport(next);
      setGroups(buildAuditGroups(next));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [skills]);

  useEffect(() => {
    void run();
  }, [run]);

  const openGroup = (group: AuditGroup): void => {
    // 状态可映射的类别同步状态筛选，避免列表已聚焦但筛选器仍显示「全部状态」。
    setSearch('');
    setFilters({ source: '', state: group.kind === 'invalid' ? 'invalid' : '', tags: [] });
    setAuditFocus({ kind: group.kind, label: group.label, paths: group.paths });
    setView('skills');
  };

  return (
    <Stack spacing={2}>
      <Stack direction="row" spacing={1} alignItems="center" sx={{ flexWrap: 'wrap' }}>
        <Typography variant="body2" color="text.secondary">
          {report ? `检测于 ${new Date(report.generatedAt).toLocaleString('zh-CN', { hour12: false })}` : '尚未运行'}
        </Typography>
        <Button size="small" variant="outlined" onClick={() => void run()} disabled={loading}>
          重新检测
        </Button>
        {report && <Typography variant="body2" color="text.secondary">共 {report.total} 条</Typography>}
      </Stack>

      {loading && <LinearProgress />}
      {error && <Alert severity="error">{error}</Alert>}

      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 1.5 }}>
        {groups.map((group) => {
          const count = group.findings.length;
          return (
            <Paper
              key={group.kind}
              variant="outlined"
              sx={{
                p: 2,
                cursor: count > 0 ? 'pointer' : 'default',
                transition: 'border-color 0.15s, background-color 0.15s',
                '&:hover': count > 0 ? { borderColor: 'var(--msk-border-strong)', bgcolor: 'action.hover' } : undefined,
              }}
              onClick={() => {
                if (count > 0) openGroup(group);
              }}
            >
              <Stack direction="row" spacing={1} alignItems="center" sx={{ color: 'text.secondary' }}>
                {ICONS[group.kind]}
                <Typography variant="subtitle2" color="text.primary">
                  {group.label}
                </Typography>
              </Stack>
              <Typography
                variant="h4"
                sx={{ mt: 0.5, fontWeight: 600, color: count > 0 ? 'warning.main' : 'text.primary' }}
              >
                {count}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {group.description}
              </Typography>
              {count > 0 && (
                <Typography variant="caption" color="primary" sx={{ display: 'block', mt: 0.5 }}>
                  查看 {group.paths.length} 个技能 →
                </Typography>
              )}
            </Paper>
          );
        })}
      </Box>

      <Alert severity="info">
        版本未升号的处理建议：确认改动后执行 manage-skills version bump &lt;技能名&gt; --note &quot;原因&quot;。
        桌面端只读展示，不写入技能文件。
      </Alert>
    </Stack>
  );
}