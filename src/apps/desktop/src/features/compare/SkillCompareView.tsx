import { Box, Tab, Tabs } from '@mui/material';
import { useUiStore } from '../../store';
import { ConflictView } from '../conflicts/ConflictView';
import { CrossRootCompareView } from './CrossRootCompareView';

/** 「技能对比」视图：跨根清单与加载冲突两个 Tab。 */
export function SkillCompareView() {
  const tab = useUiStore((state) => state.compareTab);
  const setTab = useUiStore((state) => state.setCompareTab);

  return (
    <Box>
      <Tabs
        value={tab}
        onChange={(_, value: 'inventory' | 'conflicts') => setTab(value)}
        sx={{ mb: 1.5 }}
      >
        <Tab value="inventory" label="跨根清单" />
        <Tab value="conflicts" label="加载冲突" />
      </Tabs>
      {tab === 'inventory' ? <CrossRootCompareView /> : <ConflictView />}
    </Box>
  );
}