import { useState, useEffect, useCallback, useMemo } from 'react';
import { Modal, Spin, message } from 'antd';
import {
  LeftOutlined,
  RightOutlined,
  CopyOutlined,
  ThunderboltOutlined,
  EyeOutlined,
  HeartOutlined,
  MessageOutlined,
  CalendarOutlined,
} from '@ant-design/icons';
import { galleryApi } from '@/api';
import type { Gallery, GalleryDetail } from '@/types';
import { removeOssProcessStyle } from '@/lib/utils';

interface GalleryPreviewModalProps {
  /** 当前预览的图集（列表项数据） */
  gallery: Gallery | null;
  open: boolean;
  onClose: () => void;
}

/** 右侧信息面板宽度（桌面端） */
const INFO_PANEL_WIDTH = 400;
/** 图片区宽度下限（桌面端） */
const MIN_IMAGE_WIDTH = 280;
/** 左右分栏时图片区所需的最小宽度，不足则改为上下堆叠 */
const MIN_SIDE_BY_SIDE_WIDTH = 520;
/** 图片区宽度上限（桌面端）：横图可用满右侧信息区之外的空间 */
const MAX_IMAGE_WIDTH = 1200;
/** 弹窗高度占视口高度的比例上限 */
const MAX_HEIGHT_RATIO = 0.86;
/** 桌面端断点（与 antd 的 lg 断点保持一致） */
const DESKTOP_BREAKPOINT = 992;

/** 原图尺寸 */
type ImageSize = { width: number; height: number };

/**
 * 图集预览模态框（类似小红书的笔记弹窗，无边框模式）
 * <p>
 * 左侧为原图区域：宽度/高度按当前图片的原始比例自动计算（正方形更宽、竖图更窄），
 * 图片铺满整个左侧区域；翻页圆点浮于图片之上。
 * <p>
 * 右侧为图集信息与操作。
 */
