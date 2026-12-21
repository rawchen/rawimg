import { useState, type SyntheticEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  EyeOutlined,
  HeartOutlined,
  MessageOutlined,
  DownloadOutlined,
  ArrowDownOutlined,
  CloudDownloadOutlined, StarOutlined
} from '@ant-design/icons';
import type { Gallery } from '@/types';
import { addOssThumbnailStyle, cn, parseAspectRatio } from '@/lib/utils';

interface GalleryCardProps {
  gallery: Gallery;
  /** 外层附加类名（如瀑布流布局下的卡片间距） */
  className?: string;
}

/** 图集缺少比例信息时的兜底宽高比 */
const FALLBACK_ASPECT_RATIO = 4 / 5;

export function GalleryCard({ gallery, className }: GalleryCardProps) {
  const publishTime = gallery.publishTime || gallery.createTime;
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

  return (
    <Link
      to={`/id/${gallery.id}`}
      target="_blank"
      className={cn(
        'group block bg-white rounded-xl overflow-hidden border border-gray-200 hover:border-gray-300 transition-all break-inside-avoid',
        className
      )}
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
        {/* 比例 / 模型角标（右上角） */}
        {(gallery.ratio || gallery.model) && (
          <div className="absolute top-2 right-2 flex items-center gap-1">
            {gallery.ratio && (
              <span className="px-1.5 py-0.5 rounded bg-black/60 text-white text-[11px] leading-4 backdrop-blur-sm">
                {gallery.ratio}
              </span>
            )}
            {gallery.model && (
              <span
                className="max-w-[140px] px-1.5 py-0.5 rounded bg-black/60 text-white text-[11px] leading-4 backdrop-blur-sm truncate"
                title={gallery.model}
              >
                {gallery.model}
              </span>
            )}
          </div>
        )}
        {/* Hover overlay */}
        <div className="absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-colors" />
      </div>

      {/* Content */}
      <div className="p-4">
        <h3 className="font-medium text-black line-clamp-2 group-hover:text-gray-600 transition-colors">
          {gallery.title}
        </h3>

        {/* 提示词（不完整展示） */}
        {gallery.prompt && (
          <p className="mt-1 text-xs text-gray-500 line-clamp-2 leading-5">
            {gallery.prompt}
          </p>
        )}

        {/* Stats */}
        <div className="mt-1 flex items-center justify-between text-xs text-gray-500">
          <div className="flex items-center space-x-4">
            <span className="flex items-center">
              <EyeOutlined className="text-sm mr-1" />
              {formatNumber(gallery.viewCount)}
            </span>
            <span className="items-center hidden md:flex">
              <HeartOutlined className="text-sm mr-1" />
              {formatNumber(gallery.likeCount)}
            </span>
            <span className="items-center hidden md:flex">
            <StarOutlined className="text-sm mr-1" />
              {formatNumber(gallery.favoriteCount)}
          </span>
            <span className="flex items-center">
            <ArrowDownOutlined className="text-sm mr-1" />
              {formatNumber(gallery.downloadCount)}
          </span>
            {/*<span className="flex items-center">*/}
            {/*  <MessageOutlined className="text-sm mr-1" />*/}
            {/*  {formatNumber(gallery.commentCount)}*/}
            {/*</span>*/}
          </div>
          {/* 发布日期 */}
          <div className=" text-sm text-gray-400">
            {formatDate(publishTime)}
          </div>
        </div>
      </div>
    </Link>
  );
}

function formatNumber(num: number): string {
  if (num >= 10000) {
    return (num / 10000).toFixed(1) + 'w';
  }
  if (num >= 1000) {
    return (num / 1000).toFixed(1) + 'k';
  }
  return num.toString();
}

function formatDate(dateString: string): string {
  if (!dateString) return '';
  const date = new Date(dateString);
  const now = new Date();
  const diff = now.getTime() - date.getTime();
  const days = Math.floor(diff / (1000 * 60 * 60 * 24));

  if (days === 0) return '今天';
  if (days === 1) return '昨天';
  if (days < 7) return `${days}天前`;
  if (days < 30) return `${Math.floor(days / 7)}周前`;
  if (days < 365) return `${Math.floor(days / 30)}月前`;
  return `${Math.floor(days / 365)}年前`;
}
