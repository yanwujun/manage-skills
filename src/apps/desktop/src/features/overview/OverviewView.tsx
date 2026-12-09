import { Box, Button, Chip, LinearProgress, Paper, Stack, Typography } from '@mui/material';
import CompareArrowsOutlined from '@mui/icons-material/CompareArrowsOutlined';
import ErrorOutlineOutlined from '@mui/icons-material/ErrorOutlineOutlined';
import HistoryToggleOffOutlined from '@mui/icons-material/HistoryToggleOffOutlined';
import HubOutlined from '@mui/icons-material/HubOutlined';
import Inventory2Outlined from '@mui/icons-material/Inventory2Outlined';
import PsychologyOutlined from '@mui/icons-material/PsychologyOutlined';
import SearchOffOutlined from '@mui/icons-material/SearchOffOutlined';
import SmartToyOutlined from '@mui/icons-material/SmartToyOutlined';
import SyncOutlined from '@mui/icons-material/SyncOutlined';
import TerminalOutlined from '@mui/icons-material/TerminalOutlined';
import VisibilityOffOutlined from '@mui/icons-material/VisibilityOffOutlined';
import WebhookOutlined from '@mui/icons-material/WebhookOutlined';
import { useMemo, type ReactNode } from 'react';
import { useDataStore, useUiStore, VIEW_LABELS, type ViewKey } from '../../store';
import { buildOverviewCounts } from './counts';

interface OverviewViewProps {
  queueCount: number;
  loading: boolean;
  onScan: () => void;
}

interface StatCardProps {
  label: string;
  value: string | number;
  hint?: string;
  icon?: ReactNode;
  onClick?: () => void;
  tone?: 'default' | 'warning' | 'error';
}

