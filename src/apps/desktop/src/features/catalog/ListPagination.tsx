import { Button, MenuItem, Select, Stack, Typography } from '@mui/material';
import { PAGE_SIZE_OPTIONS, clampPage, pageCount } from './pagination';

export interface ListPaginationProps {
  /** 筛选后的总条数 */
  total: number;
  /** 当前页码（调用方保存，组件内只做钳制展示） */
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
}

/** 六类资源共用的分页条：不足 2 页时只显示总数，不渲染每页条数与翻页按钮。 */
export function ListPagination({
  total,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
}: ListPaginationProps) {
  const totalPages = pageCount(total, pageSize);
  const currentPage = clampPage(page, total, pageSize);
  const showControls = totalPages > 1;

  return (
    <Stack
      direction="row"
      spacing={1}
      alignItems="center"
      justifyContent="flex-end"
      sx={{ mt: 1.5, pt: 1.5, borderTop: 1, borderColor: 'divider', flexWrap: 'wrap' }}
    >
      <Typography variant="body2" color="text.secondary">
        {showControls
          ? `共 ${total} 条 · 第 ${currentPage} / ${totalPages} 页`
          : `共 ${total} 条`}
      </Typography>
      {showControls && (
        <>
          <Select
            size="small"
            value={pageSize}
            onChange={(event) => onPageSizeChange(Number(event.target.value))}
            aria-label="每页条数"
          >
            {PAGE_SIZE_OPTIONS.map((size) => (
              <MenuItem key={size} value={size}>
                {size} 条/页
              </MenuItem>
            ))}
          </Select>
          <Button
            size="small"
            variant="outlined"
            disabled={currentPage <= 1}
            onClick={() => onPageChange(currentPage - 1)}
          >
            上一页
          </Button>
          <Button
            size="small"
            variant="outlined"
            disabled={currentPage >= totalPages}
            onClick={() => onPageChange(currentPage + 1)}
          >
            下一页
          </Button>
        </>
      )}
    </Stack>
  );
}