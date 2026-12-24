import { useEffect, useMemo, useState } from 'react';
import type { Gallery } from '@/types';
import { parseAspectRatio } from '@/lib/utils';
import { GalleryCard } from './GalleryCard';

/** 图集缺少比例信息时的兜底宽高比（与 GalleryCard 保持一致） */
const FALLBACK_ASPECT_RATIO = 4 / 5;

/**
 * 根据窗口宽度计算瀑布流列数（与 Tailwind 断点保持一致）：
 * xl(1280) 4 列 / lg(1024) 3 列 / 其余 2 列
 */
function getColumnCount(): number {
  if (typeof window === 'undefined') return 2;
  const width = window.innerWidth;
  if (width >= 1280) return 4;
  if (width >= 1024) return 3;
  return 2;
}

interface GalleryMasonryProps {
  galleries: Gallery[];
  /** 点击卡片回调（打开图集预览弹窗） */
  onClick?: (gallery: Gallery) => void;
}

/**
 * 图集瀑布流容器。
 * <p>
 * 采用「手动分列 + 最短列优先」的方式把图集分配到各列，
 * 相比 CSS multi-column 的好处是：追加新一批图集时已有卡片不会重新排版，
 * 不会出现整页跳动，天然适配无限滚动懒加载。
 */
export function GalleryMasonry({ galleries, onClick }: GalleryMasonryProps) {
  const [columnCount, setColumnCount] = useState(getColumnCount);

  useEffect(() => {
    const handleResize = () => setColumnCount(getColumnCount());
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const columns = useMemo(() => {
    const result: Gallery[][] = Array.from({ length: columnCount }, () => []);
    // 各列的累计高度（以列宽为单位，列宽相同可直接比较）
    const heights: number[] = Array.from({ length: columnCount }, () => 0);

    for (const gallery of galleries) {
      const ratio = parseAspectRatio(gallery.ratio) ?? FALLBACK_ASPECT_RATIO;
      let target = 0;
      for (let i = 1; i < columnCount; i++) {
        if (heights[i] < heights[target]) {
          target = i;
        }
      }
      result[target].push(gallery);
      // 卡片高度 ≈ 列宽 / 画面比例
      heights[target] += 1 / ratio;
    }

    return result;
  }, [galleries, columnCount]);

  return (
    <div className="flex items-start gap-1 sm:gap-1 md:gap-2 lg:gap-3 xl:gap-4">
      {columns.map((column, index) => (
        <div
          key={index}
          className="flex-1 min-w-0 flex flex-col gap-1 sm:gap-2 md:gap-2 lg:gap-3 xl:gap-4"
        >
          {column.map((gallery) => (
            <GalleryCard
              key={gallery.id}
              gallery={gallery}
              onClick={onClick}
            />
          ))}
        </div>
      ))}
    </div>
  );
}
