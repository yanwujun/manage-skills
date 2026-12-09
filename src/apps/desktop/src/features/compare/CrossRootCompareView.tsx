import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogContent,
  DialogTitle,
  List,
  ListItem,
  ListItemButton,
  ListItemText,
  MenuItem,
  Paper,
  Select,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import {
  compareAgents,
  type AgentId,
  type CommonSkill,
  type SkillRecord,
} from '@manage-skills/core';
import { readTextForDisplay } from '../../api/fs';
import CompareArrowsOutlined from '@mui/icons-material/CompareArrowsOutlined';
import { EmptyState } from '../../components/EmptyState';
import { useDataStore, useUiStore } from '../../store';
import { SkillDetailDrawer } from '../catalog/SkillDetailDrawer';
import { SideBySideDiff } from './SideBySideDiff';

const AGENT_LABELS: Record<string, string> = {
  'claude-code': 'Claude Code',
  cursor: 'Cursor',
  codex: 'Codex',
  hermes: 'Hermes',
};

function agentLabel(agent: string): string {
  return AGENT_LABELS[agent] ?? agent;
}

function skillName(record: SkillRecord): string {
  return record.frontmatter.name ?? record.relativePath;
}

interface DiffState {
  loading: boolean;
  leftText: string | null;
  rightText: string | null;
  leftError?: string;
  rightError?: string;
}

function Section({
  title,
  count,
  children,
}: {
  title: string;
  count: number;
  children: ReactNode;
}) {
  return (
    <Paper variant="outlined" sx={{ p: 1.5 }}>
      <Typography variant="subtitle2" sx={{ mb: 1 }}>
        {title}（{count}）
      </Typography>
      {children}
    </Paper>
  );
}

