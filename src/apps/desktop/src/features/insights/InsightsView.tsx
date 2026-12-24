import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Divider,
  LinearProgress,
  List,
  ListItem,
  ListItemText,
  MenuItem,
  Paper,
  Select,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import type {
  AgentId,
  ReadOnlyResource,
  SkillRecord,
} from '@manage-skills/core';
import { useDataStore } from '../../store';
import { readTextFile } from '../../api/fs';
import { ResourceDetailDrawer } from '../catalog/ResourceDetailDrawer';
import { SkillDetailDrawer } from '../catalog/SkillDetailDrawer';
import { WordCloud } from './WordCloud';
import {
  aggregateTerms,
  DEFAULT_STOPWORDS,
  normalizeStopwords,
  tokenize,
  type InsightDoc,
  type TermSource,
  type TermStat,
} from './terms';
import { loadIgnoredStopwords, saveIgnoredStopwords } from './stopword-prefs';
import { computeInsightError } from './insight-error';

type SourceScope = TermSource | 'all';

const SOURCE_LABELS: Record<SourceScope, string> = {
  all: '全部',
  skills: '技能',
  commands: '指令',
  memory: '记忆',
};

const AGENT_LABELS: Record<AgentId, string> = {
  'claude-code': 'Claude Code',
  cursor: 'Cursor',
  codex: 'Codex',
  hermes: 'Hermes',
  custom: '自定义',
};

interface LoadedDoc {
  source: TermSource;
  path: string;
  label: string;
  agent: AgentId;
  text: string;
  tokens: Set<string>;
  record?: SkillRecord;
  resource?: ReadOnlyResource;
}

interface CachedResult {
  docs: LoadedDoc[];
  failed: number;
}

interface Target {
  source: TermSource;
  path: string;
  label: string;
  agent: AgentId;
  mtimeMs: number;
  size: number;
  record?: SkillRecord;
  resource?: ReadOnlyResource;
}

const ANALYSIS_MAX_BYTES = 2 * 1024 * 1024;
const CONCURRENCY = 6;
const cache = new Map<string, CachedResult>();

function signatureOf(targets: Target[]): string {
  return targets
    .map((target) => `${target.source}:${target.path}:${target.mtimeMs}:${target.size}`)
    .sort()
    .join('\n');
}

