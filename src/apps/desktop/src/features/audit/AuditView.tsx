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
import HelpOutlineOutlined from '@mui/icons-material/HelpOutlineOutlined';
import LinkOffOutlined from '@mui/icons-material/LinkOffOutlined';
import UpdateOutlined from '@mui/icons-material/UpdateOutlined';
import {
  buildAuditReport,
  suppressionKeyForFinding,
  type AuditReport,
  type Finding,
  type FindingKind,
} from '@manage-skills/core';
import { loadHistoryData } from '../../api/history';
import { revealInFolder } from '../../api/fs';
import { useDataStore, useUiStore } from '../../store';
import { buildAuditGroups, type AuditGroup } from './audit-groups';

const ICONS: Record<FindingKind, ReactElement> = {
  drift: <CompareArrowsOutlined />,
  dup: <ContentCopyOutlined />,
  invalid: <ErrorOutlineOutlined />,
  'name-path-conflict': <LinkOffOutlined />,
  'version-drift': <UpdateOutlined />,
  unversioned: <HelpOutlineOutlined />,
  similar: <CompareArrowsOutlined />,
};

function severityColor(severity: AuditGroup['severity']): string {
  if (severity === 'error') return 'error.main';
  if (severity === 'warning') return 'warning.main';
  return 'text.primary';
}

/** 审计汇总：六类检测分组 + 逐条问题清单（忽略 / 复制建议 / 定位文件）。 */
export function AuditView() {
  const skills = useDataStore((state) => state.skills);
  const suppressions = useUiStore((state) => state.auditSuppressions);
  const suppressFinding = useUiStore((state) => state.suppressAuditFinding);
  const setView = useUiStore((state) => state.setView);
  const setSearch = useUiStore((state) => state.setSearch);
  const setFilters = useUiStore((state) => state.setFilters);
  const setAuditFocus = useUiStore((state) => state.setAuditFocus);

  const [report, setReport] = useState<AuditReport | null>(null);
  const [groups, setGroups] = useState<AuditGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const run = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError('');
    try {
      const { entries } = await loadHistoryData();
      const next = await buildAuditReport(skills, { history: entries, suppressions });
      setReport(next);
      setGroups(buildAuditGroups(next));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [skills, suppressions]);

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

  const ignore = (finding: Finding): void => {
    suppressFinding({
      key: suppressionKeyForFinding(finding),
      kind: finding.kind,
      sides: finding.sides.map((side) => ({ path: side.path, hash: side.hash })),
      createdAt: new Date().toISOString(),
    });
    setNotice('已忽略该审计结果，可在设置页撤销');
  };

  const copySuggestion = async (finding: Finding): Promise<void> => {
    try {
      await navigator.clipboard.writeText(finding.suggestion);
      setNotice('已复制处理建议');
    } catch (err) {
      setNotice(`复制失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const reveal = async (finding: Finding): Promise<void> => {
    const path = finding.sides[0]?.path;
    if (!path) return;
    try {
      await revealInFolder(path);
    } catch (err) {
      setNotice(`打开文件夹失败：${err instanceof Error ? err.message : String(err)}`);
    }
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
      {notice && (
        <Alert severity="info" onClose={() => setNotice('')}>
          {notice}
        </Alert>
      )}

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
                sx={{ mt: 0.5, fontWeight: 600, color: count > 0 ? severityColor(group.severity) : 'text.primary' }}
              >
                {count}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {group.description}
              </Typography>
              {group.reasonSummary && (
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
                  {group.reasonSummary}
                </Typography>
              )}
              {count > 0 && (
                <Typography variant="caption" color="primary" sx={{ display: 'block', mt: 0.5 }}>
                  查看 {group.paths.length} 个技能 →
                </Typography>
              )}
            </Paper>
          );
        })}
      </Box>

      {groups
        .filter((group) => group.findings.length > 0)
        .map((group) => (
          <Paper key={`findings-${group.kind}`} variant="outlined" sx={{ p: 1.5 }}>
            <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 0.5 }}>
              {ICONS[group.kind]}
              <Typography variant="subtitle2">
                {group.label} · {group.findings.length}
              </Typography>
            </Stack>
            {group.findings.map((finding) => (
              <Box
                key={finding.id}
                sx={{ pt: 1, mt: 1, borderTop: '1px solid', borderColor: 'divider' }}
              >
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                  {finding.title}
                </Typography>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                  {finding.message}
                </Typography>
                <Typography
                  variant="caption"
                  color="text.secondary"
                  sx={{ display: 'block', wordBreak: 'break-all' }}
                >
                  {finding.sides.map((side) => side.path).join('、')}
                </Typography>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
                  建议：{finding.suggestion}
                </Typography>
                <Stack direction="row" spacing={1} sx={{ mt: 0.5, flexWrap: 'wrap' }}>
                  <Button size="small" onClick={() => ignore(finding)}>
                    忽略
                  </Button>
                  <Button size="small" onClick={() => void copySuggestion(finding)}>
                    复制处理建议
                  </Button>
                  <Button size="small" onClick={() => void reveal(finding)}>
                    打开所在文件夹
                  </Button>
                </Stack>
              </Box>
            ))}
          </Paper>
        ))}

      <Alert severity="info">
        版本未升号的处理建议：确认改动后执行 manage-skills version bump &lt;技能名&gt; --note &quot;原因&quot;。
        其余条目可逐条忽略；桌面端不写入技能文件。
      </Alert>
    </Stack>
  );
}