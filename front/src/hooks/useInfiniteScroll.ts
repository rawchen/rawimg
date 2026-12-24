import { useEffect, useRef } from 'react';

/** 全站滚动容器（App.tsx 中的 <main id="scroll-container">） */
const DEFAULT_CONTAINER_ID = 'scroll-container';

interface UseInfiniteScrollOptions {
  /** 是否允许触发加载（加载中或没有更多数据时传 false） */
  enabled: boolean;
  /** 距离底部多少像素时触发加载 */
  threshold?: number;
  /** 滚动容器元素 ID，默认 #scroll-container */
  containerId?: string;
  /** 该值变化时重新检测是否需要加载（如列表追加内容后） */
  watch?: unknown;
}

/**
 * 滚动到底部附近时触发「加载更多」（瀑布流懒加载）。
 * <p>
 * 站点 html/body 为 overflow: hidden，实际滚动的是 #scroll-container 容器，
 * 因此监听该容器的 scroll 事件而不是 window。
 * <p>
 * 内容不足一屏时（scrollHeight === clientHeight）同样会触发加载，
 * 保证首屏数据量少时可以继续自动补齐。
 */
export function useInfiniteScroll(onLoadMore: () => void, options: UseInfiniteScrollOptions) {
  const { enabled, threshold = 600, containerId = DEFAULT_CONTAINER_ID, watch } = options;

  // 用 ref 保存最新回调，避免因回调变化而反复解绑/绑定滚动监听
  const callbackRef = useRef(onLoadMore);

  useEffect(() => {
    callbackRef.current = onLoadMore;
  });

  useEffect(() => {
    if (!enabled) return;

    const container = document.getElementById(containerId);
    if (!container) return;

    const check = () => {
      const { scrollTop, scrollHeight, clientHeight } = container;
      if (scrollHeight - scrollTop - clientHeight <= threshold) {
        callbackRef.current();
      }
    };

    // 首次绑定时立即检测一次（内容可能不足以撑满容器）
    check();
    container.addEventListener('scroll', check, { passive: true });
    window.addEventListener('resize', check);
    return () => {
      container.removeEventListener('scroll', check);
      window.removeEventListener('resize', check);
    };
  }, [enabled, threshold, containerId, watch]);
}
