import { useEffect, useMemo, useState } from 'react';
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  LinearProgress,
  Paper,
  Slider,
  Stack,
  Typography,
} from '@mui/material';
import {
  effectiveTags,
  syncRecordExclusionReason,
  type SimilarityGroup,
  type SkillRecord,
} from '@manage-skills/core';
import ContentCopyOutlined from '@mui/icons-material/ContentCopyOutlined';
import { EmptyState } from '../../components/EmptyState';
import { useDataStore, useUiStore } from '../../store';
import { readTextFile } from '../../api/fs';
import { TagPanel } from '../catalog/TagPanel';
import { recordName } from '../sync/queue';
import { filterGroupsByTags, runSimilarityInWorker } from './similarity-client';
import { computeDesktopVectors, type DesktopVectors } from './embedding';
import { SimilarCompareDialog } from './SimilarCompareDialog';

function formatScore(score: number): string {
  return `${Math.round(score * 100)}%`;
}

export interface SimilarityGroupSummary {
  totalGroups: number;
  isEmpty: boolean;
  showSemanticSection: boolean;
}

/** 顶部计数与空状态同时覆盖词法组与语义组。 */
export function summarizeSimilarityGroups(
  visibleGroups: SimilarityGroup[],
  visibleSemanticGroups: SimilarityGroup[],
): SimilarityGroupSummary {
  return {
    totalGroups: visibleGroups.length + visibleSemanticGroups.length,
    isEmpty: visibleGroups.length === 0 && visibleSemanticGroups.length === 0,
    showSemanticSection: visibleSemanticGroups.length > 0,
  };
}

export interface SimilarityMemberCard {
  path: string;
  record: SkillRecord;
  name: string;
  tags: string[];
  queued: boolean;
  archiving: boolean;
}

/** 词法组与语义组共用的成员卡片视图数据。 */
export function listGroupMembers(
  group: SimilarityGroup,
  recordsByPath: Map<string, SkillRecord>,
  selections: Record<string, string>,
  archiveTargets: Record<string, string>,
): SimilarityMemberCard[] {
  return group.members.flatMap((memberPath) => {
    const record = recordsByPath.get(memberPath);
    if (!record) return [];
    const name = recordName(record);
    return [
      {
        path: memberPath,
        record,
        name,
        tags: effectiveTags(record),
        queued: selections[name] === record.path,
        archiving: archiveTargets[record.path] !== undefined,
      },
    ];
  });
}

export type QueueKeepPlan =
  | { kind: 'rejected'; notice: string }
  | { kind: 'queued'; name: string; archivePaths: string[]; notice: string };

/** 「保留并加入队列」的纯逻辑：同名副本跳过，组内改名副本待归档其 SKILL.md。 */
export function planQueueKeep(
  group: SimilarityGroup,
  record: SkillRecord,
  recordsByPath: Map<string, SkillRecord>,
): QueueKeepPlan {
  if (syncRecordExclusionReason(record)) {
    return { kind: 'rejected', notice: '该技能不可同步（只读来源、未审或已失效），未加入队列。' };
  }
  const name = recordName(record);
  const archivePaths: string[] = [];
  for (const memberPath of group.members) {
    if (memberPath === record.path) continue;
    const member = recordsByPath.get(memberPath);
    if (!member || recordName(member) === name) continue;
    archivePaths.push(member.path);
  }
  return {
    kind: 'queued',
    name,
    archivePaths,
    notice:
      `已将「${name}」（${record.agent}）加入同步队列` +
      (archivePaths.length > 0 ? `，并待归档 ${archivePaths.length} 个改名副本的 SKILL.md` : '') +
      '，尚未写入磁盘。',
  };
}

export function buildPairCompareTarget(
  group: SimilarityGroup,
  pair: SimilarityGroup['pairs'][number],
): { group: SimilarityGroup; a: string; b: string } {
  return { group, a: pair.a, b: pair.b };
}