/** 主题分布：从技能、指令与记忆正文提取高频词生成词云，点词查看相关文档。 */
export function InsightsView() {
  const skills = useDataStore((state) => state.skills);
  const resources = useDataStore((state) => state.readOnlyResources);

  const [sourceScope, setSourceScope] = useState<SourceScope>('all');
  const [agent, setAgent] = useState<AgentId | ''>('');
  const [revision, setRevision] = useState(0);
  const [docs, setDocs] = useState<LoadedDoc[]>([]);
  const [ignoredWords, setIgnoredWords] = useState<string[]>([]);
  const [showIgnored, setShowIgnored] = useState(false);
  const [selectedTerm, setSelectedTerm] = useState<TermStat | null>(null);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [error, setError] = useState('');
  const [selectedSkill, setSelectedSkill] = useState<SkillRecord | null>(null);
  const [selectedResource, setSelectedResource] = useState<ReadOnlyResource | null>(null);
  const runId = useRef(0);

  const targets = useMemo<Target[]>(() => {
    const list: Target[] = [];
    if (sourceScope === 'all' || sourceScope === 'skills') {
      for (const record of skills) {
        if (record.stale || record.status === 'invalid') continue;
        if (agent && record.agent !== agent) continue;
        list.push({
          source: 'skills',
          path: record.path,
          label: record.frontmatter.name ?? record.relativePath,
          agent: record.agent,
          mtimeMs: record.mtimeMs,
          size: record.size,
          record,
        });
      }
    }
    if (sourceScope === 'all' || sourceScope === 'commands' || sourceScope === 'memory') {
      for (const resource of resources) {
        if (resource.kind !== 'commands' && resource.kind !== 'memory') continue;
        if (sourceScope !== 'all' && resource.kind !== sourceScope) continue;
        if (agent && resource.agent !== agent) continue;
        list.push({
          source: resource.kind,
          path: resource.path,
          label: resource.name,
          agent: resource.agent,
          mtimeMs: resource.mtimeMs,
          size: resource.size,
          resource,
        });
      }
    }
    return list;
  }, [skills, resources, sourceScope, agent]);

  const agentOptions = useMemo(() => {
    const set = new Set<AgentId>();
    if (sourceScope === 'all' || sourceScope === 'skills') {
      for (const record of skills) set.add(record.agent);
    }
    if (sourceScope === 'all' || sourceScope === 'commands' || sourceScope === 'memory') {
      for (const resource of resources) {
        if (resource.kind !== 'commands' && resource.kind !== 'memory') continue;
        if (sourceScope !== 'all' && resource.kind !== sourceScope) continue;
        set.add(resource.agent);
      }
    }
    return [...set].sort((a, b) => AGENT_LABELS[a].localeCompare(AGENT_LABELS[b]));
  }, [skills, resources, sourceScope]);

  // 切换范围后，已选 Agent 可能不再存在，回落到「全部来源」，避免空结果。
  useEffect(() => {
    if (agent && !agentOptions.includes(agent)) setAgent('');
  }, [agent, agentOptions]);

  useEffect(() => {
    let active = true;
    void loadIgnoredStopwords().then((words) => {
      if (active) setIgnoredWords(words);
    });
    return () => {
      active = false;
    };
  }, []);

  const stopwords = useMemo(
    () => new Set([...DEFAULT_STOPWORDS, ...ignoredWords]),
    [ignoredWords],
  );

  const terms = useMemo(
    () =>
      aggregateTerms(
        docs.map<InsightDoc>((doc) => ({ source: doc.source, text: doc.text })),
        { stopwords },
      ),
    [docs, stopwords],
  );

  useEffect(() => {
    const total = targets.length;
    if (total === 0) {
      setDocs([]);
      setSelectedTerm(null);
      setProgress({ done: 0, total: 0 });
      setLoading(false);
      setError('');
      return;
    }

    const key = `${sourceScope}|${agent}|${signatureOf(targets)}`;
    const cached = cache.get(key);
    if (cached) {
      setDocs(cached.docs);
      setSelectedTerm(null);
      setProgress({ done: total, total });
      setLoading(false);
      // 缓存命中同步恢复失败态；成功且无失败时清除旧错误
      setError(computeInsightError(cached.docs, cached.failed));
      return;
    }

    const currentRun = runId.current + 1;
    runId.current = currentRun;
    let cancelled = false;

    const load = async (): Promise<void> => {
      setLoading(true);
      setError('');
      setProgress({ done: 0, total });
      const queue = [...targets];
      const loadedDocs: LoadedDoc[] = [];
      let failed = 0;
      let done = 0;

      const worker = async (): Promise<void> => {
        for (;;) {
          const target = queue.shift();
          if (!target || cancelled) return;
          try {
            if (target.size <= ANALYSIS_MAX_BYTES) {
              const text = await readTextFile(target.path);
              loadedDocs.push({
                source: target.source,
                path: target.path,
                label: target.label,
                agent: target.agent,
                text,
                tokens: new Set(tokenize(text)),
                ...(target.record ? { record: target.record } : {}),
                ...(target.resource ? { resource: target.resource } : {}),
              });
            } else {
              failed += 1;
            }
          } catch {
            failed += 1;
          }
          done += 1;
          if (done % 5 === 0 || done === total) {
            setProgress({ done, total });
          }
        }
      };

      await Promise.all(
        Array.from({ length: Math.min(CONCURRENCY, total) }, () => worker()),
      );
      if (cancelled || runId.current !== currentRun) return;

      cache.set(key, { docs: loadedDocs, failed });
      setDocs(loadedDocs);
      setSelectedTerm(null);
      setLoading(false);
      setError(computeInsightError(loadedDocs, failed));
    };

    void load();
    return () => {
      cancelled = true;
    };
    // revision 用于「刷新」时跳过缓存重新读取
  }, [targets, sourceScope, agent, revision]);

  // 词被忽略后，当前选中项可能已不存在，收起详情。
  useEffect(() => {
    if (selectedTerm && !terms.some((term) => term.term === selectedTerm.term)) {
      setSelectedTerm(null);
    }
  }, [terms, selectedTerm]);

  const applyIgnored = (next: string[]): void => {
    setIgnoredWords(next);
    void saveIgnoredStopwords(next).catch((error: unknown) => {
      setError(
        `忽略列表保存失败：${error instanceof Error ? error.message : String(error)}`,
      );
    });
  };

  const handleIgnoreTerm = (term: string): void => {
    if (ignoredWords.includes(term)) return;
    applyIgnored(normalizeStopwords([...ignoredWords, term]));
    setSelectedTerm(null);
  };

  const handleRestoreTerm = (term: string): void => {
    applyIgnored(ignoredWords.filter((word) => word !== term));
  };

  const matchingDocs = useMemo(() => {
    if (!selectedTerm) return [];
    return docs.filter((doc) => doc.tokens.has(selectedTerm.term)).slice(0, 100);
  }, [docs, selectedTerm]);

  const topTerms = terms.slice(0, 12);

  return (
    <Stack spacing={2}>
      <Stack direction="row" spacing={1.5} alignItems="center" sx={{ flexWrap: 'wrap' }}>
        <ToggleButtonGroup
          size="small"
          exclusive
          value={sourceScope}
          onChange={(_, value: SourceScope | null) => {
            if (value) setSourceScope(value);
          }}
        >
          {(Object.keys(SOURCE_LABELS) as SourceScope[]).map((key) => (
            <ToggleButton key={key} value={key}>
              {SOURCE_LABELS[key]}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
        <Select
          size="small"
          value={agent}
          displayEmpty
          sx={{ minWidth: 150 }}
          onChange={(event) => setAgent(event.target.value as AgentId | '')}
        >
          <MenuItem value="">全部来源</MenuItem>
          {agentOptions.map((option) => (
            <MenuItem key={option} value={option}>
              {AGENT_LABELS[option]}
            </MenuItem>
          ))}
        </Select>
        <Button
          size="small"
          variant="outlined"
          disabled={loading || targets.length === 0}
          onClick={() => {
            cache.clear();
            setRevision((value) => value + 1);
          }}
        >
          重新统计
        </Button>
        <Typography variant="caption" color="text.secondary">
          {loading
            ? `正在读取 ${progress.done} / ${progress.total} 个文件…`
            : `已读取 ${docs.length} 个文件 · 提取 ${terms.length} 个主题词`}
        </Typography>
      </Stack>

      {loading && <LinearProgress />}
      {error && (
        <Alert severity="warning" onClose={() => setError('')}>
          {error}
        </Alert>
      )}

      <Paper variant="outlined" sx={{ p: 1.5 }}>
        <WordCloud
          terms={terms}
          onSelect={(term) => setSelectedTerm(term)}
          emptyText={loading ? '正在统计…' : '暂无可展示的主题词，先扫描技能或增加指令/记忆文件'}
        />
      </Paper>

      {topTerms.length > 0 && (
        <Stack direction="row" spacing={0.75} sx={{ flexWrap: 'wrap', gap: 0.75 }}>
          <Typography variant="caption" color="text.secondary" sx={{ mr: 0.5, alignSelf: 'center' }}>
            高频词
          </Typography>
          {topTerms.map((term) => (
            <Chip
              key={term.term}
              size="small"
              label={`${term.term} · ${term.count}`}
              color={selectedTerm?.term === term.term ? 'primary' : 'default'}
              variant={selectedTerm?.term === term.term ? 'filled' : 'outlined'}
              onClick={() => setSelectedTerm(term)}
            />
          ))}
        </Stack>
      )}

      {ignoredWords.length > 0 && (
        <Stack spacing={1}>
          <Stack direction="row" spacing={1} alignItems="center">
            <Typography variant="caption" color="text.secondary">
              已忽略 {ignoredWords.length} 个词
            </Typography>
            <Button size="small" color="inherit" onClick={() => setShowIgnored((value) => !value)}>
              {showIgnored ? '收起' : '管理'}
            </Button>
          </Stack>
          {showIgnored && (
            <Paper variant="outlined" sx={{ p: 1.5 }}>
              <Stack direction="row" spacing={0.75} sx={{ flexWrap: 'wrap', gap: 0.75 }}>
                {ignoredWords.map((word) => (
                  <Chip
                    key={word}
                    size="small"
                    label={word}
                    onDelete={() => handleRestoreTerm(word)}
                  />
                ))}
              </Stack>
            </Paper>
          )}
        </Stack>
      )}

      {selectedTerm && (
        <Paper variant="outlined" sx={{ p: 1.5 }}>
          <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
            <Typography variant="subtitle2">
              「{selectedTerm.term}」出现在 {selectedTerm.docs} 个文档中
            </Typography>
            <Button
              size="small"
              color="warning"
              onClick={() => handleIgnoreTerm(selectedTerm.term)}
            >
              忽略此词
            </Button>
            <Button size="small" color="inherit" onClick={() => setSelectedTerm(null)}>
              收起
            </Button>
          </Stack>
          {matchingDocs.length === 0 ? (
            <Typography variant="body2" color="text.secondary">
              没有匹配的文档（文档可能已被移动或删除）。
            </Typography>
          ) : (
            <List dense disablePadding>
              {matchingDocs.map((doc, index) => (
                <Box key={doc.path}>
                  {index > 0 && <Divider component="li" />}
                  <ListItem
                    disableGutters
                    secondaryAction={
                      <Button
                        size="small"
                        onClick={() => {
                          if (doc.record) setSelectedSkill(doc.record);
                          else if (doc.resource) setSelectedResource(doc.resource);
                        }}
                      >
                        打开
                      </Button>
                    }
                  >
                    <ListItemText
                      primary={doc.label}
                      secondary={`${SOURCE_LABELS[doc.source]} · ${AGENT_LABELS[doc.agent]} · ${doc.path}`}
                      primaryTypographyProps={{ noWrap: true }}
                      secondaryTypographyProps={{ noWrap: true, title: doc.path }}
                    />
                  </ListItem>
                </Box>
              ))}
            </List>
          )}
          {selectedTerm.docs > matchingDocs.length && (
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
              仅列出前 {matchingDocs.length} 个文档。
            </Typography>
          )}
        </Paper>
      )}

      <SkillDetailDrawer
        record={selectedSkill}
        open={Boolean(selectedSkill)}
        onClose={() => setSelectedSkill(null)}
      />
      <ResourceDetailDrawer
        item={selectedResource}
        open={Boolean(selectedResource)}
        onClose={() => setSelectedResource(null)}
      />
    </Stack>
  );
}