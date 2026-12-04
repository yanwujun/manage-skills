import { useState } from 'react';
import { Alert, Button, Stack, Typography } from '@mui/material';
import { open, save } from '@tauri-apps/plugin-dialog';
import {
  buildTranslationExport,
  parseTranslationImport,
  upsertTranslations,
  type TranslationEntry,
} from '@manage-skills/core';
import { createDesktopFs } from '../../api/adapter';
import {
  appPaths,
  grantTranslationFile,
  readTranslationFile,
  writeTranslationFile,
} from '../../api/fs';
import { useDataStore } from '../../store';

const JSON_FILTER = [{ name: 'JSON', extensions: ['json'] }];

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 设置页的中文译文入口：导出待翻译清单、导入译文（均为用户显式选择文件）。 */
export function TranslationSettings() {
  const skills = useDataStore((state) => state.skills);
  const translations = useDataStore((state) => state.translations);
  const setTranslations = useDataStore((state) => state.setTranslations);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const run = async (action: () => Promise<string>): Promise<void> => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await action();
      if (result) setMessage(result);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const onExport = (): void => {
    void run(async () => {
      const payload = buildTranslationExport(skills, translations);
      if (payload.skills.length === 0) {
        return '没有需要翻译的技能（只导出有英文描述且尚无中文译文的技能）。';
      }
      const target = await save({
        defaultPath: 'translations-pending.json',
        filters: JSON_FILTER,
      });
      if (!target) return '';
      const paths = await appPaths();
      const translationsFile = `${paths.manageSkillsDir.replace(/[\\/]+$/, '')}/translations.json`;
      const normalize = (value: string): string => value.replace(/\//g, '\\').toLowerCase();
      if (normalize(target) === normalize(translationsFile)) {
        throw new Error('导出文件不能覆盖译文数据文件，请换一个文件名');
      }
      await grantTranslationFile(target);
      await writeTranslationFile(target, `${JSON.stringify(payload, null, 2)}\n`);
      return `已导出 ${payload.skills.length} 条待翻译技能：${target}`;
    });
  };

  const onImport = (): void => {
    void run(async () => {
      const selected = await open({ multiple: false, directory: false, filters: JSON_FILTER });
      if (!selected || Array.isArray(selected)) return '';
      await grantTranslationFile(selected);
      const parsed = parseTranslationImport(await readTranslationFile(selected));

      const hashByPath = new Map(skills.map((skill) => [skill.path, skill.hash]));
      const now = new Date().toISOString();
      const entries: Record<string, TranslationEntry> = {};
      for (const item of parsed) {
        const nameZh = item.nameZh?.trim();
        const descriptionZh = item.descriptionZh?.trim();
        if (!nameZh && !descriptionZh) continue;
        entries[item.path] = {
          sourceHash: item.sourceHash ?? hashByPath.get(item.path),
          nameZh: nameZh || undefined,
          descriptionZh: descriptionZh || undefined,
          updatedAt: now,
        };
      }
      const count = Object.keys(entries).length;
      if (count === 0) throw new Error('译文文件中没有可导入的条目');

      const paths = await appPaths();
      const file = `${paths.manageSkillsDir.replace(/[\\/]+$/, '')}/translations.json`;
      const saved = await upsertTranslations(createDesktopFs(), file, entries);
      setTranslations(saved.entries);
      return `已导入 ${count} 条译文，当前共 ${Object.keys(saved.entries).length} 条。`;
    });
  };

  return (
    <Stack spacing={1.5}>
      <Typography variant="body2" color="text.secondary">
        为英文技能补充中文名称与描述；译文保存在数据目录，不修改任何 SKILL.md。当前已翻译{' '}
        {Object.keys(translations).length} 条。
      </Typography>
      <Stack direction="row" spacing={1}>
        <Button size="small" variant="outlined" disabled={busy} onClick={onExport}>
          导出待翻译 JSON
        </Button>
        <Button size="small" variant="outlined" disabled={busy} onClick={onImport}>
          导入译文 JSON
        </Button>
      </Stack>
      {message && <Alert severity="info">{message}</Alert>}
      {error && <Alert severity="error">{error}</Alert>}
    </Stack>
  );
}