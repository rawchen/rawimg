import { useTheme } from '@/hooks/useTheme';
import { cn } from '@/lib/utils';

/**
 * 太阳图标（亮色主题显示）
 */
export function SunIcon({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="12" cy="12" r="4.3" />
      <path d="M12 2.3v2.4M12 19.3v2.4M2.3 12h2.4M19.3 12h2.4M4.9 4.9l1.7 1.7M17.4 17.4l1.7 1.7M19.1 4.9l-1.7 1.7M6.6 17.4l-1.7 1.7" />
    </svg>
  );
}

/**
 * 月亮图标（暗色主题显示）
 */
export function MoonIcon({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z" />
      <path d="M17.5 3.8v2.4M16.3 5h2.4" />
    </svg>
  );
}

/**
 * 主题切换按钮
 * - 亮色主题展示太阳图标，暗色主题展示月亮图标
 * - 手动切换一次后记录到 localStorage，之后一直沿用手动设置
 */
export function ThemeToggle({ className = '' }: { className?: string }) {
  const { isDark, toggle } = useTheme();
  const label = isDark ? '切换到亮色模式' : '切换到暗色模式';

  return (
    <button
      type="button"
      onClick={toggle}
      title={label}
      aria-label={label}
      className={cn(
        'theme-toggle flex items-center justify-center w-9 h-9 rounded-full',
        'text-gray-500 hover:text-orange-600 hover:bg-orange-50',
        'transition-all duration-300 cursor-pointer',
        className
      )}
    >
      <span className="theme-toggle-icon flex items-center justify-center">
        {isDark ? <MoonIcon className="w-5 h-5" /> : <SunIcon className="w-5 h-5" />}
      </span>
    </button>
  );
}