export function GalleryPreviewModal({ gallery, open, onClose }: GalleryPreviewModalProps) {
  const [detail, setDetail] = useState<GalleryDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  /** 视口尺寸：用于按原图比例计算弹窗尺寸 */
  const [viewport, setViewport] = useState(() => ({
    width: typeof window === 'undefined' ? 1280 : window.innerWidth,
    height: typeof window === 'undefined' ? 800 : window.innerHeight,
  }));
  /** 各图片的原始尺寸（用于计算展示比例） */
  const [imageSizes, setImageSizes] = useState<Record<string, ImageSize>>({});

  // 切换图集时重置内部状态
  useEffect(() => {
    if (open) {
      setCurrentIndex(0);
      setDetail(null);
    }
  }, [gallery?.id, open]);

  // 监听窗口尺寸变化，重新计算弹框尺寸
  useEffect(() => {
    if (!open) return;
    const handleResize = () => {
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [open]);

  // 打开时拉取图集详情（拿到全部图片用于翻页）
  useEffect(() => {
    if (!open || !gallery) return;
    let cancelled = false;
    setLoading(true);
    galleryApi
      .getGalleryDetail(gallery.id)
      .then((result) => {
        if (!cancelled) setDetail(result);
      })
      .catch((error) => {
        console.error('Failed to fetch gallery detail:', error);
        if (!cancelled) message.error('图集加载失败');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, gallery]);

  // 图片列表：直接使用原图地址（去掉 OSS 压缩样式参数）
  const images = useMemo<string[]>(() => {
    const list =
      detail?.images
        ?.map((image) => removeOssProcessStyle(image.url))
        .filter((url): url is string => !!url) || [];
    if (list.length > 0) return list;
    const cover = removeOssProcessStyle(gallery?.coverUrl);
    return cover ? [cover] : [];
  }, [detail, gallery?.coverUrl]);

  // 预加载图片原始尺寸，用于按比例计算弹框大小
  useEffect(() => {
    if (!open || images.length === 0) return;
    let cancelled = false;
    Promise.all(
      images.map(
        (url) =>
          new Promise<[string, number, number]>((resolve) => {
            const img = new Image();
            img.onload = () => resolve([url, img.naturalWidth, img.naturalHeight]);
            img.onerror = () => resolve([url, 0, 0]);
            img.src = url;
          })
      )
    ).then((list) => {
      if (cancelled) return;
      const sizes: Record<string, ImageSize> = {};
      list.forEach(([url, width, height]) => {
        sizes[url] = { width, height };
      });
      setImageSizes(sizes);
    });
    return () => {
      cancelled = true;
    };
  }, [open, images]);

  const total = images.length;

  const goTo = useCallback(
    (index: number) => {
      if (total === 0) return;
      setCurrentIndex(((index % total) + total) % total);
    },
    [total]
  );

  const prev = useCallback(() => goTo(currentIndex - 1), [goTo, currentIndex]);
  const next = useCallback(() => goTo(currentIndex + 1), [goTo, currentIndex]);

  // 键盘左右切换
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') prev();
      else if (e.key === 'ArrowRight') next();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, prev, next]);

  /**
   * 按当前图片的原始比例计算左侧图片区尺寸：
   * - 正方形 / 横图：宽度更大；竖图：宽度更窄，整体高度保持一致
   */
  const frame = useMemo(() => {
    const url = images[currentIndex];
    const size = url ? imageSizes[url] : undefined;
    const ratio =
      size && size.width > 0 && size.height > 0 ? size.width / size.height : 1;

    // 桌面端：同时受"高度上限"和"可用宽度"约束，两者取能显示最大的一档
    const maxHeight = Math.min(viewport.height * MAX_HEIGHT_RATIO, 900);
    // 右侧信息区 + 页面左右边距占用的宽度，剩余部分全部留给图片
    const availableWidth = Math.max(
      MIN_IMAGE_WIDTH,
      viewport.width - INFO_PANEL_WIDTH - 40
    );
    // 视口够宽才用左右分栏，否则退化为上下堆叠，避免图片被挤得过小
    const isDesktop =
      viewport.width >= DESKTOP_BREAKPOINT && availableWidth >= MIN_SIDE_BY_SIDE_WIDTH;

    const maxWidth = Math.min(availableWidth, MAX_IMAGE_WIDTH);
    // 先按高度铺满（比例越宽需要的宽度越多），超出可用宽度时按宽度回算高度
    let width = maxHeight * ratio;
    let height = maxHeight;
    if (width > maxWidth) {
      width = maxWidth;
      height = width / ratio;
    }

    // 移动端：宽度铺满弹框，高度按比例并限制在视口内
    const mobileWidth = Math.min(viewport.width * 0.94, MAX_IMAGE_WIDTH);
    const mobileHeight = Math.min(mobileWidth / ratio, viewport.height * 0.55);

    return {
      isDesktop,
      ratio,
      width: Math.round(width),
      height: Math.round(height),
      mobileWidth: Math.round(mobileWidth),
      mobileHeight: Math.round(mobileHeight),
      modalWidth: Math.round(width) + INFO_PANEL_WIDTH,
    };
  }, [images, currentIndex, imageSizes, viewport]);

  if (!gallery) return null;

  // 展示用的元信息：详情优先，其次列表数据
  const title = detail?.title || gallery.title;
  const prompt = detail?.prompt ?? gallery.prompt;
  const model = detail?.model ?? gallery.model;
  const ratio = detail?.ratio ?? gallery.ratio;
  const publishTime =
    detail?.publishTime || detail?.createTime || gallery.publishTime || gallery.createTime;
  const viewCount = detail?.viewCount ?? gallery.viewCount;
  const likeCount = detail?.likeCount ?? gallery.likeCount;
  const commentCount = detail?.commentCount ?? gallery.commentCount;

  const handleCopyPrompt = async () => {
    if (!prompt) {
      message.warning('该图集没有提示词');
      return;
    }
    try {
      await navigator.clipboard.writeText(prompt);
      message.success('提示词已复制');
    } catch {
      message.error('复制失败，请手动复制');
    }
  };

  // 使用提示词：携带提示词与比例在新标签页打开创作页
  const handleUsePrompt = () => {
    if (!prompt) {
      message.warning('该图集没有提示词');
      return;
    }
    const params = new URLSearchParams();
    params.set('prompt', prompt);
    if (ratio) params.set('ratio', ratio);
    window.open(`/create?${params.toString()}`, '_blank', 'noopener,noreferrer');
  };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      width={{ xs: '94vw', lg: frame.modalWidth }}
      centered
      destroyOnHidden
      mask={{ blur: true }}
      className="gallery-preview-modal"
      styles={{ body: { padding: 0 } }}
    >
      <div
        className="flex overflow-hidden rounded-xl bg-white"
        style={{
          flexDirection: frame.isDesktop ? 'row' : 'column',
          height: frame.isDesktop ? frame.height : undefined,
        }}
      >
        {/* 左侧：原图铺满（尺寸按原图比例自动计算） */}
        <div
          className="group relative shrink-0 overflow-hidden bg-gray-100"
          style={{
            width: frame.isDesktop ? frame.width : '100%',
            height: frame.isDesktop ? frame.height : frame.mobileHeight,
          }}
        >
          {loading ? (
            <div className="absolute inset-0 flex items-center justify-center">
              <Spin size="large" />
            </div>
          ) : images.length > 0 ? (
            <>
              {/* 图片轨道：整体平移实现左右翻页动画 */}
              <div
                className="flex h-full w-full transition-transform duration-300 ease-out will-change-transform"
                style={{ transform: `translateX(-${currentIndex * 100}%)` }}
              >
                {images.map((url, index) => (
                  <div key={`${url}-${index}`} className="h-full w-full shrink-0 overflow-hidden">
                    {/* 预览直接显示原图：去掉 OSS 压缩样式参数（?x-oss-process=style/rawimg） */}
                    <img
                      src={url}
                      alt={index === currentIndex ? title : ''}
                      className="h-full w-full object-contain select-none"
                      draggable={false}
                    />
                  </div>
                ))}
              </div>

              {/* 左右翻页：hover 图片时才显示 */}
              {total > 1 && (
                <>
                  <button
                    type="button"
                    onClick={prev}
                    aria-label="上一张"
                    className="absolute left-3 top-1/2 -translate-y-1/2 h-9 w-9 rounded-full bg-black/45 text-white flex items-center justify-center hover:bg-black/70 transition-all duration-200 opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto"
                  >
                    <LeftOutlined />
                  </button>
                  <button
                    type="button"
                    onClick={next}
                    aria-label="下一张"
                    className="absolute right-3 top-1/2 -translate-y-1/2 h-9 w-9 rounded-full bg-black/45 text-white flex items-center justify-center hover:bg-black/70 transition-all duration-200 opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto"
                  >
                    <RightOutlined />
                  </button>
                </>
              )}

              {/* 翻页圆点：浮于图片之上 */}
              {total > 1 && (
                <div className="absolute bottom-3 left-1/2 z-20 -translate-x-1/2 flex items-center gap-2 rounded-full px-3 py-2">
                  {images.map((url, index) => (
                    <button
                      key={`dot-${url}-${index}`}
                      type="button"
                      onClick={() => goTo(index)}
                      aria-label={`第 ${index + 1} 张`}
                      aria-current={index === currentIndex}
                      className={`h-[6px] w-[6px] rounded-full transition-all duration-200 ${
                        index === currentIndex ? 'bg-white' : 'bg-white/45 hover:bg-white/90'
                      }`}
                    />
                  ))}
                </div>
              )}
            </>
          ) : (
            <div className="absolute inset-0 flex items-center justify-center">
              <span className="text-gray-400 text-sm">暂无图片</span>
            </div>
          )}
        </div>

        {/* 右侧：图集信息 */}
        <div
          className="gallery-preview-panel flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-white p-5 lg:p-6"
          style={
            frame.isDesktop
              ? { width: INFO_PANEL_WIDTH, flex: 'none' }
              : { maxHeight: '42vh' }
          }
        >
          {/* 标题 + 模型 + 尺寸 */}
          <h2 className="text-lg lg:text-xl font-bold text-gray-900 break-words leading-snug">
            {title}
          </h2>

          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
            {model && (
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-orange-50 text-orange-600">
                {model}
              </span>
            )}
            {ratio && (
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-orange-50 text-gray-600">
                {ratio}
              </span>
            )}
          </div>

          {/* 提示词块 */}
          <div className="mt-4 flex-1">
            {/*<div className="text-xs font-medium text-gray-500 mb-1">提示词</div>*/}
            {prompt ? (
              <div className="rounded-xl border border-zinc-200 p-4 text-sm font-sans leading-relaxed text-zinc-950 whitespace-pre-wrap break-words max-h-[50vh] overflow-y-auto dark:bg-zinc-800 dark:border-zinc-700 dark:text-zinc-50">
                {prompt}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-zinc-200 bg-white p-4 text-sm leading-relaxed text-gray-400 dark:bg-zinc-900 dark:border-zinc-700">
                该图集暂无提示词
              </div>
            )}
          </div>

          {/* 数据与发布日期 */}
          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-gray-500 border-t border-gray-100 pt-3">
            <span className="flex items-center">
              <EyeOutlined className="mr-1 text-sm" />
              {formatNumber(viewCount)} 浏览
            </span>
            <span className="flex items-center">
              <HeartOutlined className="mr-1 text-sm" />
              {formatNumber(likeCount)} 点赞
            </span>
            <span className="flex items-center">
              <MessageOutlined className="mr-1 text-sm" />
              {formatNumber(commentCount)} 评论
            </span>
            {publishTime && (
              <span className="flex items-center">
                <CalendarOutlined className="mr-1 text-sm" />
                {formatDate(publishTime)}
              </span>
            )}
          </div>

          {/* 操作按钮 */}
          <div className="mt-4 flex items-center gap-3">
            <button
              type="button"
              onClick={handleCopyPrompt}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-gray-300 text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors"
            >
              <CopyOutlined className="text-sm" />
              复制提示词
            </button>
            <button
              type="button"
              onClick={handleUsePrompt}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-black text-white text-sm font-medium hover:bg-black/80 transition-colors ml-auto"
            >
              <ThunderboltOutlined className="text-sm" />
              使用提示词
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

function formatNumber(num?: number): string {
  if (!num) return '0';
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
  if (Number.isNaN(date.getTime())) return '';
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