/** 跨 Agent 技能清单对照与双栏文件对比。 */
export function CrossRootCompareView() {
  const skills = useDataStore((state) => state.skills);
  const left = useUiStore((state) => state.compareLeftAgent);
  const right = useUiStore((state) => state.compareRightAgent);
  const setCompareAgents = useUiStore((state) => state.setCompareAgents);
  const setView = useUiStore((state) => state.setView);
  const [search, setSearch] = useState('');
  const [detail, setDetail] = useState<{ record: SkillRecord; side: string } | null>(null);
  const [diffItem, setDiffItem] = useState<CommonSkill | null>(null);
  const [diff, setDiff] = useState<DiffState>({
    loading: false,
    leftText: null,
    rightText: null,
  });

  const agentOptions = useMemo(() => {
    const map = new Map<AgentId, number>();
    for (const record of skills) {
      if (record.origin === 'source' || record.stale) continue;
      map.set(record.agent, (map.get(record.agent) ?? 0) + 1);
    }
    return [...map.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([agent, count]) => ({ agent, count }));
  }, [skills]);

  useEffect(() => {
    if (agentOptions.length < 2) return;
    const valid = new Set(agentOptions.map((item) => item.agent));
    if (!left || !right || !valid.has(left) || !valid.has(right)) {
      setCompareAgents(agentOptions[0]!.agent, agentOptions[1]!.agent);
    }
  }, [agentOptions, left, right, setCompareAgents]);

  const result = useMemo(
    () => (left && right ? compareAgents(skills, left, right) : null),
    [skills, left, right],
  );

  useEffect(() => {
    if (!diffItem) return;
    const leftRecord = diffItem.left[0];
    const rightRecord = diffItem.right[0];
    if (!leftRecord || !rightRecord) return;
    let cancelled = false;
    setDiff({ loading: true, leftText: null, rightText: null });
    void Promise.allSettled([readTextForDisplay(leftRecord.path), readTextForDisplay(rightRecord.path)]).then(
      ([leftResult, rightResult]) => {
        if (cancelled) return;
        setDiff({
          loading: false,
          leftText: leftResult.status === 'fulfilled' ? leftResult.value : null,
          rightText: rightResult.status === 'fulfilled' ? rightResult.value : null,
          ...(leftResult.status === 'rejected'
            ? { leftError: leftResult.reason instanceof Error ? leftResult.reason.message : String(leftResult.reason) }
            : {}),
          ...(rightResult.status === 'rejected'
            ? { rightError: rightResult.reason instanceof Error ? rightResult.reason.message : String(rightResult.reason) }
            : {}),
        });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [diffItem]);

  const keyword = search.trim().toLowerCase();
  const matches = (record: SkillRecord): boolean =>
    !keyword || skillName(record).toLowerCase().includes(keyword);

  const onlyLeft = result?.onlyLeft.filter(matches) ?? [];
  const onlyRight = result?.onlyRight.filter(matches) ?? [];
  const common = result?.common.filter((item) => !keyword || item.name.toLowerCase().includes(keyword)) ?? [];

  if (agentOptions.length < 2) {
    return (
      <EmptyState
        icon={<CompareArrowsOutlined />}
        title="至少需要两个 Agent 根目录"
        description="当前只扫描到一个包含技能的 Agent 根目录，无法进行左右跨根对比。可在「设置」中补充扫描目录后重新扫描。"
        action={
          <Button size="small" variant="outlined" onClick={() => setView('settings')}>
            去设置
          </Button>
        }
      />
    );
  }

  return (
    <Stack spacing={1.5}>
      <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }} alignItems="center">
        <Select
          size="small"
          value={left}
          onChange={(event) => setCompareAgents(event.target.value as AgentId, right)}
          aria-label="左侧 Agent"
        >
          {agentOptions.map((item) => (
            <MenuItem key={item.agent} value={item.agent}>
              {agentLabel(item.agent)}（{item.count}）
            </MenuItem>
          ))}
        </Select>
        <Typography variant="body2" color="text.secondary">
          对比
        </Typography>
        <Select
          size="small"
          value={right}
          onChange={(event) => setCompareAgents(left, event.target.value as AgentId)}
          aria-label="右侧 Agent"
        >
          {agentOptions.map((item) => (
            <MenuItem key={item.agent} value={item.agent}>
              {agentLabel(item.agent)}（{item.count}）
            </MenuItem>
          ))}
        </Select>
        <TextField
          size="small"
          placeholder="搜索技能名…"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          sx={{ minWidth: 200 }}
        />
        <Typography variant="body2" color="text.secondary">
          仅左侧 {result?.onlyLeft.length ?? 0} · 仅右侧 {result?.onlyRight.length ?? 0} · 共有{' '}
          {result?.common.length ?? 0}
        </Typography>
      </Stack>

      <Section title={`仅 ${agentLabel(left)} 存在`} count={onlyLeft.length}>
        {onlyLeft.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            无
          </Typography>
        ) : (
          <List dense disablePadding sx={{ maxHeight: 220, overflow: 'auto' }}>
            {onlyLeft.map((record) => (
              <ListItemButton
                key={record.path}
                onClick={() => setDetail({ record, side: `仅 ${agentLabel(record.agent)}` })}
                divider
              >
                <ListItemText
                  primary={skillName(record)}
                  secondary={`${record.instanceId} · ${record.path}`}
                  primaryTypographyProps={{ noWrap: true }}
                  secondaryTypographyProps={{ noWrap: true }}
                />
              </ListItemButton>
            ))}
          </List>
        )}
      </Section>

      <Section title={`仅 ${agentLabel(right)} 存在`} count={onlyRight.length}>
        {onlyRight.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            无
          </Typography>
        ) : (
          <List dense disablePadding sx={{ maxHeight: 220, overflow: 'auto' }}>
            {onlyRight.map((record) => (
              <ListItemButton
                key={record.path}
                onClick={() => setDetail({ record, side: `仅 ${agentLabel(record.agent)}` })}
                divider
              >
                <ListItemText
                  primary={skillName(record)}
                  secondary={`${record.instanceId} · ${record.path}`}
                  primaryTypographyProps={{ noWrap: true }}
                  secondaryTypographyProps={{ noWrap: true }}
                />
              </ListItemButton>
            ))}
          </List>
        )}
      </Section>

      <Section title="两侧共有" count={common.length}>
        {common.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            无
          </Typography>
        ) : (
          <List dense disablePadding sx={{ maxHeight: 280, overflow: 'auto' }}>
            {common.map((item) =>
              item.sameContent ? (
                <ListItem key={item.name} divider>
                  <ListItemText
                    primary={item.name}
                    secondary={`${item.instances.join(' · ')} · 内容相同`}
                    primaryTypographyProps={{ noWrap: true }}
                    secondaryTypographyProps={{ noWrap: true }}
                  />
                  <Chip size="small" label="内容相同" />
                </ListItem>
              ) : (
                <ListItem
                  key={item.name}
                  divider
                  secondaryAction={
                    <Button size="small" variant="outlined" onClick={() => setDiffItem(item)}>
                      对比
                    </Button>
                  }
                >
                  <ListItemText
                    primary={item.name}
                    secondary={`${item.instances.join(' · ')} · 内容不同`}
                    primaryTypographyProps={{ noWrap: true }}
                    secondaryTypographyProps={{ noWrap: true }}
                  />
                </ListItem>
              ),
            )}
          </List>
        )}
      </Section>

      <SkillDetailDrawer
        record={detail?.record ?? null}
        open={Boolean(detail)}
        sideLabel={detail?.side}
        onClose={() => setDetail(null)}
      />

      <Dialog open={Boolean(diffItem)} onClose={() => setDiffItem(null)} maxWidth="xl" fullWidth>
        <DialogTitle>
          {diffItem?.name}
          <Button size="small" onClick={() => setDiffItem(null)} sx={{ float: 'right' }}>
            关闭
          </Button>
        </DialogTitle>
        <DialogContent dividers>
          {diff.loading ? (
            <Stack direction="row" spacing={1} alignItems="center">
              <CircularProgress size={18} />
              <Typography variant="body2">正在读取两侧文件…</Typography>
            </Stack>
          ) : diffItem ? (
            <SideBySideDiff
              left={{
                path: diffItem.left[0]?.path ?? '',
                text: diff.leftText,
                error: diff.leftError,
                mtimeMs: diffItem.left[0]?.mtimeMs,
                hash: diffItem.left[0]?.hash,
              }}
              right={{
                path: diffItem.right[0]?.path ?? '',
                text: diff.rightText,
                error: diff.rightError,
                mtimeMs: diffItem.right[0]?.mtimeMs,
                hash: diffItem.right[0]?.hash,
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </Stack>
  );
}