export function SimilarView() {
  const skills = useDataStore((state) => state.skills);
  const ignoredPairs = useUiStore((state) => state.ignoredPairs);
  const ignorePair = useUiStore((state) => state.ignorePair);
  const unignorePair = useUiStore((state) => state.unignorePair);
  const threshold = useUiStore((state) => state.similarityThreshold);
  const setThreshold = useUiStore((state) => state.setSimilarityThreshold);
  const setSelection = useUiStore((state) => state.setSelection);
  const selections = useUiStore((state) => state.selections);
  const archiveTarget = useUiStore((state) => state.archiveTarget);
  const archiveTargets = useUiStore((state) => state.archiveTargets);

  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [groups, setGroups] = useState<SimilarityGroup[]>([]);
  const [semanticGroups, setSemanticGroups] = useState<SimilarityGroup[]>([]);
  const [vectorError, setVectorError] = useState('');
  const [vectorModel, setVectorModel] = useState('');
  const [computing, setComputing] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [detailRecord, setDetailRecord] = useState<SkillRecord | null>(null);
  const [compareTarget, setCompareTarget] = useState<{
    group: SimilarityGroup;
    a: string;
    b: string;
  } | null>(null);

  const eligibleSkills = useMemo(
    () => skills.filter((record) => !syncRecordExclusionReason(record)),
    [skills],
  );

  const recordsByPath = useMemo(
    () => new Map(eligibleSkills.map((record) => [record.path, record])),
    [eligibleSkills],
  );

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      if (eligibleSkills.length < 2) {
        setGroups([]);
        setSemanticGroups([]);
        return;
      }
      setComputing(true);
      setError('');
      try {
        const contents: Record<string, string> = {};
        for (const record of eligibleSkills) {
          try {
            contents[record.path] = await readTextFile(record.path);
          } catch {
            // 不可读文件跳过
          }
        }
        let vector: DesktopVectors | null = null;
        let nextVectorError = '';
        try {
          vector = await computeDesktopVectors(eligibleSkills);
        } catch (err) {
          nextVectorError = err instanceof Error ? err.message : String(err);
        }
        const result = await runSimilarityInWorker({
          records: eligibleSkills,
          contents,
          showThreshold: threshold,
          ignoredPairs,
          ...(vector
            ? {
                vectors: vector.vectors,
                vectorModel: vector.modelId,
                vectorDimension: vector.dimension,
                vectorThreshold: vector.threshold,
                vectorTopK: vector.topK,
                vectorMaxCandidates: vector.maxCandidates,
              }
            : {}),
        });
        if (!cancelled) {
          const sorted = [...result.groups].sort((a, b) => b.score - a.score);
          setGroups(sorted);
          setSemanticGroups(result.semanticGroups ?? []);
          setVectorError(result.vectorError ?? nextVectorError);
          setVectorModel(result.vectorModel ?? vector?.modelId ?? '');
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (!cancelled) setComputing(false);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [eligibleSkills, threshold, ignoredPairs]);

  const visibleGroups = useMemo(
    () => filterGroupsByTags(groups, recordsByPath, selectedTags),
    [groups, recordsByPath, selectedTags],
  );

  const visibleSemanticGroups = useMemo(
    () => filterGroupsByTags(semanticGroups, recordsByPath, selectedTags),
    [semanticGroups, recordsByPath, selectedTags],
  );

  const groupSummary = summarizeSimilarityGroups(visibleGroups, visibleSemanticGroups);

  const compareLeft = compareTarget ? (recordsByPath.get(compareTarget.a) ?? null) : null;
  const compareRight = compareTarget ? (recordsByPath.get(compareTarget.b) ?? null) : null;

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((item) => item !== tag) : [...prev, tag],
    );
  };

  /**
   * 保留该技能并入队：同名副本由同名冲突流程处理；组内改名副本仅入队「归档其 SKILL.md」。
   * 此处只修改内存中的意图，尚未写入磁盘。
   */
  const handleQueueKeep = (group: SimilarityGroup, record: SkillRecord) => {
    const plan = planQueueKeep(group, record, recordsByPath);
    if (plan.kind === 'rejected') {
      setNotice(plan.notice);
      return;
    }
    setSelection(plan.name, record.path);
    plan.archivePaths.forEach((memberPath) => archiveTarget(memberPath, record.path));
    setNotice(plan.notice);
  };

  /** 词法组与语义组共用的成员卡片渲染。 */
  const renderGroupMembers = (group: SimilarityGroup) => (
    <>
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
        参与技能（默认折叠正文）
      </Typography>
      <Stack spacing={1} sx={{ mb: 2 }}>
        {listGroupMembers(group, recordsByPath, selections, archiveTargets).map((member) => (
          <Paper key={member.path} variant="outlined" sx={{ p: 1.25 }}>
            <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={1} sx={{ flexWrap: 'wrap' }}>
              <Box sx={{ minWidth: 0 }}>
                <Stack direction="row" spacing={0.75} alignItems="center" sx={{ flexWrap: 'wrap' }}>
                  <Typography variant="subtitle2">{member.name}</Typography>
                  <Chip size="small" variant="outlined" label={member.record.agent} />
                  {member.archiving && <Chip size="small" color="warning" label="待归档" />}
                  {member.tags.map((tag) => (
                    <Chip key={tag} size="small" label={tag} />
                  ))}
                </Stack>
                <Typography variant="body2" color="text.secondary" noWrap>
                  {member.record.frontmatter.description ?? '—'}
                </Typography>
              </Box>
              <Stack direction="row" spacing={1}>
                <Button size="small" variant="outlined" onClick={() => setDetailRecord(member.record)}>
                  查看详情
                </Button>
                <Button
                  size="small"
                  variant={member.queued ? 'contained' : 'outlined'}
                  onClick={() => handleQueueKeep(group, member.record)}
                >
                  {member.queued ? '已在同步队列' : '保留并加入队列'}
                </Button>
              </Stack>
            </Stack>
          </Paper>
        ))}
      </Stack>
    </>
  );

  return (
    <Box>
      <Stack direction="row" spacing={2} alignItems="center" sx={{ mb: 1.5, flexWrap: 'wrap' }}>
        <Typography variant="body2" color="text.secondary">
          展示阈值：{threshold.toFixed(2)}
        </Typography>
        <Box sx={{ width: 180 }}>
          <Slider
            size="small"
            min={0.3}
            max={0.95}
            step={0.05}
            value={threshold}
            onChange={(_, value) => {
              if (typeof value === 'number') setThreshold(value);
            }}
            aria-label="相似度展示阈值"
          />
        </Box>
        <Typography variant="caption" color="text.secondary">
          共 {groupSummary.totalGroups} 组相似技能
          {ignoredPairs.length > 0 ? ` · 已忽略 ${ignoredPairs.length} 对` : ''}
        </Typography>
        {ignoredPairs.length > 0 && (
          <Button
            size="small"
            variant="text"
            onClick={() => ignoredPairs.forEach((key) => unignorePair(key))}
          >
            撤销全部忽略
          </Button>
        )}
      </Stack>

      <TagPanel
        skills={eligibleSkills}
        selectedTags={selectedTags}
        onToggleTag={toggleTag}
        onClearTags={() => setSelectedTags([])}
        label="按标签过滤相似组"
      />

      {computing && (
        <Box sx={{ my: 1.5 }}>
          <LinearProgress />
          <Typography variant="caption" color="text.secondary">
            正在后台 Worker 计算相似度…
          </Typography>
        </Box>
      )}
      {error && <Alert severity="error" sx={{ my: 1.5 }}>{error}</Alert>}
      {vectorError && (
        <Alert severity="warning" sx={{ my: 1.5 }}>
          向量信号不可用，已按词法展示：{vectorError}
        </Alert>
      )}
      {!vectorError && vectorModel && (
        <Alert severity="info" variant="outlined" sx={{ my: 1.5 }}>
          向量信号：{vectorModel}
        </Alert>
      )}
      {notice && (
        <Alert severity="info" sx={{ my: 1.5 }} onClose={() => setNotice('')}>
          {notice}
        </Alert>
      )}

      {!computing && groupSummary.isEmpty ? (
        <Box sx={{ mt: 2 }}>
          <EmptyState
            icon={<ContentCopyOutlined />}
            title="未发现近似重复"
            description={`当前展示阈值为 ${threshold.toFixed(2)}，所有技能相似度均低于该阈值${
              selectedTags.length > 0 ? '（或未匹配当前标签筛选）' : ''
            }。`}
            action={
              <>
                {threshold > 0.4 && (
                  <Button
                    size="small"
                    variant="outlined"
                    onClick={() => setThreshold(Number((threshold - 0.1).toFixed(2)))}
                  >
                    降低阈值至 {Math.max(0.3, threshold - 0.1).toFixed(2)}
                  </Button>
                )}
                {selectedTags.length > 0 && (
                  <Button size="small" variant="outlined" onClick={() => setSelectedTags([])}>
                    清除标签筛选
                  </Button>
                )}
              </>
            }
          />
        </Box>
      ) : (
        <Stack spacing={1.5}>
          {visibleGroups.map((group) => (
            <Accordion key={group.id} variant="outlined" disableGutters>
              <AccordionSummary>
                <Stack direction="row" spacing={1} alignItems="center" sx={{ width: '100%', flexWrap: 'wrap' }}>
                  <Chip
                    size="small"
                    color={group.score >= 0.8 ? 'warning' : 'default'}
                    label={`最高 ${formatScore(group.score)}`}
                  />
                  <Typography variant="subtitle2">
                    {group.members
                      .map((path) => recordsByPath.get(path)?.frontmatter.name ?? path)
                      .join(' / ')}
                  </Typography>
                  <Chip size="small" variant="outlined" label={`${group.members.length} 个技能`} />
                  {group.chained && (
                    <Chip size="small" color="info" variant="outlined" label="链式相似（非全互连）" />
                  )}
                  {group.hasVector && (
                    <Chip size="small" color="success" variant="outlined" label="含向量信号" />
                  )}
                </Stack>
              </AccordionSummary>
              <AccordionDetails>
                {group.chained && (
                  <Alert severity="info" sx={{ mb: 1.5 }}>
                    该组为链式相似：组内并非所有技能都两两相似，请结合下方两两分数逐对确认。
                  </Alert>
                )}

                {renderGroupMembers(group)}

                <Divider sx={{ my: 1.5 }} />
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
                  两两相似度明细
                </Typography>
                <Stack spacing={1}>
                  {group.pairs.map((pair) => {
                    const aName = recordsByPath.get(pair.a)?.frontmatter.name ?? pair.a;
                    const bName = recordsByPath.get(pair.b)?.frontmatter.name ?? pair.b;
                    return (
                      <Stack
                        key={`${pair.a}-${pair.b}`}
                        direction="row"
                        justifyContent="space-between"
                        alignItems="center"
                        spacing={1}
                        sx={{ flexWrap: 'wrap' }}
                      >
                        <Typography variant="body2">
                          {aName} ↔ {bName} · 总分 {formatScore(pair.score)}（描述 {formatScore(pair.descriptionScore)} / 正文 {formatScore(pair.bodyScore)}
                          {pair.vectorScore !== undefined ? ` / 向量 ${formatScore(pair.vectorScore)}` : ''}）
                          {pair.signals === 'both' && (
                            <Chip size="small" color="success" variant="outlined" label="语义+词法" sx={{ ml: 1 }} />
                          )}
                        </Typography>
                        <Stack direction="row" spacing={0.5}>
                          <Button
                            size="small"
                            variant="outlined"
                            onClick={() => setCompareTarget(buildPairCompareTarget(group, pair))}
                          >
                            并排对比
                          </Button>
                          <Button
                            size="small"
                            color="inherit"
                            onClick={() => ignorePair(pair.a, pair.b)}
                          >
                            标记不是重复
                          </Button>
                        </Stack>
                      </Stack>
                    );
                  })}
                </Stack>
              </AccordionDetails>
            </Accordion>
          ))}
        </Stack>
      )}

      {groupSummary.showSemanticSection && (
        <Box sx={{ mt: 3 }}>
          <Typography variant="subtitle1" sx={{ mb: 1 }}>
            语义相近（仅向量命中，默认排序不受影响）
          </Typography>
          <Stack spacing={1.5}>
            {visibleSemanticGroups.map((group) => (
              <Accordion key={`semantic:${group.id}`} variant="outlined" disableGutters>
                <AccordionSummary>
                  <Stack direction="row" spacing={1} alignItems="center" sx={{ width: '100%', flexWrap: 'wrap' }}>
                    <Chip size="small" color="success" label={`向量 ${formatScore(group.score)}`} />
                    <Typography variant="subtitle2">
                      {group.members
                        .map((path) => recordsByPath.get(path)?.frontmatter.name ?? path)
                        .join(' / ')}
                    </Typography>
                    <Chip size="small" variant="outlined" label="语义相近" />
                    {group.chained && (
                      <Chip size="small" color="info" variant="outlined" label="链式相似（非全互连）" />
                    )}
                  </Stack>
                </AccordionSummary>
                <AccordionDetails>
                  {group.chained && (
                    <Alert severity="info" sx={{ mb: 1.5 }}>
                      该组为链式相似：组内并非所有技能都两两相似，请结合下方两两分数逐对确认。
                    </Alert>
                  )}
                  {renderGroupMembers(group)}
                  <Divider sx={{ my: 1.5 }} />
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
                    两两相似度明细
                  </Typography>
                  <Stack spacing={1}>
                    {group.pairs.map((pair) => {
                      const aName = recordsByPath.get(pair.a)?.frontmatter.name ?? pair.a;
                      const bName = recordsByPath.get(pair.b)?.frontmatter.name ?? pair.b;
                      return (
                        <Stack
                          key={`${pair.a}-${pair.b}`}
                          direction="row"
                          justifyContent="space-between"
                          alignItems="center"
                          spacing={1}
                          sx={{ flexWrap: 'wrap' }}
                        >
                          <Typography variant="body2">
                            {aName} ↔ {bName} · 向量 {formatScore(pair.vectorScore ?? pair.score)}
                            {pair.descriptionScore > 0
                              ? `（描述 ${formatScore(pair.descriptionScore)} / 正文 ${formatScore(pair.bodyScore)}）`
                              : ''}
                          </Typography>
                          <Stack direction="row" spacing={0.5}>
                            <Button
                              size="small"
                              variant="outlined"
                              onClick={() => setCompareTarget(buildPairCompareTarget(group, pair))}
                            >
                              并排对比
                            </Button>
                            <Button size="small" color="inherit" onClick={() => ignorePair(pair.a, pair.b)}>
                              标记不是重复
                            </Button>
                          </Stack>
                        </Stack>
                      );
                    })}
                  </Stack>
                </AccordionDetails>
              </Accordion>
            ))}
          </Stack>
        </Box>
      )}

      <Dialog open={Boolean(detailRecord)} onClose={() => setDetailRecord(null)} maxWidth="sm" fullWidth>
        {detailRecord && (
          <>
            <DialogTitle>{detailRecord.frontmatter.name ?? detailRecord.relativePath}</DialogTitle>
            <DialogContent dividers>
              <Stack spacing={1}>
                <Typography variant="body2">来源：{detailRecord.agent}</Typography>
                <Typography variant="body2">路径：{detailRecord.path}</Typography>
                <Typography variant="body2">描述：{detailRecord.frontmatter.description ?? '—'}</Typography>
                <Typography variant="body2">内容 Hash：{detailRecord.hash}</Typography>
                <Stack direction="row" spacing={0.5} sx={{ flexWrap: 'wrap', gap: 0.5 }}>
                  {effectiveTags(detailRecord).map((tag) => (
                    <Chip key={tag} size="small" label={tag} />
                  ))}
                </Stack>
              </Stack>
            </DialogContent>
            <DialogActions>
              <Button onClick={() => setDetailRecord(null)}>关闭</Button>
            </DialogActions>
          </>
        )}
      </Dialog>
    {compareTarget && (
        <SimilarCompareDialog
          left={compareLeft}
          right={compareRight}
          leftQueued={
            compareLeft !== null && selections[recordName(compareLeft)] === compareLeft.path
          }
          rightQueued={
            compareRight !== null && selections[recordName(compareRight)] === compareRight.path
          }
          onClose={() => setCompareTarget(null)}
          onKeep={(record) => handleQueueKeep(compareTarget.group, record)}
          onIgnore={(a, b) => {
            ignorePair(a, b);
            setCompareTarget(null);
          }}
        />
      )}
    </Box>
  );
}
