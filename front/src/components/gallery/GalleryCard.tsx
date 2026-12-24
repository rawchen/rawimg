import { useState, type SyntheticEvent, type MouseEvent } from 'react';
import { EyeOutlined } from '@ant-design/icons';
import type { Gallery } from '@/types';
import { addOssThumbnailStyle, cn, parseAspectRatio } from '@/lib/utils';

interface GalleryCardProps {
  gallery: Gallery;
  /** 外层附加类名（如瀑布流布局下的卡片间距） */
  className?: string;
  /** 点击卡片回调（打开图集预览弹窗），不传则点击不响应 */
  onClick?: (gallery: Gallery) => void;
}

/** 图集缺少比例信息时的兜底宽高比 */
const FALLBACK_ASPECT_RATIO = 4 / 5;

/**
 * 图集卡片：只展示封面图。
 * <p>
 * 标题、提示词、数据等信息在 hover 时以浮层展示，并提供「查看详情」按钮进入详情页。
 */
export function GalleryCard({ gallery, className, onClick }: GalleryCardProps) {
  // 图集自身记录的画面比例（16:9 / 3:4 等），封面按此比例展示完整画幅
  const metaAspectRatio = parseAspectRatio(gallery.ratio);
  // 老图集没有比例信息时，回退到封面图自身的原始比例
  const [imageAspectRatio, setImageAspectRatio] = useState<number | null>(null);
  const coverAspectRatio = metaAspectRatio ?? imageAspectRatio ?? FALLBACK_ASPECT_RATIO;

  const handleImageLoad = (event: SyntheticEvent<HTMLImageElement>) => {
    if (metaAspectRatio) return;
    const { naturalWidth, naturalHeight } = event.currentTarget;
    if (naturalWidth > 0 && naturalHeight > 0) {
      setImageAspectRatio(naturalWidth / naturalHeight);
    }
  };

  const handleOpenDetail = (event: MouseEvent) => {
    event.stopPropagation();
    window.open(`/id/${gallery.id}`, '_blank', 'noopener,noreferrer');
  };

  return (
    <div
      className={cn(
        'group relative block bg-white rounded-xl overflow-hidden border border-gray-200 hover:border-gray-300 transition-all break-inside-avoid',
        onClick && 'cursor-pointer',
        className
      )}
      onClick={() => onClick?.(gallery)}
    >
      {/* Cover Image - 首张预览图，高度随图集比例自适应，展示完整画幅 */}
      <div
        className="relative overflow-hidden bg-gray-100"
        style={{ aspectRatio: coverAspectRatio }}
      >
        {gallery.coverUrl ? (
          <img
            src={addOssThumbnailStyle(gallery.coverUrl)}
            alt={gallery.title}
            className="w-full h-full object-contain group-hover:scale-[1.03] transition-transform duration-300"
            loading="lazy"
            onLoad={handleImageLoad}
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-gray-400 text-sm">
            暂无预览图
          </div>
        )}

        {/* Hover overlay：遮罩 + 标题 + 查看详情 */}
        <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity duration-200 flex flex-col justify-end p-3">
          <div className="flex items-end gap-2">
            <h3
              className="flex-1 min-w-0 text-sm font-medium text-white truncate"
              title={gallery.title}
            >
              {gallery.title}
            </h3>
            <button
              type="button"
              onClick={handleOpenDetail}
              className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-3xl bg-white/90 text-gray-800 text-xs font-medium hover:bg-white transition-colors"
            >
              <EyeOutlined />
              查看详情
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
