/** 软件更新状态机：纯函数，便于单测覆盖全部迁移。 */

export type UpdatePhase =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'installing'
  | 'done'
  | 'error';

export interface UpdateProgress {
  downloaded: number;
  /** 服务端未返回总大小时为 null。 */
  total: number | null;
}

export interface AvailableUpdate {
  version: string;
  notes: string | null;
  publishedAt: string | null;
}

export interface UpdateState {
  phase: UpdatePhase;
  currentVersion: string;
  update: AvailableUpdate | null;
  progress: UpdateProgress | null;
  error: string | null;
  /** 开发模式等场景下更新能力不可用。 */
  disabled: boolean;
  disabledReason: string | null;
}

export type CheckOutcome =
  | { kind: 'up-to-date' }
  | { kind: 'available'; update: AvailableUpdate }
  | { kind: 'disabled'; reason: string };

export function initialUpdateState(
  currentVersion: string,
  options: { disabled?: boolean; disabledReason?: string } = {},
): UpdateState {
  return {
    phase: 'idle',
    currentVersion,
    update: null,
    progress: null,
    error: null,
    disabled: options.disabled ?? false,
    disabledReason: options.disabledReason ?? null,
  };
}

const BUSY_PHASES: UpdatePhase[] = ['checking', 'downloading', 'installing'];

function isBusy(phase: UpdatePhase): boolean {
  return BUSY_PHASES.includes(phase);
}

/** 开始检查；进行中或已禁用时保持原状态。 */
export function beginCheck(state: UpdateState): UpdateState {
  if (state.disabled || isBusy(state.phase)) return state;
  return { ...state, phase: 'checking', update: null, progress: null, error: null };
}

/** 处理检查结果；只接受 checking 阶段。 */
export function resolveCheck(state: UpdateState, outcome: CheckOutcome): UpdateState {
  if (state.phase !== 'checking') return state;
  if (outcome.kind === 'disabled') {
    return {
      ...state,
      phase: 'idle',
      disabled: true,
      disabledReason: outcome.reason,
      error: null,
    };
  }
  if (outcome.kind === 'up-to-date') {
    return { ...state, phase: 'up-to-date', update: null, error: null };
  }
  return { ...state, phase: 'available', update: outcome.update, error: null };
}

/** 进入下载；只接受 available 阶段。 */
export function beginDownload(state: UpdateState): UpdateState {
  if (state.phase !== 'available') return state;
  return { ...state, phase: 'downloading', progress: { downloaded: 0, total: null }, error: null };
}

/** 更新下载进度；只接受 downloading 阶段。 */
export function reportProgress(state: UpdateState, downloaded: number, total: number | null): UpdateState {
  if (state.phase !== 'downloading') return state;
  const safeDownloaded = Math.max(0, downloaded);
  const safeTotal = total !== null && total > 0 ? total : null;
  return {
    ...state,
    progress: {
      downloaded: safeTotal === null ? safeDownloaded : Math.min(safeDownloaded, safeTotal),
      total: safeTotal,
    },
  };
}

/** 进入安装；只接受 downloading 且下载已完成。 */
export function beginInstall(state: UpdateState): UpdateState {
  if (state.phase !== 'downloading') return state;
  return { ...state, phase: 'installing', progress: null, error: null };
}

/** 安装完成（即将重启）；只接受 installing 阶段。 */
export function finishInstall(state: UpdateState): UpdateState {
  if (state.phase !== 'installing') return state;
  return { ...state, phase: 'done', error: null };
}

/** 记录失败；只从检查、下载或安装阶段进入 error。 */
export function failUpdate(state: UpdateState, message: string): UpdateState {
  if (!isBusy(state.phase)) return state;
  return { ...state, phase: 'error', progress: null, error: message };
}

/** 回到可重试的初始态，保留版本与禁用信息。 */
export function resetUpdate(state: UpdateState): UpdateState {
  return {
    ...initialUpdateState(state.currentVersion, {
      disabled: state.disabled,
      disabledReason: state.disabledReason ?? undefined,
    }),
  };
}