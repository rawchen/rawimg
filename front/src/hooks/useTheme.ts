import { useCallback, useEffect, useState } from 'react';
import {
  resolveTheme,
  THEME_CHANGE_EVENT,
  THEME_DARK,
  toggleTheme,
  type ThemeMode,
} from '@/lib/theme';

/**
 * 主题状态 Hook
 *
 * - 主题变化（手动切换 / 定时自动切换）时同步更新组件状态
 * - 返回当前模式与切换方法
 */
export function useTheme() {
  const [theme, setThemeState] = useState<ThemeMode>(() => resolveTheme());

  useEffect(() => {
    const handleChange = (event: Event) => {
      const detail = (event as CustomEvent<{ theme?: ThemeMode }>).detail;
      if (detail?.theme) {
        setThemeState(detail.theme);
      }
    };

    document.addEventListener(THEME_CHANGE_EVENT, handleChange);
    return () => document.removeEventListener(THEME_CHANGE_EVENT, handleChange);
  }, []);

  const toggle = useCallback(() => {
    setThemeState(toggleTheme());
  }, []);

  return {
    theme,
    isDark: theme === THEME_DARK,
    isLight: theme !== THEME_DARK,
    toggle,
  };
}