function StatCard({ label, value, hint, icon, onClick, tone = 'default' }: StatCardProps) {
  return (
    <Paper
      variant="outlined"
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={
        onClick
          ? (event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      sx={{
        p: 2,
        cursor: onClick ? 'pointer' : 'default',
        transition: 'border-color 0.15s, background-color 0.15s',
        '&:hover': onClick ? { borderColor: 'var(--msk-border-strong)', bgcolor: 'action.hover' } : undefined,
        '&:focus-visible': onClick
          ? { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 1 }
          : undefined,
      }}
    >
      <Stack direction="row" spacing={1} alignItems="center" sx={{ color: 'text.secondary' }}>
        {icon}
        <Typography variant="caption">{label}</Typography>
      </Stack>
      <Typography
        variant="h4"
        sx={{
          mt: 0.5,
          fontWeight: 600,
          color: tone === 'error' ? 'error.main' : tone === 'warning' ? 'warning.main' : 'text.primary',
        }}
      >
        {value}
      </Typography>
      {hint && (
        <Typography variant="caption" color="text.secondary">
          {hint}
        </Typography>
      )}
    </Paper>
  );
}

/** 概览：一屏可扫的资产计数与快捷入口，不触发向量计算。 */
export function OverviewView({ queueCount, loading, onScan }: OverviewViewProps) {
  const skills = useDataStore((state) => state.skills);
  const resources = useDataStore((state) => state.readOnlyResources);
  const setView = useUiStore((state) => state.setView);
  const setSearch = useUiStore((state) => state.setSearch);
  const setFilters = useUiStore((state) => state.setFilters);
  const setAuditFocus = useUiStore((state) => state.setAuditFocus);
  const setCompareTab = useUiStore((state) => state.setCompareTab);

  const counts = useMemo(
    () => buildOverviewCounts(skills, resources, queueCount),
    [skills, resources, queueCount],
  );

  const openView = (view: ViewKey): void => setView(view);

  const openSkillPaths = (
    label: string,
    paths: string[],
    state: '' | 'invalid' | 'stale' = '',
  ): void => {
    setSearch('');
    setFilters({ source: '', state, tags: [] });
    setAuditFocus({ kind: label, label, paths });
    setView('skills');
  };

  const resourceEntries: Array<{ key: ViewKey; label: string; value: number; icon: ReactNode }> = [
    {
      key: 'skills',
      label: VIEW_LABELS.skills,
      value: counts.skills,
      icon: <Inventory2Outlined fontSize="small" />,
    },
    {
      key: 'commands',
      label: VIEW_LABELS.commands,
      value: counts.resources.commands,
      icon: <TerminalOutlined fontSize="small" />,
    },
    {
      key: 'memory',
      label: VIEW_LABELS.memory,
      value: counts.resources.memory,
      icon: <PsychologyOutlined fontSize="small" />,
    },
    {
      key: 'mcp',
      label: VIEW_LABELS.mcp,
      value: counts.resources.mcp,
      icon: <HubOutlined fontSize="small" />,
    },
    {
      key: 'hooks',
      label: VIEW_LABELS.hooks,
      value: counts.resources.hooks,
      icon: <WebhookOutlined fontSize="small" />,
    },
    {
      key: 'subagents',
      label: VIEW_LABELS.subagents,
      value: counts.resources.subagents,
      icon: <SmartToyOutlined fontSize="small" />,
    },
  ];

  const firstRun = !loading && counts.skills === 0;

  return (
    <Stack spacing={2}>
      {loading && <LinearProgress />}

      {firstRun ? (
        <Paper variant="outlined" sx={{ p: 4, textAlign: 'center' }}>
          <SearchOffOutlined sx={{ fontSize: 40, color: 'text.disabled', mb: 1 }} />
          <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
            还没有技能索引
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            第一次使用先扫描本机的 Agent 目录，扫描只读取 `SKILL.md`，不会修改任何文件。
          </Typography>
          <Button variant="contained" size="small" sx={{ mt: 2 }} onClick={onScan} disabled={loading}>
            开始扫描
          </Button>
        </Paper>
      ) : (
        <>
          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 1.5 }}>
            {resourceEntries.map((entry) => (
              <StatCard
                key={entry.key}
                label={entry.label}
                value={entry.value}
                onClick={() => openView(entry.key)}
                icon={entry.icon}
              />
            ))}
          </Box>

          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: 1.5 }}>
            <StatCard
              label="同名加载冲突"
              value={counts.conflicts}
              hint={counts.conflicts > 0 ? '点击逐条选边' : '未发现冲突'}
              icon={<CompareArrowsOutlined fontSize="small" />}
              onClick={() => {
                setCompareTab('conflicts');
                openView('conflicts');
              }}
              tone={counts.conflicts > 0 ? 'warning' : 'default'}
            />
            <StatCard
              label="待执行同步"
              value={counts.queue}
              hint={counts.queue > 0 ? '点击查看同步队列' : '队列为空'}
              icon={<SyncOutlined fontSize="small" />}
              onClick={() => openView('sync')}
            />
            <StatCard
              label="无效技能"
              value={counts.invalid}
              hint="frontmatter 无法解析"
              icon={<ErrorOutlineOutlined fontSize="small" />}
              onClick={() =>
                openSkillPaths(
                  '无效技能',
                  skills.filter((record) => record.status === 'invalid').map((record) => record.path),
                  'invalid',
                )
              }
              tone={counts.invalid > 0 ? 'error' : 'default'}
            />
            <StatCard
              label="内容已过期"
              value={counts.stale}
              hint="源文件已变化"
              icon={<HistoryToggleOffOutlined fontSize="small" />}
              onClick={() =>
                openSkillPaths(
                  '内容已过期',
                  skills.filter((record) => record.stale).map((record) => record.path),
                  'stale',
                )
              }
              tone={counts.stale > 0 ? 'warning' : 'default'}
            />
            <StatCard
              label="待审技能"
              value={counts.unreviewed}
              hint="来自源仓库且未审阅"
              icon={<VisibilityOffOutlined fontSize="small" />}
              onClick={() =>
                openSkillPaths('待审技能', skills.filter((record) => record.unreviewed).map((record) => record.path))
              }
              tone={counts.unreviewed > 0 ? 'warning' : 'default'}
            />
          </Box>

          <Chip
            size="small"
            variant="outlined"
            label={`当前共 ${counts.skills} 个技能`}
            sx={{ alignSelf: 'flex-start' }}
          />
        </>
      )}
    </Stack>
  );
}