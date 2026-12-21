import { useState, useEffect } from 'react';
import { ArrowUpOutlined } from '@ant-design/icons';

const SCROLL_CONTAINER_ID = 'scroll-container';

/**
 * 全站滚动容器（App.tsx 中的 <main id="scroll-container">）。
 * 由于 html/body 被设置为 overflow: hidden，实际滚动的是该容器而不是 window，
 * 因此需要监听该容器的 scroll 事件并对它执行滚动。
 */
function getScrollContainer(): HTMLElement | null {
  return document.getElementById(SCROLL_CONTAINER_ID);
}

export function ScrollToTop({ threshold = 200 }: { threshold?: number }) {
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const container = getScrollContainer();
    if (!container) {
      return;
    }

    const toggleVisibility = () => {
      // 向下滚动超过阈值时显示按钮
      setIsVisible(container.scrollTop > threshold);
    };

    toggleVisibility();
    container.addEventListener('scroll', toggleVisibility, { passive: true });
    return () => container.removeEventListener('scroll', toggleVisibility);
  }, [threshold]);

  const scrollToTop = () => {
    const container = getScrollContainer();
    if (container) {
      container.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  return (
    <button
      onClick={scrollToTop}
      className={`
        fixed z-40
        bottom-6 right-6
        sm:bottom-8 sm:right-8
        lg:bottom-24 lg:right-8
        xl:bottom-24 xl:right-[calc((100vw-80rem)/2-3rem)]
        w-12 h-12 sm:w-14 sm:h-14
        bg-black hover:bg-black/80
        text-white
        rounded-full
        shadow-[0_10px_25px_rgba(0,0,0,0.25)] hover:shadow-[0_14px_35px_rgba(0,0,0,0.35)]
        flex items-center justify-center
        transition-all ease-in-out duration-150
        hover:scale-110 active:scale-95
        ${isVisible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4 pointer-events-none'}
      `}
      aria-label="返回顶部"
    >
      <ArrowUpOutlined className="text-xl sm:text-2xl" />
    </button>
  );
}
