import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  ClockCircleFilled,
  DownCircleFilled,
  FireFilled,
  HeartFilled,
  SyncOutlined
} from '@ant-design/icons';
import { GalleryMasonry } from '@/components/gallery/GalleryMasonry';
import { GalleryPreviewModal } from '@/components/gallery/GalleryPreviewModal';
import { ScrollToTop } from '@/components/common/ScrollToTop';
import { galleryApi } from '@/api';
import { useAuth } from '@/context/AuthContext';
import { useInfiniteScroll } from '@/hooks/useInfiniteScroll';
import type { Gallery } from '@/types';

const validSorts = ['latest', 'like', 'hot', 'down'] as const;
type SortType = typeof validSorts[number];

/** 瀑布流单次加载的图集数量 */
const PAGE_SIZE = 24;

/** 距离底部多少像素时开始加载下一批 */
const LOAD_THRESHOLD = 800;

export function HomePage() {
  const location = useLocation();
  const { isAuthenticated, refreshUser } = useAuth();
  const [galleries, setGalleries] = useState<Gallery[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  // 下一批需要加载的页码
  const [nextPage, setNextPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [total, setTotal] = useState(0);
  // 当前预览的图集（打开图集弹窗，不跳转详情页）
  const [previewGallery, setPreviewGallery] = useState<Gallery | null>(null);

  // 处理路径：/galleries/latest -> latest, /galleries -> latest
  const pathParts = location.pathname.split('/').filter(Boolean);
  const pathSort = pathParts[0] === 'galleries' ? (pathParts[1] || 'latest') : (pathParts[0] || 'latest');
  const sortBy: SortType = validSorts.includes(pathSort as SortType) ? pathSort as SortType : 'latest';

  // 兼容旧链接 ?page=N：从指定页开始加载，之后继续向下懒加载
  const startPage = useMemo(() => {
    const raw = Number.parseInt(new URLSearchParams(location.search).get('page') || '1', 10);
    return Number.isFinite(raw) && raw > 0 ? raw : 1;
  }, [location.search]);

  // 请求序号：用于丢弃过期响应
  const requestSeqRef = useRef(0);
  // 在途请求去重：同一「排序 + 页码」只允许一个请求
  const pendingKeysRef = useRef<Set<string>>(new Set());

  const loadGalleries = useCallback(async (targetPage: number, append: boolean) => {
    const requestKey = `${sortBy}:${targetPage}`;
    if (pendingKeysRef.current.has(requestKey)) return;
    pendingKeysRef.current.add(requestKey);

    const seq = ++requestSeqRef.current;
    if (append) {
      setLoadingMore(true);
    } else {
      setLoading(true);
    }

    try {
      const result = await galleryApi.getGalleries(targetPage, PAGE_SIZE, sortBy);
      // 期间已发出更新的请求，本次响应作废
      if (seq !== requestSeqRef.current) return;

      const items = result.content ?? result.records ?? [];
      setGalleries((prev) => (append ? [...prev, ...items] : items));
      setTotalPages(result.totalPages ?? 0);
      setTotal(result.totalElements ?? 0);
      setNextPage(targetPage + 1);
    } catch (error) {
      console.error('Failed to fetch galleries:', error);
    } finally {
      pendingKeysRef.current.delete(requestKey);
      if (seq === requestSeqRef.current) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, [sortBy]);

  // 首次进入 / 切换排序：重置列表并从起始页开始加载
  useEffect(() => {
    setGalleries([]);
    setNextPage(startPage);
    loadGalleries(startPage, false);
    // 切换排序时回到顶部
    document.getElementById('scroll-container')?.scrollTo({ top: 0 });
  }, [sortBy, startPage, loadGalleries]);

  // 每次进入主页时刷新用户数据（如果已登录）
  useEffect(() => {
    if (isAuthenticated) {
      refreshUser().catch(() => {
        console.log('Failed to refresh user data on home page');
      });
    }
  }, []);

  const hasMore = totalPages > 0 && nextPage <= totalPages;

  const handleLoadMore = useCallback(() => {
    if (!hasMore) return;
    loadGalleries(nextPage, true);
  }, [hasMore, loadGalleries, nextPage]);

  // 滚动到底部自动加载下一批（瀑布流懒加载）
  useInfiniteScroll(handleLoadMore, {
    enabled: hasMore && !loading && !loadingMore,
    threshold: LOAD_THRESHOLD,
    // 列表追加后重新检测一次，避免内容不足一屏时无法继续加载
    watch: galleries.length,
  });

  const sortLabels: Record<string, string> = {
    latest: '最新',
    like: '喜爱',
    hot: '热门',
    down: '下载',
  };

  return (
    <div className="dot-pattern">
      <div className="max-w-7xl mx-auto px-2 sm:px-6 lg:px-8 py-4 sm:py-6 lg:py-8">
      {/*<div className=" max-w-7xl mx-auto px-2 sm:px-6 lg:px-8 py-8">*/}
        {/* Page Title */}
        <div className="mb-2 md:mb-6 hidden md:block">
          <span className="text-3xl mr-3 font-bold text-black">
            {sortLabels[sortBy] || ''}图集
          </span>
          {sortBy === 'latest' && <ClockCircleFilled className="text-3xl text-red-500" />}
          {sortBy === 'hot' && <FireFilled className="text-3xl text-red-500" />}
          {sortBy === 'like' && <HeartFilled className="text-3xl text-red-500" />}
          {sortBy === 'down' && <DownCircleFilled className="text-3xl text-red-500" />}
          <p className="mt-2 text-gray-500">发现更多精彩图片集</p>
        </div>

        {/* Loading State */}
        {loading ? (
          <div className="flex items-center justify-center py-20">
            <SyncOutlined className="text-5xl text-gray-400" spin />
          </div>
        ) : galleries.length === 0 ? (
          <div className="text-center py-20">
            <p className="text-gray-500 text-lg">暂无图集</p>
          </div>
        ) : (
          <>
            {/* 瀑布流布局：滚动到底部自动懒加载下一批 */}
            <GalleryMasonry
              galleries={galleries}
              onClick={(item) => setPreviewGallery(item)}
            />

            {/* 加载状态 / 手动加载更多 */}
            <div className="mt-8 flex flex-col items-center justify-center gap-3">
              {loadingMore ? (
                <div className="flex items-center gap-2 text-sm text-gray-500">
                  <SyncOutlined spin />
                  <span>正在加载更多图集...</span>
                </div>
              ) : hasMore ? (
                <button
                  type="button"
                  onClick={handleLoadMore}
                  className="px-4 py-2 rounded-lg border border-gray-300 text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors"
                >
                  加载更多
                </button>
              ) : (
                <span className="text-sm text-gray-400">
                  已经到底啦，共 {total} 个图集
                </span>
              )}
            </div>
          </>
        )}

        <ScrollToTop />
      </div>

      {/* 图集预览弹窗 */}
      <GalleryPreviewModal
        gallery={previewGallery}
        open={!!previewGallery}
        onClose={() => setPreviewGallery(null)}
      />
    </div>
  );
}
