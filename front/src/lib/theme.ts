/**
 * 主题（亮色 / 暗色）管理
 *
 * 规则：
 *  1. 用户手动切换过一次 → 记录到 localStorage，之后一直沿用手动设置的模式；
 *  2. 从未手动切换过 → 按时间自动判断：19:00 - 次日 06:00 为暗色，其余时间为亮色。
 */

export const THEME_STORAGE_KEY = 'blog_theme_mode';

export type ThemeMode = 'light' | 'dark';

export const THEME_LIGHT: ThemeMode = 'light';
export const THEME_DARK: ThemeMode = 'dark';

/** 自动切换的暗色时段：19:00 ~ 06:00 */
const DARK_START_HOUR = 19;
const DARK_END_HOUR = 6;

/** 主题变更事件名（图标等订阅者监听） */
export const THEME_CHANGE_EVENT = 'themechange';

/**
 * 根据当前时间判断应使用的模式
 */
export function getAutoTheme(): ThemeMode {
  const hour = new Date().getHours();
  const isDark = hour >= DARK_START_HOUR || hour < DARK_END_HOUR;
  return isDark ? THEME_DARK : THEME_LIGHT;
}

/**
 * 读取用户手动设置过的模式（没有则返回 null）
 */
export function getStoredTheme(): ThemeMode | null {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === THEME_LIGHT || stored === THEME_DARK) {
      return stored;
    }
  } catch (e) {
    /* localStorage 不可用（隐私模式等）时静默降级 */
  }
  return null;
}

/**
 * 当前生效的模式：手动优先，否则自动
 */
export function resolveTheme(): ThemeMode {
  return getStoredTheme() || getAutoTheme();
}

/**
 * 把模式应用到 DOM
 */
export function applyTheme(theme: ThemeMode): ThemeMode {
  if (typeof document === 'undefined') return THEME_LIGHT;
  const target: ThemeMode = theme === THEME_DARK ? THEME_DARK : THEME_LIGHT;
  const root = document.documentElement;
  root.setAttribute('data-theme', target);
  root.classList.toggle('dark', target === THEME_DARK);
  // 同步浏览器表单控件 / 滚动条等原生 UI 的配色
  root.style.colorScheme = target;
  // 通知订阅者（图标同步等）
  document.dispatchEvent(
    new CustomEvent<{ theme: ThemeMode }>(THEME_CHANGE_EVENT, { detail: { theme: target } })
  );
  return target;
}

/**
 * 手动切换并持久化
 */
export function setTheme(theme: ThemeMode): ThemeMode {
  const target: ThemeMode = theme === THEME_DARK ? THEME_DARK : THEME_LIGHT;
  try {
    localStorage.setItem(THEME_STORAGE_KEY, target);
  } catch (e) {
    /* ignore */
  }
  applyTheme(target);
  return target;
}

/**
 * 在两种模式之间切换
 * @returns 切换后的模式
 */
export function toggleTheme(): ThemeMode {
  const current =
    (typeof document !== 'undefined' &&
      (document.documentElement.getAttribute('data-theme') as ThemeMode | null)) ||
    resolveTheme();
  return setTheme(current === THEME_DARK ? THEME_LIGHT : THEME_DARK);
}

let autoTimer: ReturnType<typeof setInterval> | null = null;

/**
 * 初始化主题：
 *  - 立即应用（避免闪白由 index.html 内联脚本先行处理）
 *  - 若用户从未手动设置，则每分钟检查一次时间，跨越 19:00 / 06:00 时自动切换
 */
export function initTheme(): ThemeMode {
  const current = applyTheme(resolveTheme());

  // 清掉旧的定时器，避免重复注册
  if (autoTimer) {
    clearInterval(autoTimer);
    autoTimer = null;
  }

  autoTimer = setInterval(() => {
    // 一旦用户手动切换过，就不再自动干预
    if (getStoredTheme()) return;
    const auto = getAutoTheme();
    if (document.documentElement.getAttribute('data-theme') !== auto) {
      applyTheme(auto);
    }
  }, 60 * 1000);

  return current;
}
