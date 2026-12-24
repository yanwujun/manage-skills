import { useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControlLabel,
  Paper,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material';
import { updateEmbeddingConfig } from '@manage-skills/core';
import { appPaths, embeddingKeyClear, embeddingKeySet } from '../../api/fs';
import { createDesktopFs } from '../../api/adapter';
import { embeddingSettingsSnapshot } from '../similar/embedding';
import {
  decideRemoteSave,
  getPlaintextApiKeyWarning,
  parseEmbeddingEndpoint,
} from './embedding-endpoint';

type EmbeddingPatch = Parameters<typeof updateEmbeddingConfig>[2];

interface SavedEmbeddingSnapshot {
  provider: 'local' | 'remote';
  remoteEnabled: boolean;
  baseUrl: string;
  endpointKey: string | null;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 向量嵌入设置：本机/远程切换、远程隐私确认与 API Key 管理。 */
export function EmbeddingSettings() {
  const [provider, setProvider] = useState<'local' | 'remote'>('local');
  const [localModel, setLocalModel] = useState('bge-small-zh-v1.5');
  const [baseUrl, setBaseUrl] = useState('');
  const [remoteModel, setRemoteModel] = useState('text-embedding-v3');
  const [sendBody, setSendBody] = useState(false);
  const [remoteEnabled, setRemoteEnabled] = useState(false);
  const [keyConfigured, setKeyConfigured] = useState(false);
  const [plaintextApiKeyIgnored, setPlaintextApiKeyIgnored] = useState(false);
  const [dimension, setDimension] = useState<number | null>(null);
  const [keyInput, setKeyInput] = useState('');
  const [consentOpen, setConsentOpen] = useState(false);
  const [pendingPatch, setPendingPatch] = useState<EmbeddingPatch | null>(null);
  const [saved, setSaved] = useState<SavedEmbeddingSnapshot>({
    provider: 'local',
    remoteEnabled: false,
    baseUrl: '',
    endpointKey: null,
  });
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const reload = async (): Promise<void> => {
    const snapshot = await embeddingSettingsSnapshot();
    setProvider(snapshot.provider);
    setLocalModel(snapshot.localModel);
    setBaseUrl(snapshot.baseUrl);
    setRemoteModel(snapshot.model);
    setSendBody(snapshot.sendBody);
    setRemoteEnabled(snapshot.remoteEnabled);
    setKeyConfigured(snapshot.keyConfigured);
    setPlaintextApiKeyIgnored(snapshot.plaintextApiKeyIgnored);
    setDimension(snapshot.dimension);
    const parsed = parseEmbeddingEndpoint(snapshot.baseUrl);
    setSaved({
      provider: snapshot.provider,
      remoteEnabled: snapshot.remoteEnabled,
      baseUrl: snapshot.baseUrl,
      endpointKey: parsed.ok ? parsed.endpoint.endpointKey : null,
    });
  };

  useEffect(() => {
    void reload().catch((err) => setError(errorText(err)));
  }, []);

  const save = async (patch: Parameters<typeof updateEmbeddingConfig>[2]): Promise<void> => {
    setError('');
    setMessage('');
    try {
      const paths = await appPaths();
      await updateEmbeddingConfig(createDesktopFs(), paths.config, patch);
      await reload();
      setMessage('向量设置已保存。');
    } catch (err) {
      setError(errorText(err));
    }
  };

  const buildRemotePatch = (enabled: boolean): EmbeddingPatch => ({
    provider: 'remote',
    remote: {
      enabled,
      baseUrl: baseUrl.trim(),
      model: remoteModel.trim(),
      sendBody,
    },
  });

  const requestRemoteSave = (patch: EmbeddingPatch, enabled: boolean): void => {
    setError('');
    setMessage('');
    const decision = decideRemoteSave(
      {
        provider: saved.provider,
        remoteEnabled: saved.remoteEnabled,
        endpointKey: saved.endpointKey,
      },
      { provider: 'remote', baseUrl, remoteEnabled: enabled },
    );
    if (decision.action === 'save') {
      void save(patch);
      return;
    }
    if (decision.action === 'error') {
      setError(decision.error);
      return;
    }
    setPendingPatch(patch);
    setConsentOpen(true);
  };

  const onToggleRemote = (checked: boolean): void => {
    if (checked) {
      requestRemoteSave(buildRemotePatch(true), true);
      return;
    }
    setConsentOpen(false);
    setPendingPatch(null);
    void save({ provider: 'local', remote: { enabled: false } });
  };

  const onCancelRemote = (): void => {
    setConsentOpen(false);
    setPendingPatch(null);
  };

  const onConfirmRemote = async (): Promise<void> => {
    const patch = pendingPatch;
    setConsentOpen(false);
    setPendingPatch(null);
    if (patch) await save(patch);
  };

  const onSaveRemote = async (): Promise<void> => {
    requestRemoteSave(buildRemotePatch(remoteEnabled), remoteEnabled);
  };

  const onSaveKey = async (): Promise<void> => {
    setError('');
    try {
      if (!keyInput.trim()) throw new Error('API Key 不能为空');
      await embeddingKeySet(keyInput.trim());
      setKeyInput('');
      setKeyConfigured(true);
      setMessage('API Key 已保存到 Windows 凭据管理器。');
    } catch (err) {
      setError(errorText(err));
    }
  };

  const onClearKey = async (): Promise<void> => {
    try {
      await embeddingKeyClear();
      setKeyConfigured(false);
      setMessage('API Key 已清除。');
    } catch (err) {
      setError(errorText(err));
    }
  };

  const savedParsed = parseEmbeddingEndpoint(saved.baseUrl);
  const savedIsLocal = savedParsed.ok && savedParsed.endpoint.isLocal;
  const pendingBaseUrl = pendingPatch?.remote?.baseUrl ?? '';
  const pendingParsed = parseEmbeddingEndpoint(pendingBaseUrl);
  const pendingSendBody = pendingPatch?.remote?.sendBody ?? sendBody;
  const plaintextApiKeyWarning = getPlaintextApiKeyWarning(plaintextApiKeyIgnored);

  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
        <Typography variant="subtitle2">向量嵌入</Typography>
        <Chip size="small" label={saved.provider === 'local' ? '本机模型' : '远程端点'} />
        {saved.provider === 'remote' && saved.remoteEnabled && (
          <Chip size="small" color="warning" label={savedIsLocal ? '外部嵌入：本地服务' : '远程嵌入已启用'} />
        )}
        {provider === 'remote' && !keyConfigured && <Chip size="small" color="error" label="密钥未配置" />}
        {dimension !== null && <Chip size="small" variant="outlined" label={`维度 ${dimension}`} />}
      </Stack>
      {plaintextApiKeyWarning && (
        <Alert severity="warning" sx={{ mb: 1 }}>{plaintextApiKeyWarning}</Alert>
      )}
      {error && <Alert severity="error" sx={{ mb: 1 }}>{error}</Alert>}
      {message && <Alert severity="success" sx={{ mb: 1 }}>{message}</Alert>}

      <Stack direction="row" spacing={2} alignItems="center" sx={{ mb: 1 }}>
        <FormControlLabel
          control={
            <Switch
              checked={provider === 'remote'}
              onChange={(event) => onToggleRemote(event.target.checked)}
            />
          }
          label="启用远程嵌入"
        />
      </Stack>

      {provider === 'local' ? (
        <Stack direction="row" spacing={1} alignItems="center">
          <TextField
            size="small"
            label="本机模型名"
            value={localModel}
            onChange={(event) => setLocalModel(event.target.value)}
            sx={{ width: 240 }}
          />
          <Button size="small" variant="outlined" onClick={() => void save({ provider: 'local', local: { model: localModel.trim() } })}>
            保存
          </Button>
          <Typography variant="caption" color="text.secondary">
            本机模型需随安装包提供；未安装时相似度自动退回词法。
          </Typography>
        </Stack>
      ) : (
        <Stack spacing={1}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
            <TextField
              size="small"
              label="baseUrl"
              value={baseUrl}
              onChange={(event) => setBaseUrl(event.target.value)}
              sx={{ flex: 1 }}
              placeholder="https://dashscope.aliyuncs.com/compatible-mode/v1"
            />
            <TextField
              size="small"
              label="模型"
              value={remoteModel}
              onChange={(event) => setRemoteModel(event.target.value)}
              sx={{ width: 220 }}
            />
            <Button size="small" variant="outlined" onClick={() => void onSaveRemote()}>
              保存
            </Button>
          </Stack>
          <FormControlLabel
            control={<Switch checked={sendBody} onChange={(event) => setSendBody(event.target.checked)} />}
            label="允许发送技能正文（默认只发名称与描述）"
          />
          <Divider />
          <Stack direction="row" spacing={1} alignItems="center">
            <TextField
              size="small"
              type="password"
              label="API Key"
              value={keyInput}
              onChange={(event) => setKeyInput(event.target.value)}
              sx={{ width: 320 }}
              placeholder={keyConfigured ? '已配置，输入可覆盖' : '未配置'}
            />
            <Button size="small" variant="outlined" onClick={() => void onSaveKey()}>
              保存密钥
            </Button>
            <Button size="small" color="error" onClick={() => void onClearKey()} disabled={!keyConfigured}>
              清除
            </Button>
          </Stack>
        </Stack>
      )}

      <Dialog open={consentOpen} onClose={onCancelRemote} maxWidth="sm" fullWidth>
        <DialogTitle>启用远程嵌入？</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={1}>
            <Typography variant="body2">
              远程端点：{pendingBaseUrl || '未填写 baseUrl'}
            </Typography>
            <Typography variant="body2">
              将外发字段：技能名称 + 描述{pendingSendBody ? ' + 正文' : '（不包含正文）'}。
            </Typography>
            <Typography variant="body2" color="text.secondary">
              向量计算会把上述文本发送到该端点；API Key 保存在 Windows 凭据管理器。你可以随时关闭远程嵌入回到本机模型。
            </Typography>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onCancelRemote}>取消</Button>
          <Button
            variant="contained"
            onClick={() => void onConfirmRemote()}
            disabled={!pendingParsed.ok}
          >
            确认启用
          </Button>
        </DialogActions>
      </Dialog>
    </Paper>
  );
}