import axios, { AxiosError } from 'axios';
import {
  AuthResponse,
  Captcha,
  Gallery,
  GalleryDetail,
  PageResponse,
  Comment,
  SysUser,
  CurrentUser,
  DashboardStats,
  Order,
  CardKey,
  R, UserStats, Feedback, GalleryImageDto
} from '@/types';
import { message } from "antd";

const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Add auth token to requests
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Handle response - 统一处理R类型响应
api.interceptors.response.use(
  (response) => {
    const data = response.data as R;
    // code === 0 表示成功，直接返回data.data
    if (data.code === 0) {
      // 返回 data.data，由具体 API 方法指定类型
      return data.data as any;
    } else {
      // 业务错误，抛出异常
      const error = new Error(data.msg || '请求失败') as Error & { code: number; msg: string };
      (error as any).code = data.code;
      (error as any).msg = data.msg;
      return Promise.reject(error);
    }
  },
  (error: AxiosError<R>) => {
    // HTTP错误或网络错误
    if (error.response?.data) {
      const data = error.response.data;
      const err = new Error(data.msg || '请求失败') as Error & { code: number; msg: string };
      (err as any).code = data.code || error.response.status;
      (err as any).msg = data.msg || '请求失败';
      
      // 401 未登录或token过期，清除登录状态并跳转首页
      if (data.code === 401 || error.response.status === 401) {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        window.location.href = '/';
        return Promise.reject(err);
      }

      // 403 权限不足：非admin接口的403说明token已失效（Spring Security未认证默认返回403），
      // 需要清除登录状态并跳转首页；admin接口的403是真正的权限不足，不清除登录状态
      if (data.code === 403 || error.response.status === 403) {
        const requestUrl = error.config?.url || '';
        if (!requestUrl.includes('/admin/')) {
          localStorage.removeItem('token');
          localStorage.removeItem('user');
          window.location.href = '/';
          return Promise.reject(err);
        }
      }
      return Promise.reject(err);
    }
    
    // 网络错误等
    if (error.code === 'ECONNREFUSED') {
      message.error('服务器未运行，请检查服务器状态');
    } else if (error.code === 'ENOTFOUND') {
      message.error('域名解析失败');
    } else {
      message.error(error.message);
    }
    return Promise.reject(error);
  }
);

// Auth API
export const authApi = {
  getCaptcha: () => api.post<Captcha>('/auth/captcha') as unknown as Promise<Captcha>,

  sendRegisterEmailCode: (email: string) =>
    api.post<void>('/auth/send-email-code', { email }) as unknown as Promise<void>,

  register: (data: {
    username: string;
    email: string;
    password: string;
    captchaAnswer: string;
    captchaSessionId: string;
    emailCode: string;
  }) => api.post<AuthResponse>('/auth/register', data) as unknown as Promise<AuthResponse>,

  login: (data: {
    username: string;
    password: string;
    captchaAnswer: string;
    captchaSessionId: string;
  }) => api.post<AuthResponse>('/auth/login', data) as unknown as Promise<AuthResponse>,

  getCurrentUser: () => api.get<AuthResponse>('/auth/me') as unknown as Promise<AuthResponse>,

  logout: () => api.post<void>('/auth/logout') as unknown as Promise<void>,
};

// Gallery API
export const galleryApi = {
  getGalleries: (page = 1, size = 20, sortBy = 'latest') =>
    api.post<PageResponse<Gallery>>('/public/galleries', { page, size, sortBy }) as unknown as Promise<PageResponse<Gallery>>,

  getGalleryDetail: (id: number) =>
    api.get<GalleryDetail>(`/public/galleries/${id}`) as unknown as Promise<GalleryDetail>,

  getRecommendedGalleries: (id: number) =>
    api.get<Gallery[]>(`/public/galleries/${id}/recommend`) as unknown as Promise<Gallery[]>,

  toggleLike: (id: number) =>
    api.post<{ liked: boolean }>(`/galleries/${id}/like`) as unknown as Promise<{ liked: boolean }>,

  toggleFavorite: (id: number) =>
    api.post<{ favorited: boolean }>(`/galleries/${id}/favorite`) as unknown as Promise<{ favorited: boolean }>,

  download: (id: number) =>
    api.post<{ downloadLink: string }>(`/galleries/${id}/download`) as unknown as Promise<{ downloadLink: string }>,

  /** 发布图集到公共图集列表 */
  publishGallery: (data: {
    taskId?: string;
    imageUrls?: string[];
    title?: string;
    description?: string;
    prompt?: string;
    /** 是否一并存储参考图（默认 true） */
    storeReferenceImages?: boolean;
    referenceImageUrls?: string[];
  }) =>
    api.post<GalleryPublishResult>('/galleries/publish', data) as unknown as Promise<GalleryPublishResult>,
};

/** 发布图集结果 */
export interface GalleryPublishResult {
  galleryId: number;
  coverUrl: string;
  duplicated: boolean;
}

// Comment API
export const commentApi = {
  getComments: (galleryId: number, page = 1, size = 20) =>
    api.get<PageResponse<Comment>>(`/public/galleries/${galleryId}/comments`, { params: { page, size } }) as unknown as Promise<PageResponse<Comment>>,

  createComment: (galleryId: number, content: string, captchaAnswer: string, captchaSessionId: string, parentId?: number) =>
    api.post<Comment>(`/galleries/${galleryId}/comments`, { content, captchaAnswer, captchaSessionId, parentId }) as unknown as Promise<Comment>,

  deleteComment: (id: number) =>
    api.delete<void>(`/comments/${id}`) as unknown as Promise<void>,
};

// User API
export const userApi = {
  getProfile: (id: number) => api.get<SysUser>(`/users/${id}`) as unknown as Promise<SysUser>,

  getCurrentUser: () => api.get<CurrentUser>('/users/me') as unknown as Promise<CurrentUser>,

  updateProfile: (data: { avatar?: string; email?: string }) =>
    api.put<SysUser>('/users/profile', data) as unknown as Promise<SysUser>,

  getFavorites: (id: number, page = 1, size = 20) =>
    api.get<PageResponse<Gallery>>(`/users/${id}/favorites`, { params: { page, size } }) as unknown as Promise<PageResponse<Gallery>>,

  getOrders: (page = 1, size = 20) =>
    api.get<PageResponse<Order>>('/users/orders', { params: { page, size } }) as unknown as Promise<PageResponse<Order>>,

  getStats: () => api.get<UserStats>('/users/stats') as unknown as Promise<UserStats>,

  sendEmailCode: (email: string) =>
    api.post<void>('/users/send-email-code', { email }) as unknown as Promise<void>,

  updateEmail: (data: { newEmail: string; code: string; password?: string }) =>
    api.put<SysUser>('/users/update-email', data) as unknown as Promise<SysUser>,

  updateNickname: (nickname: string) =>
    api.put<SysUser>('/users/update-nickname', { nickname }) as unknown as Promise<SysUser>,

  changePassword: (oldPassword: string, newPassword: string, confirmPassword: string) =>
    api.put<void>('/users/change-password', { oldPassword, newPassword, confirmPassword }) as unknown as Promise<void>,

  uploadImage: (file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return api.post<string>('/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }) as unknown as Promise<string>;
  },

  uploadImageToOss: (file: File, folder = 'expand-temp/') => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('folder', folder);
    return api.post<string>('/upload/oss', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }) as unknown as Promise<string>;
  },
};

// Admin API
export const adminApi = {
  // Dashboard
  getDashboardStats: () => api.get<DashboardStats>('/admin/dashboard/stats') as unknown as Promise<DashboardStats>,
  getLikesChart: () => api.get<{ title: string; count: number }[]>('/admin/dashboard/charts/likes') as unknown as Promise<{ title: string; count: number }[]>,
  getFavoritesChart: () => api.get<{ title: string; count: number }[]>('/admin/dashboard/charts/favorites') as unknown as Promise<{ title: string; count: number }[]>,
  getViewsChart: () => api.get<{ title: string; count: number }[]>('/admin/dashboard/charts/views') as unknown as Promise<{ title: string; count: number }[]>,
  getTrendChart: () => api.get<{ date: string; views: number; downloads: number; likes: number; favorites: number }[]>('/admin/dashboard/charts/trend') as unknown as Promise<{ date: string; views: number; downloads: number; likes: number; favorites: number }[]>,
  getViewsTrendChart: () => api.get<{ date: string; views: number; downloads: number; likes: number; favorites: number }[]>('/admin/dashboard/charts/views-trend') as unknown as Promise<{ date: string; views: number; downloads: number; likes: number; favorites: number }[]>,

  // Galleries
  getAllGalleries: (page = 1, size = 10, title?: string, status?: string, sortBy?: string) =>
    api.get<PageResponse<Gallery>>('/admin/galleries', { params: { page, size, title, status, sortBy } }) as unknown as Promise<PageResponse<Gallery>>,

  getGalleryForEdit: (id: number) =>
    api.get<{
      id: number;
      title: string;
      description: string;
      coverUrl: string;
      content: string;
      downloadLink: string;
      status: string;
      images: GalleryImageDto[];
    }>(`/admin/galleries/${id}`) as unknown as Promise<{
      id: number;
      title: string;
      description: string;
      coverUrl: string;
      content: string;
      downloadLink: string;
      status: string;
      images: GalleryImageDto[];
    }>,

  createGallery: (data: {
    title: string;
    description?: string;
    coverUrl: string;
    content?: string;
    downloadLink?: string;
    images?: GalleryImageDto[];
    status?: string;
  }) => api.post<Gallery>('/admin/galleries', data) as unknown as Promise<Gallery>,

  updateGallery: (id: number, data: {
    title: string;
    description?: string;
    coverUrl: string;
    content?: string;
    downloadLink?: string;
    images?: GalleryImageDto[];
  }) =>
    api.put<Gallery>(`/admin/galleries/${id}`, data) as unknown as Promise<Gallery>,

  updateGalleryStatus: (id: number, status: string) =>
    api.put<Gallery>(`/admin/galleries/${id}/status`, null, { params: { status } }) as unknown as Promise<Gallery>,

  deleteGallery: (id: number) => api.delete<void>(`/admin/galleries/${id}`) as unknown as Promise<void>,

  // Users
  getAllUsers: (page = 1, size = 20, role?: string) =>
    api.get<PageResponse<SysUser>>('/admin/users', { params: { page, size, role } }) as unknown as Promise<PageResponse<SysUser>>,

  updateUserRole: (id: number, role: string) =>
    api.put<SysUser>(`/admin/users/${id}/role`, null, { params: { role } }) as unknown as Promise<SysUser>,

  updateUserStatus: (id: number, status: string) =>
    api.put<SysUser>(`/admin/users/${id}/status`, null, { params: { status } }) as unknown as Promise<SysUser>,

  // Config
  getConfigs: () => api.get<{ configKey: string; configValue: string; configType: string; description: string; id: number }[]>('/admin/config') as unknown as Promise<{ configKey: string; configValue: string; configType: string; description: string; id: number }[]>,
  setConfig: (key: string, value: string, type: string, description?: string) =>
    api.post<void>('/admin/config', { key, value, type, description }) as unknown as Promise<void>,

  // Comments
  getAllComments: (page = 1, size = 20, userId?: number, galleryId?: number) =>
    api.get<PageResponse<{ id: number; userId: number; galleryId: number; content: string; createTime: string; parentId?: number }>>('/admin/comments', { params: { page, size, userId, galleryId } }) as unknown as Promise<PageResponse<{ id: number; userId: number; galleryId: number; content: string; createTime: string; parentId?: number }>>,

  deleteCommentAdmin: (id: number) =>
    api.delete<void>(`/admin/comments/${id}`) as unknown as Promise<void>,

  // Orders
  getAllOrders: (page = 1, size = 20, status?: string, orderType?: string) =>
    api.get<PageResponse<Order & { id: number; username: string; email: string; transactionId: string; payTime: string }>>('/admin/orders', { params: { page, size, status, orderType } }) as unknown as Promise<PageResponse<Order & { id: number; username: string; email: string; transactionId: string; payTime: string }>>,

  updateOrderStatus: (id: number, status: string) =>
    api.put<Order>(`/admin/orders/${id}/status`, null, { params: { status } }) as unknown as Promise<Order>,

  // Logs
  getAccessLogs: (page = 1, size = 20, action?: string, userId?: number, galleryId?: number) =>
    api.get<PageResponse<{ id: number; userId: number; galleryId: number; ip: string; region: string; userAgent: string; action: string; createTime: string }>>('/admin/logs', { params: { page, size, action, userId, galleryId } }) as unknown as Promise<PageResponse<{ id: number; userId: number; galleryId: number; ip: string; region: string; userAgent: string; action: string; createTime: string }>>,

  deleteLog: (id: number) =>
    api.delete<void>(`/admin/logs/${id}`) as unknown as Promise<void>,

  clearLogs: (days?: number) =>
    api.delete<void>('/admin/logs/clear', { params: { days } }) as unknown as Promise<void>,

  // User Actions
  getUserActions: (page = 1, size = 20, actionType?: string, userId?: number, galleryId?: number) =>
    api.get<PageResponse<{ id: number; userId: number; galleryId: number; actionType: string; createTime: string }>>('/admin/user-actions', { params: { page, size, actionType, userId, galleryId } }) as unknown as Promise<PageResponse<{ id: number; userId: number; galleryId: number; actionType: string; createTime: string }>>,

  deleteUserAction: (id: number) =>
    api.delete<void>(`/admin/user-actions/${id}`) as unknown as Promise<void>,

  clearUserActions: (actionType?: string, days?: number) =>
    api.delete<void>('/admin/user-actions/clear', { params: { actionType, days } }) as unknown as Promise<void>,

  // Upload
  uploadImage: (file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return api.post<string>('/admin/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }) as unknown as Promise<string>;
  },

  uploadImages: (files: File[]) => {
    const formData = new FormData();
    files.forEach(file => formData.append('files', file));
    return api.post<string[]>('/admin/upload/batch', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }) as unknown as Promise<string[]>;
  },

  // Card Keys
  getCardKeys: (page = 1, size = 10, status?: string, cardType?: string, batchNo?: string) =>
    api.get<PageResponse<CardKey>>('/admin/card-keys', { params: { page, size, status, cardType, batchNo } }) as unknown as Promise<PageResponse<CardKey>>,

  generateCardKeys: (cardType: string, cardValue: number, amount: number, quantity: number, expireDays?: number, remark?: string) =>
    api.post<CardKey[]>('/admin/card-keys/generate', null, { params: { cardType, cardValue, amount, quantity, expireDays, remark } }) as unknown as Promise<CardKey[]>,

  invalidateCardKey: (id: number) =>
    api.put<void>(`/admin/card-keys/${id}/invalidate`) as unknown as Promise<void>,

  getCardKeyBatchNos: () =>
    api.get<string[]>('/admin/card-keys/batch-nos') as unknown as Promise<string[]>,

  getCardKeyStats: () =>
    api.get<{ unusedCount: number; usedCount: number; expiredCount: number; totalCount: number }>('/admin/card-keys/stats') as unknown as Promise<{ unusedCount: number; usedCount: number; expiredCount: number; totalCount: number }>,

  // VIP Packages
  getVipPackages: () =>
    api.get<{ id: number; packageCode: string; packageName: string; days: number; dailyDownloadCount: number; price: number; sortOrder: number; popular: boolean; enabled: boolean; purchaseUrl: string; description: string }[]>('/admin/vip-packages') as unknown as Promise<{ id: number; packageCode: string; packageName: string; days: number; dailyDownloadCount: number; price: number; sortOrder: number; popular: boolean; enabled: boolean; purchaseUrl: string; description: string }[]>,

  createVipPackage: (data: { packageCode: string; packageName: string; days: number; dailyDownloadCount: number; price: number; sortOrder?: number; popular?: boolean; enabled?: boolean; purchaseUrl?: string; description?: string }) =>
    api.post<{ id: number; packageCode: string; packageName: string }>('/admin/vip-packages', data) as unknown as Promise<{ id: number; packageCode: string; packageName: string }>,

  updateVipPackage: (id: number, data: { packageCode?: string; packageName?: string; days?: number; dailyDownloadCount?: number; price?: number; sortOrder?: number; popular?: boolean; enabled?: boolean; purchaseUrl?: string; description?: string }) =>
    api.put<{ id: number; packageCode: string; packageName: string }>(`/admin/vip-packages/${id}`, data) as unknown as Promise<{ id: number; packageCode: string; packageName: string }>,

  deleteVipPackage: (id: number) =>
    api.delete<void>(`/admin/vip-packages/${id}`) as unknown as Promise<void>,

  toggleVipPackageEnabled: (id: number) =>
    api.put<void>(`/admin/vip-packages/${id}/toggle`) as unknown as Promise<void>,
};

// VIP Package API (public)
export const vipPackageApi = {
  getEnabledPackages: () =>
    api.get<{ id: number; packageCode: string; packageName: string; days: number; dailyDownloadCount: number; price: number; sortOrder: number; popular: boolean; purchaseUrl: string; description: string }[]>('/public/vip-packages') as unknown as Promise<{ id: number; packageCode: string; packageName: string; days: number; dailyDownloadCount: number; price: number; sortOrder: number; popular: boolean; purchaseUrl: string; description: string }[]>,
};

// Config API
export interface PublicConfig {
  siteTitle: string;
  siteDescription: string;
  freePreviewLimit: string;
  cardKeyPurchaseUrl: string;
  icpNumber: string;
  showPricing: string;
}

export const configApi = {
  getPublicConfig: () => api.get<PublicConfig>('/public/config') as unknown as Promise<PublicConfig>,
};

// Order API
export const orderApi = {
  createVipOrder: (days: number, paymentMethod: 'ALIPAY' | 'WECHAT') =>
    api.post<Order>('/orders/vip', { days, paymentMethod }) as unknown as Promise<Order>,

  createPointsOrder: (points: number, paymentMethod: 'ALIPAY' | 'WECHAT') =>
    api.post<Order>('/orders/points', { points, paymentMethod }) as unknown as Promise<Order>,

  getOrderStatus: (orderNo: string) =>
    api.get<Order>(`/orders/${orderNo}/status`) as unknown as Promise<Order>,
};

// Card Key API
export const cardKeyApi = {
  // 用户端 - 兑换卡密
  redeemCardKey: (cardCode: string) =>
    api.post<{ orderNo: string; orderType: string; amount: number; vipDays?: number; points?: number; message: string }>(
      '/card-keys/redeem', { cardCode }
    ) as unknown as Promise<{ orderNo: string; orderType: string; amount: number; vipDays?: number; points?: number; message: string }>,

  // 用户端 - 验证卡密
  validateCardKey: (cardCode: string) =>
    api.post<{ cardType: string; cardTypeName: string; cardValue: number; amount: number; status: string; expireTime: string | null }>(
      '/card-keys/validate', { cardCode }
    ) as unknown as Promise<{ cardType: string; cardTypeName: string; cardValue: number; amount: number; status: string; expireTime: string | null }>,
};

// RAW Image API
export const rawImageApi = {
  // 提取 RAW 文件预览图
  extractPreview: (file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return api.post<{
      previewUrl: string;
      filename: string;
      width: number;
      height: number;
      isRaw: boolean;
      exif: Record<string, unknown>;
    }>('/raw/preview', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }) as unknown as Promise<{
      previewUrl: string;
      filename: string;
      width: number;
      height: number;
      isRaw: boolean;
      exif: Record<string, unknown>;
    }>;
  },
};

// Feedback API
export const feedbackApi = {
  createFeedback: (data: { content: string; contact?: string; images?: string }) =>
    api.post<Feedback>('/feedback', data) as unknown as Promise<Feedback>,

  getFeedbackList: (page = 1, size = 20, status?: number) =>
    api.get<PageResponse<Feedback>>('/admin/feedback', { params: { page, size, status } }) as unknown as Promise<PageResponse<Feedback>>,

  deleteFeedback: (id: number) =>
    api.delete<void>(`/admin/feedback/${id}`) as unknown as Promise<void>,

  updateFeedbackStatus: (id: number, status: number, reply?: string) =>
    api.put<void>(`/admin/feedback/${id}/status`, null, { params: { status, reply } }) as unknown as Promise<void>,
};

// Image Enhance API
export const imageEnhanceApi = {
  // 异步增强图片 - 通过OSS URL
  enhanceImageAsync: (referenceUrl: string, category: string, prompt?: string, model?: string) => {
    const params = new URLSearchParams();
    params.append('referenceUrl', referenceUrl);
    params.append('category', category);
    if (prompt) {
      params.append('prompt', prompt);
    }
    if (model) {
      params.append('model', model);
    }
    return api.post<{ taskId: string; model: string }>('/image-enhance/enhance_async', params, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    }) as unknown as Promise<{ taskId: string; model: string }>;
  },

  // 查询任务结果
  getTaskResult: (taskId: string) =>
    api.get<{
      status: 'pending' | 'done' | 'error' | 'not_found';
      imageUrl?: string;
      originalImageUrl?: string;
      msg?: string;
    }>('/image-enhance/result', { params: { id: taskId } }) as unknown as Promise<{
      status: 'pending' | 'done' | 'error' | 'not_found';
      imageUrl?: string;
      originalImageUrl?: string;
      msg?: string;
    }>,

  // 获取历史记录
  getHistory: (page = 1, size = 12, status?: string) =>
    api.get<{
      records: ImageTaskRecord[];
      total: number;
      pages: number;
      current: number;
      size: number;
    }>('/image-enhance/history', { params: { page, size, status } }) as unknown as Promise<{
      records: ImageTaskRecord[];
      total: number;
      pages: number;
      current: number;
      size: number;
    }>,

  // 获取任务详情
  getTaskDetail: (taskId: string) =>
    api.get<ImageTaskRecord>(`/image-enhance/task/${taskId}`) as unknown as Promise<ImageTaskRecord>,
};

// Image Remove API
export const imageRemoveApi = {
  removeObjects: (file: File, category: string, model: string = 'gpt-image-2') => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('category', category);
    formData.append('model', model);
    return api.post<{
      originalFilename: string;
      removedUrl: string;
      category: string;
      cost: number;
    }>('/image-remove/remove', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }) as unknown as Promise<{
      originalFilename: string;
      removedUrl: string;
      category: string;
      cost: number;
    }>;
  },
};

// Image Matting API
export const imageMattingApi = {
  // 异步抠图
  mattingImageAsync: (originalImageUrl: string, subject: string, bgColor: string, model: string = 'gpt-image-2') => {
    const params = new URLSearchParams();
    params.append('originalImageUrl', originalImageUrl);
    params.append('subject', subject);
    params.append('bgColor', bgColor);
    params.append('model', model);
    return api.post<{ taskId: string; model: string }>('/image-matting/matting_async', params, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    }) as unknown as Promise<{ taskId: string; model: string }>;
  },

  // 查询任务结果
  getTaskResult: (taskId: string) =>
    api.get<{
      status: 'pending' | 'done' | 'error' | 'not_found';
      imageUrl?: string;
      originalImageUrl?: string;
      msg?: string;
    }>('/image-matting/result', { params: { id: taskId } }) as unknown as Promise<{
      status: 'pending' | 'done' | 'error' | 'not_found';
      imageUrl?: string;
      originalImageUrl?: string;
      msg?: string;
    }>,

  // 获取历史记录
  getHistory: (page = 1, size = 12, status?: string) =>
    api.get<{
      records: ImageTaskRecord[];
      total: number;
      pages: number;
      current: number;
      size: number;
    }>('/image-matting/history', { params: { page, size, status } }) as unknown as Promise<{
      records: ImageTaskRecord[];
      total: number;
      pages: number;
      current: number;
      size: number;
    }>,

  // 获取任务详情
  getTaskDetail: (taskId: string) =>
    api.get<ImageTaskRecord>(`/image-matting/task/${taskId}`) as unknown as Promise<ImageTaskRecord>,
};

// Image Restore API
export const imageRestoreApi = {
  // 异步老照片修复
  restoreImageAsync: (originalImageUrl: string, colorMode: string, grainMode: string, clarity: string, model: string = 'gpt-image-2') => {
    const params = new URLSearchParams();
    params.append('originalImageUrl', originalImageUrl);
    params.append('colorMode', colorMode);
    params.append('grainMode', grainMode);
    params.append('clarity', clarity);
    params.append('model', model);
    return api.post<{ taskId: string; model: string }>('/image-restore/restore_async', params, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    }) as unknown as Promise<{ taskId: string; model: string }>;
  },

  // 查询任务结果
  getTaskResult: (taskId: string) =>
    api.get<{
      status: 'pending' | 'done' | 'error' | 'not_found';
      imageUrl?: string;
      originalImageUrl?: string;
      msg?: string;
    }>('/image-restore/result', { params: { id: taskId } }) as unknown as Promise<{
      status: 'pending' | 'done' | 'error' | 'not_found';
      imageUrl?: string;
      originalImageUrl?: string;
      msg?: string;
    }>,

  // 获取历史记录
  getHistory: (page = 1, size = 12, status?: string) =>
    api.get<{
      records: ImageTaskRecord[];
      total: number;
      pages: number;
      current: number;
      size: number;
    }>('/image-restore/history', { params: { page, size, status } }) as unknown as Promise<{
      records: ImageTaskRecord[];
      total: number;
      pages: number;
      current: number;
      size: number;
    }>,

  // 获取任务详情
  getTaskDetail: (taskId: string) =>
    api.get<ImageTaskRecord>(`/image-restore/task/${taskId}`) as unknown as Promise<ImageTaskRecord>,
};

// Image Beauty API
export const imageBeautyApi = {
  // 异步美颜
  beautyImageAsync: (originalImageUrl: string, prompt: string, model: string = 'gpt-image-2') => {
    const params = new URLSearchParams();
    params.append('originalImageUrl', originalImageUrl);
    params.append('prompt', prompt);
    params.append('model', model);
    return api.post<{ taskId: string; model: string }>('/image-beauty/beauty_async', params, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    }) as unknown as Promise<{ taskId: string; model: string }>;
  },

  // 查询任务结果
  getTaskResult: (taskId: string) =>
    api.get<{
      status: 'pending' | 'done' | 'error' | 'not_found';
      imageUrl?: string;
      originalImageUrl?: string;
      msg?: string;
    }>('/image-beauty/result', { params: { id: taskId } }) as unknown as Promise<{
      status: 'pending' | 'done' | 'error' | 'not_found';
      imageUrl?: string;
      originalImageUrl?: string;
      msg?: string;
    }>,

  // 获取历史记录
  getHistory: (page = 1, size = 12, status?: string) =>
    api.get<{
      records: ImageTaskRecord[];
      total: number;
      pages: number;
      current: number;
      size: number;
    }>('/image-beauty/history', { params: { page, size, status } }) as unknown as Promise<{
      records: ImageTaskRecord[];
      total: number;
      pages: number;
      current: number;
      size: number;
    }>,

  // 获取任务详情
  getTaskDetail: (taskId: string) =>
    api.get<ImageTaskRecord>(`/image-beauty/task/${taskId}`) as unknown as Promise<ImageTaskRecord>,
};

// Image Clothes API
export const imageClothesApi = {
  // 异步换装
  clothesImageAsync: (personImageUrl: string, clothesImageUrls: string[], prompt: string, size: string, model: string = 'gpt-image-2') => {
    const params = new URLSearchParams();
    params.append('personImageUrl', personImageUrl);
    params.append('clothesImageUrls', JSON.stringify(clothesImageUrls));
    params.append('prompt', prompt);
    params.append('size', size);
    params.append('model', model);
    return api.post<{ taskId: string; model: string }>('/image-clothes/clothes_async', params, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    }) as unknown as Promise<{ taskId: string; model: string }>;
  },

  // 查询任务结果
  getTaskResult: (taskId: string) =>
    api.get<{
      status: 'pending' | 'done' | 'error' | 'not_found';
      imageUrl?: string;
      originalImageUrl?: string;
      msg?: string;
    }>('/image-clothes/result', { params: { id: taskId } }) as unknown as Promise<{
      status: 'pending' | 'done' | 'error' | 'not_found';
      imageUrl?: string;
      originalImageUrl?: string;
      msg?: string;
    }>,

  // 获取历史记录
  getHistory: (page = 1, size = 12, status?: string) =>
    api.get<{
      records: ImageTaskRecord[];
      total: number;
      pages: number;
      current: number;
      size: number;
    }>('/image-clothes/history', { params: { page, size, status } }) as unknown as Promise<{
      records: ImageTaskRecord[];
      total: number;
      pages: number;
      current: number;
      size: number;
    }>,

  // 获取任务详情
  getTaskDetail: (taskId: string) =>
    api.get<ImageTaskRecord>(`/image-clothes/task/${taskId}`) as unknown as Promise<ImageTaskRecord>,

  // 素材库模式异步换装（人物图 + 服装图 + 姿态图 三张参考图）
  materialClothesImageAsync: (data: {
    personAssetId?: number | null;
    personImageUrl?: string | null;
    costumeAssetId: number;
    poseAssetId: number;
    styleCode: string;
    sceneCode?: string;
    prompt?: string;
    size: string;
    model?: string;
  }) => {
    const params = new URLSearchParams();
    if (data.personAssetId) params.append('personAssetId', String(data.personAssetId));
    if (data.personImageUrl) params.append('personImageUrl', data.personImageUrl);
    params.append('costumeAssetId', String(data.costumeAssetId));
    params.append('poseAssetId', String(data.poseAssetId));
    params.append('styleCode', data.styleCode);
    params.append('sceneCode', data.sceneCode || 'bedroom');
    if (data.prompt) params.append('prompt', data.prompt);
    params.append('size', data.size);
    params.append('model', data.model || 'gpt-image-2');
    return api.post<{ taskId: string; model: string; cost: number }>('/image-clothes/material_async', params, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    }) as unknown as Promise<{ taskId: string; model: string; cost: number }>;
  },
};

// Material Library API（人物 / 服装 / 姿态）
export const materialApi = {
  // 分类列表
  categories: (params?: { groupType?: string; libraryType?: string }) =>
    api.get<MaterialCategory[]>('/material-library/categories', { params }) as unknown as Promise<MaterialCategory[]>,

  // 素材列表
  assets: (params: {
    groupType?: string;
    libraryType?: string;
    categoryCode?: string;
    keyword?: string;
    page?: number;
    size?: number;
  }) =>
    api.get<MaterialPageResponse>('/material-library/assets', { params }) as unknown as Promise<MaterialPageResponse>,

  // 素材详情
  asset: (id: number) =>
    api.get<MaterialAsset>(`/material-library/asset/${id}`) as unknown as Promise<MaterialAsset>,

  // 按图片URL反查素材（历史记录回写素材库图片时使用）
  assetByUrl: (url: string) =>
    api.get<MaterialAsset | null>('/material-library/asset-by-url', { params: { url } }) as unknown as Promise<MaterialAsset | null>,

  // 换装风格列表
  styles: () =>
    api.get<MaterialStyle[]>('/material-library/styles') as unknown as Promise<MaterialStyle[]>,

  // 换装地点背景列表
  scenes: () =>
    api.get<MaterialScene[]>('/material-library/scenes') as unknown as Promise<MaterialScene[]>,

  // 提示词预览
  previewPrompt: (data: {
    personAssetId?: number | null;
    costumeAssetId?: number | null;
    poseAssetId?: number | null;
    styleCode?: string;
    sceneCode?: string;
  }) =>
    api.post<{
      prompt: string;
      personImageUrl?: string;
      costumeImageUrl?: string;
      poseImageUrl?: string;
    }>('/material-library/prompt/preview', data) as unknown as Promise<{
      prompt: string;
      personImageUrl?: string;
      costumeImageUrl?: string;
      poseImageUrl?: string;
    }>,
};

// Image Edit API
export const imageEditApi = {
  // 异步局部改图
  editImageAsync: (originalImageUrl: string, maskImageUrl: string, prompt: string, model: string = 'gpt-image-2') => {
    const params = new URLSearchParams();
    params.append('originalImageUrl', originalImageUrl);
    params.append('maskImageUrl', maskImageUrl);
    params.append('prompt', prompt);
    params.append('model', model);
    return api.post<{ taskId: string; model: string }>('/image-edit/edit_async', params, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    }) as unknown as Promise<{ taskId: string; model: string }>;
  },

  // 查询任务结果
  getTaskResult: (taskId: string) =>
    api.get<{
      status: 'pending' | 'done' | 'error' | 'not_found';
      imageUrl?: string;
      originalImageUrl?: string;
      maskImageUrl?: string;
      msg?: string;
    }>('/image-edit/result', { params: { id: taskId } }) as unknown as Promise<{
      status: 'pending' | 'done' | 'error' | 'not_found';
      imageUrl?: string;
      originalImageUrl?: string;
      maskImageUrl?: string;
      msg?: string;
    }>,

  // 获取历史记录
  getHistory: (page = 1, size = 12, status?: string) =>
    api.get<{
      records: ImageTaskRecord[];
      total: number;
      pages: number;
      current: number;
      size: number;
    }>('/image-edit/history', { params: { page, size, status } }) as unknown as Promise<{
      records: ImageTaskRecord[];
      total: number;
      pages: number;
      current: number;
      size: number;
    }>,

  // 获取任务详情
  getTaskDetail: (taskId: string) =>
    api.get<ImageTaskRecord>(`/image-edit/task/${taskId}`) as unknown as Promise<ImageTaskRecord>,
};

// Image Expand API
export const imageExpandApi = {
  // 异步扩展图片
  expandImageAsync: (originalImageUrl: string, maskImageUrl: string, size: string, model: string = 'gpt-image-2') => {
    const params = new URLSearchParams();
    params.append('originalImageUrl', originalImageUrl);
    params.append('maskImageUrl', maskImageUrl);
    params.append('size', size);
    params.append('model', model);
    return api.post<{ taskId: string; model: string }>('/image-expand/expand_async', params, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    }) as unknown as Promise<{ taskId: string; model: string }>;
  },

  // 查询任务结果
  getTaskResult: (taskId: string) =>
    api.get<{
      status: 'pending' | 'done' | 'error' | 'not_found';
      imageUrl?: string;
      originalImageUrl?: string;
      maskImageUrl?: string;
      msg?: string;
    }>('/image-expand/result', { params: { id: taskId } }) as unknown as Promise<{
      status: 'pending' | 'done' | 'error' | 'not_found';
      imageUrl?: string;
      originalImageUrl?: string;
      maskImageUrl?: string;
      msg?: string;
    }>,

  // 获取历史记录
  getHistory: (page = 1, size = 12, status?: string) =>
    api.get<{
      records: ImageTaskRecord[];
      total: number;
      pages: number;
      current: number;
      size: number;
    }>('/image-expand/history', { params: { page, size, status } }) as unknown as Promise<{
      records: ImageTaskRecord[];
      total: number;
      pages: number;
      current: number;
      size: number;
    }>,

  // 获取任务详情
  getTaskDetail: (taskId: string) =>
    api.get<ImageTaskRecord>(`/image-expand/task/${taskId}`) as unknown as Promise<ImageTaskRecord>,
};

// Image Create API
export const imageCreateApi = {
  createImage: (files: File[], prompt: string, size: string) => {
    const formData = new FormData();
    if (files && files.length > 0) {
      files.forEach(file => formData.append('files', file));
    }
    formData.append('prompt', prompt);
    formData.append('size', size);
    return api.post<{
      createdUrl: string;
      prompt: string;
      size: string;
    }>('/image-create/create', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }) as unknown as Promise<{
      createdUrl: string;
      prompt: string;
      size: string;
    }>;
  },

  // 异步创建图片（旧版本，已废弃）
  createImageAsync: (files: File[], prompt: string, size: string) => {
    const formData = new FormData();
    if (files && files.length > 0) {
      files.forEach(file => formData.append('files', file));
    }
    formData.append('prompt', prompt);
    formData.append('size', size);
    return api.post<{ taskId: string }>('/image-create/create_async', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }) as unknown as Promise<{ taskId: string }>;
  },

  // 异步创建图片 - 通过OSS URL（推荐）
  createImageAsyncWithUrls: (referenceUrls: string | undefined, prompt: string, size: string, model?: string, n?: number) => {
    const params = new URLSearchParams();
    if (referenceUrls) {
      params.append('referenceUrls', referenceUrls);
    }
    params.append('prompt', prompt);
    params.append('size', size);
    if (model) {
      params.append('model', model);
    }
    if (n && n > 1) {
      params.append('n', n.toString());
    }
    return api.post<{ taskId: string }>('/image-create/create_async', params, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    }) as unknown as Promise<{ taskId: string }>;
  },

  // 查询任务结果
  getTaskResult: (taskId: string) =>
    api.get<{
      status: 'pending' | 'done' | 'error' | 'not_found';
      imageUrl?: string;
      msg?: string;
    }>('/image-create/result', { params: { id: taskId } }) as unknown as Promise<{
      status: 'pending' | 'done' | 'error' | 'not_found';
      imageUrl?: string;
      msg?: string;
    }>,

  // 获取任务图片
  getTaskImage: (taskId: string) =>
    api.get<{
      taskId: string;
      imageUrl: string;
      prompt: string;
    }>('/image-create/image', { params: { id: taskId } }) as unknown as Promise<{
      taskId: string;
      imageUrl: string;
      prompt: string;
    }>,

  // 获取用户的图像创作历史
  getHistory: (page = 1, size = 10, status?: string) =>
    api.get<{
      records: ImageTaskRecord[];
      total: number;
      pages: number;
      current: number;
      size: number;
    }>('/image-create/history', { params: { page, size, status } }) as unknown as Promise<{
      records: ImageTaskRecord[];
      total: number;
      pages: number;
      current: number;
      size: number;
    }>,

  // 获取任务详情
  getTaskDetail: (taskId: string) =>
    api.get<ImageTaskRecord>(`/image-create/task/${taskId}`) as unknown as Promise<ImageTaskRecord>,

  getTemplates: (category?: string, page = 1, size = 12) =>
    api.get<{
      records: {
        id: number;
        title: string;
        prompt: string;
        category: string;
        imageUrl: string | null;
        sortOrder: number;
      }[];
      total: number;
      pages: number;
      current: number;
      size: number;
    }>('/image-create/templates', { params: { category, page, size } }) as unknown as Promise<{
      records: {
        id: number;
        title: string;
        prompt: string;
        category: string;
        imageUrl: string | null;
        sortOrder: number;
      }[];
      total: number;
      pages: number;
      current: number;
      size: number;
    }>,

  getRandomTemplates: (count = 10) =>
    api.get<{
      id: number;
      title: string;
      prompt: string;
      category: string;
      imageUrl: string | null;
      sortOrder: number;
    }[]>('/image-create/templates/random', { params: { count } }) as unknown as Promise<{
      id: number;
      title: string;
      prompt: string;
      category: string;
      imageUrl: string | null;
      sortOrder: number;
    }[]>,

  getCategories: () =>
    api.get<string[]>('/image-create/categories') as unknown as Promise<string[]>,
};

// OSS API
export const ossApi = {
  getStsToken: () =>
    api.get<{
      accessKeyId: string;
      accessKeySecret: string;
      securityToken: string;
      expiration: string;
      endpoint: string;
      bucketName: string;
      customDomain: string;
      uploadFolder: string;
      region: string;
    }>('/oss/sts-token') as unknown as Promise<{
      accessKeyId: string;
      accessKeySecret: string;
      securityToken: string;
      expiration: string;
      endpoint: string;
      bucketName: string;
      customDomain: string;
      uploadFolder: string;
      region: string;
    }>,
};

// Inspiration Admin API
export const inspirationAdminApi = {
  list: (page = 1, size = 10, title?: string, category?: string) =>
    api.get<{
      records: InspirationTemplate[];
      total: number;
      pages: number;
      current: number;
      size: number;
    }>('/admin/inspiration/list', { params: { page, size, title, category } }) as unknown as Promise<{
      records: InspirationTemplate[];
      total: number;
      pages: number;
      current: number;
      size: number;
    }>,

  get: (id: number) =>
    api.get<InspirationTemplate>(`/admin/inspiration/${id}`) as unknown as Promise<InspirationTemplate>,

  add: (data: Partial<InspirationTemplate>) =>
    api.post<InspirationTemplate>('/admin/inspiration', data) as unknown as Promise<InspirationTemplate>,

  update: (id: number, data: Partial<InspirationTemplate>) =>
    api.put<InspirationTemplate>(`/admin/inspiration/${id}`, data) as unknown as Promise<InspirationTemplate>,

  delete: (id: number) =>
    api.delete<void>(`/admin/inspiration/${id}`) as unknown as Promise<void>,

  deleteBatch: (ids: number[]) =>
    api.delete<void>('/admin/inspiration/batch', { data: ids }) as unknown as Promise<void>,
};

// Material Library Admin API
export const materialAdminApi = {
  // 素材列表
  list: (params: {
    groupType?: string;
    libraryType?: string;
    categoryCode?: string;
    keyword?: string;
    status?: number;
    page?: number;
    size?: number;
  }) =>
    api.get<MaterialPageResponse>('/admin/material-library/assets', { params }) as unknown as Promise<MaterialPageResponse>,

  get: (id: number) =>
    api.get<MaterialAsset>(`/admin/material-library/asset/${id}`) as unknown as Promise<MaterialAsset>,

  create: (data: Partial<MaterialAsset>) =>
    api.post<MaterialAsset>('/admin/material-library/asset', data) as unknown as Promise<MaterialAsset>,

  update: (id: number, data: Partial<MaterialAsset>) =>
    api.put<MaterialAsset>(`/admin/material-library/asset/${id}`, data) as unknown as Promise<MaterialAsset>,

  updateStatus: (id: number, status: number) =>
    api.put<void>(`/admin/material-library/asset/${id}/status`, null, { params: { status } }) as unknown as Promise<void>,

  remove: (id: number) =>
    api.delete<void>(`/admin/material-library/asset/${id}`) as unknown as Promise<void>,

  removeBatch: (ids: number[]) =>
    api.delete<void>('/admin/material-library/asset/batch', { data: ids }) as unknown as Promise<void>,

  // 分类管理
  categories: (params?: { groupType?: string; libraryType?: string }) =>
    api.get<MaterialCategory[]>('/admin/material-library/categories', { params }) as unknown as Promise<MaterialCategory[]>,

  saveCategory: (data: Partial<MaterialCategory>) =>
    api.post<MaterialCategory>('/admin/material-library/category', data) as unknown as Promise<MaterialCategory>,

  removeCategory: (id: number) =>
    api.delete<void>(`/admin/material-library/category/${id}`) as unknown as Promise<void>,

  // AI 生成素材（人物 / 服装 / 姿态）
  aiGenerate: (data: MaterialAiGenerateRequest) =>
    api.post<{ batchId: string }>(
      '/admin/material-library/ai-generate',
      data
    ) as unknown as Promise<{ batchId: string }>,

  aiGenerateStatus: (batchId: string) =>
    api.get<MaterialAiGenerateStatus>(
      `/admin/material-library/ai-generate/${batchId}`
    ) as unknown as Promise<MaterialAiGenerateStatus>,

  /**
   * 确认入库：生成结果默认不落库，用户确认后才写入素材库。
   * 不传 targets 表示确认本批次全部生成成功的素材。
   */
  aiGenerateConfirm: (batchId: string, targets?: string[]) =>
    api.post<MaterialAiConfirmResult>(
      `/admin/material-library/ai-generate/${batchId}/confirm`,
      { targets: targets && targets.length > 0 ? targets : undefined }
    ) as unknown as Promise<MaterialAiConfirmResult>,

  /**
   * 重新生成单个素材类型（复用原批次参考图与模型）。
   */
  aiGenerateRegenerate: (batchId: string, target: string) =>
    api.post<{ batchId: string; target: string }>(
      `/admin/material-library/ai-generate/${batchId}/regenerate`,
      { target }
    ) as unknown as Promise<{ batchId: string; target: string }>,

  /**
   * AI 生成记录分页列表（一次生成 = 一组参考图 = 一条记录）。
   */
  aiRecords: (params?: { page?: number; size?: number }) =>
    api.get<PageResponse<MaterialAiRecord>>(
      '/admin/material-library/ai-records',
      { params }
    ) as unknown as Promise<PageResponse<MaterialAiRecord>>,

  /**
   * AI 生成记录明细（含人物 / 服装 / 姿态各类型的历史生成结果）。
   */
  aiRecordDetail: (id: number) =>
    api.get<MaterialAiRecordDetail>(
      `/admin/material-library/ai-records/${id}`
    ) as unknown as Promise<MaterialAiRecordDetail>,

  /**
   * 删除 AI 生成记录（仅删除记录与明细，已入库素材保留）。
   */
  removeAiRecord: (id: number) =>
    api.delete<void>(`/admin/material-library/ai-records/${id}`) as unknown as Promise<void>,

  /**
   * 批量删除 AI 生成记录（仅删除记录与明细，已入库素材保留）。
   */
  removeAiRecords: (ids: number[]) =>
    api.delete<void>('/admin/material-library/ai-records/batch', { data: ids }) as unknown as Promise<void>,

  // ==========================================================================
  // 组合服装（多图解析 → 自由搭配 → 生成组合服装素材）
  // ==========================================================================

  /**
   * 解析服装单品：上传多张素材图，每张图单独用 DeepSeek 解析出一组服装单品。
   */
  combinationAnalyze: (referenceUrls: string[]) =>
    api.post<MaterialCombinationAnalyze>(
      '/admin/material-library/combinations/analyze',
      { referenceUrls }
    ) as unknown as Promise<MaterialCombinationAnalyze>,

  /**
   * 生成组合服装：提交用户勾选的搭配单品，后端拼装提示词调用 gpt-image 生成
   * 「模特隐身悬浮服装」素材（2:3 · 1024x1536）。返回批次ID供轮询。
   */
  combinationGenerate: (data: MaterialCombinationGenerateRequest) =>
    api.post<{ batchId: string }>(
      '/admin/material-library/combinations/generate',
      data
    ) as unknown as Promise<{ batchId: string }>,

  /**
   * 组合服装批次状态查询。
   */
  combinationStatus: (batchId: string) =>
    api.get<MaterialCombination>(
      `/admin/material-library/combinations/${batchId}`
    ) as unknown as Promise<MaterialCombination>,

  /**
   * 确认入库：生成结果默认不落库，用户点击「确认入库」后写入服装素材库（自定义小类）。
   * 重复确认是幂等的。
   */
  combinationConfirm: (batchId: string) =>
    api.post<MaterialCombination>(
      `/admin/material-library/combinations/${batchId}/confirm`
    ) as unknown as Promise<MaterialCombination>,

  /**
   * 重新生成：复用原记录的参考图与搭配单品，只重跑图像生成。
   */
  combinationRegenerate: (batchId: string) =>
    api.post<{ batchId: string }>(
      `/admin/material-library/combinations/${batchId}/regenerate`
    ) as unknown as Promise<{ batchId: string }>,

  /**
   * 组合服装生成记录分页列表。
   */
  combinationRecords: (params?: { page?: number; size?: number }) =>
    api.get<PageResponse<MaterialCombination>>(
      '/admin/material-library/combinations',
      { params }
    ) as unknown as Promise<PageResponse<MaterialCombination>>,

  /**
   * 删除组合服装生成记录（已入库素材保留）。
   */
  removeCombination: (id: number) =>
    api.delete<void>(`/admin/material-library/combinations/${id}`) as unknown as Promise<void>,
};

/** AI 生成素材请求参数 */
export interface MaterialAiGenerateRequest {
  /** 系列实拍图 URL 列表（1~5 张） */
  referenceUrls: string[];
  /** 生成目标：portrait / costume / pose */
  targets: string[];
  /** 图像模型，默认 gpt-image-2 */
  model?: string;
}

/** AI 生成素材 - 单个目标结果 */
export interface MaterialAiGenerateItem {
  target: string;
  targetLabel: string;
  status: 'pending' | 'running' | 'success' | 'failed';
  groupType?: string;
  libraryType?: string;
  categoryCode?: string;
  categoryName?: string;
  title?: string;
  /** 生成尺寸（按素材类型固定，如 1024x1280） */
  size?: string;
  /** 画面比例（如 4:5） */
  ratio?: string;
  /** 预览图（OSS 压缩样式：xxx?x-oss-process=style/rawimg） */
  imageUrl?: string;
  /** 原图地址（OSS） */
  originUrl?: string;
  /** 确认入库后的素材ID */
  assetId?: number;
  /** 是否已确认入库（生成成功但未确认时为 false） */
  confirmed?: boolean;
  extra?: string;
  error?: string;
}

/** AI 生成素材 - 批次状态 */
export interface MaterialAiGenerateStatus {
  batchId: string;
  status: 'pending' | 'running' | 'done';
  total?: number;
  completed?: number;
  /** 已确认入库的数量 */
  confirmedCount?: number;
  items?: MaterialAiGenerateItem[];
  error?: string;
}

/** AI 生成素材 - 确认入库结果 */
export interface MaterialAiConfirmResult {
  /** 本次确认入库的数量 */
  count: number;
  /** 已确认入库的结果项 */
  items: MaterialAiGenerateItem[];
}

/** AI 生成记录（一次生成 = 一组参考图 = 一条记录） */
export interface MaterialAiRecord {
  id: number;
  batchId: string;
  /** 原始参考图URL列表 */
  referenceUrls: string[];
  referenceCount: number;
  model?: string;
  /** 生成类型: portrait/costume/pose */
  targets: string[];
  status: 'pending' | 'running' | 'done';
  total?: number;
  completed?: number;
  /** 已确认入库的数量 */
  confirmedCount?: number;
  error?: string;
  createTime?: string;
}

/** AI 生成记录明细（某个素材类型的一次生成结果） */
export interface MaterialAiRecordItem {
  id: number;
  target: string;
  targetLabel: string;
  /** 第几次生成: 1=首次, 2=第一次重新生成 */
  genRound: number;
  status: 'pending' | 'running' | 'success' | 'failed';
  title?: string;
  imageUrl?: string;
  originUrl?: string;
  extra?: string;
  error?: string;
  assetId?: number;
  confirmed?: boolean;
  costMs?: number;
  createTime?: string;
}

/** AI 生成记录明细（含各素材类型的历史生成结果） */
export interface MaterialAiRecordDetail extends MaterialAiRecord {
  items: MaterialAiRecordItem[];
}

/** 组合服装 - 单件服装单品 */
export interface MaterialCombinationItem {
  /** 单品名称，如「衬衫」「吊带」「外套」「短裙」「裤子」「袜子」「丝袜」 */
  name: string;
  /** 颜色，如「白底红花」 */
  color?: string;
  /** 图案 / 配色细节，如「红色小碎花」「红白竖条纹」 */
  pattern?: string;
  /** 材质，如「棉」 */
  material?: string;
  /** 款式特征，如「宽松长袖」 */
  style?: string;
  /** 该单品所属的参考图URL */
  sourceUrl?: string;
}

/** 组合服装 - 单张参考图的解析结果（前端渲染成一组多选列表） */
export interface MaterialCombinationImage {
  /** 参考图URL */
  url: string;
  /** 该图解析出的服装单品 */
  items: MaterialCombinationItem[];
  /** 解析失败原因 */
  error?: string;
}

/** 组合服装 - 解析结果 */
export interface MaterialCombinationAnalyze {
  /** 每张参考图的解析结果 */
  images: MaterialCombinationImage[];
}

/** 组合服装 - 生成请求 */
export interface MaterialCombinationGenerateRequest {
  /** 参考图URL列表 */
  referenceUrls: string[];
  /** 每张参考图的解析结果（留档用） */
  images?: MaterialCombinationImage[];
  /** 用户自由搭配后勾选的服装单品 */
  selectedItems: MaterialCombinationItem[];
  /** 图像模型，默认 gpt-image-2 */
  model?: string;
}

/** 组合服装 - 生成记录 / 批次状态 */
export interface MaterialCombination {
  id: number;
  batchId: string;
  /** pending=排队中 running=生成中 success=成功 failed=失败 */
  status: 'pending' | 'running' | 'success' | 'failed';
  /** 原始参考图URL列表 */
  referenceUrls?: string[];
  /** 每张参考图的解析结果 */
  images?: MaterialCombinationImage[];
  /** 用户最终搭配的服装单品 */
  selectedItems?: MaterialCombinationItem[];
  /** 本次使用的生成提示词 */
  prompt?: string;
  model?: string;
  /** 生成尺寸（如 1024x1536） */
  size?: string;
  /** 画面比例（如 2:3） */
  ratio?: string;
  /** 标题（搭配单品拼接） */
  title?: string;
  /** 预览图URL */
  imageUrl?: string;
  /** 原图URL */
  originUrl?: string;
  extra?: string;
  /** 失败原因 */
  error?: string;
  /** 确认入库后的素材ID */
  assetId?: number;
  /** 是否已确认入库 */
  confirmed?: boolean;
  /** 耗时（毫秒） */
  costMs?: number;
  createTime?: string;
}

// Admin Model Price API
export const adminModelPriceApi = {
  list: (page = 1, size = 20) =>
    api.get<{
      records: ModelPrice[];
      total: number;
      pages: number;
      current: number;
      size: number;
    }>('/admin/model-prices', { params: { page, size } }) as unknown as Promise<{
      records: ModelPrice[];
      total: number;
      pages: number;
      current: number;
      size: number;
    }>,

  get: (id: number) =>
    api.get<ModelPrice>(`/admin/model-prices/${id}`) as unknown as Promise<ModelPrice>,

  create: (data: Partial<ModelPrice>) =>
    api.post<ModelPrice>('/admin/model-prices', data) as unknown as Promise<ModelPrice>,

  update: (id: number, data: Partial<ModelPrice>) =>
    api.put<ModelPrice>(`/admin/model-prices/${id}`, data) as unknown as Promise<ModelPrice>,

  delete: (id: number) =>
    api.delete<void>(`/admin/model-prices/${id}`) as unknown as Promise<void>,

  toggle: (id: number) =>
    api.put<ModelPrice>(`/admin/model-prices/${id}/toggle`) as unknown as Promise<ModelPrice>,
};

export interface ModelPrice {
  id: number;
  modelCode: string;
  modelName: string;
  provider: string;
  price: number;
  description: string;
  enabled: boolean;
  sortOrder: number;
  createTime: string;
  updateTime: string;
}

// Admin Image Task API
export const adminImageTaskApi = {
  list: (page = 1, size = 20, userId?: number, taskType?: string, status?: string) =>
    api.get<{
      records: ImageTaskRecord[];
      total: number;
      pages: number;
      current: number;
      size: number;
    }>('/admin/image-tasks/list', { params: { page, size, userId, taskType, status } }) as unknown as Promise<{
      records: ImageTaskRecord[];
      total: number;
      pages: number;
      current: number;
      size: number;
    }>,

  get: (taskId: string) =>
    api.get<ImageTaskRecord>(`/admin/image-tasks/${taskId}`) as unknown as Promise<ImageTaskRecord>,

  delete: (taskId: string) =>
    api.delete<void>(`/admin/image-tasks/${taskId}`) as unknown as Promise<void>,

  deleteBatch: (taskIds: string[]) =>
    api.delete<void>('/admin/image-tasks/batch', { data: taskIds }) as unknown as Promise<void>,

  getStats: () =>
    api.get<{ total: number; pending: number; done: number; error: number }>('/admin/image-tasks/stats') as unknown as Promise<{ total: number; pending: number; done: number; error: number }>,
};

// Balance API
export const balanceApi = {
  // 获取余额统计
  getStats: () =>
    api.get<BalanceStats>('/balance/stats') as unknown as Promise<BalanceStats>,

  // 获取消费日志
  getConsumeLogs: (page = 1, size = 20) =>
    api.get<{ records: ConsumeLog[]; total: number }>('/balance/consume-logs', { params: { page, size } }) as unknown as Promise<{ records: ConsumeLog[]; total: number }>,

  // 获取消费统计图表
  getConsumeChart: (hours = 7, type: 'hour' | 'day' | 'month' = 'hour') =>
    api.get<ConsumeChartResponse>('/balance/consume-chart', { params: { hours, type } }) as unknown as Promise<ConsumeChartResponse>,
};

// Recharge API
export const rechargeApi = {
  // 获取充值套餐列表
  getPackages: () =>
    api.get<RechargePackage[]>('/recharge/packages') as unknown as Promise<RechargePackage[]>,

  // 创建充值订单
  createOrder: (amount: number, paymentMethod: string) =>
    api.post<CreateOrderResponse>('/recharge/create', null, { params: { amount, paymentMethod } }) as unknown as Promise<CreateOrderResponse>,

  // 查询订单状态
  queryOrder: (orderNo: string) =>
    api.get<RechargeOrder>(`/recharge/order/${orderNo}`) as unknown as Promise<RechargeOrder>,

  // 获取用户订单列表
  getOrders: (params: { status?: string; orderNo?: string; page?: number; size?: number }) =>
    api.get<PageResponse<RechargeOrder>>('/recharge/orders', { params }) as unknown as Promise<PageResponse<RechargeOrder>>,
};

// 图像模型档位配置（分辨率 + 价格 + 计费模型 + 上游模型 + 密钥通道）
export interface ImageModelOption {
  modelCode: string;
  modelName: string;
  provider: string;
  family: 'gpt' | 'nano';
  resolution: string;
  price: number;
  priceModelCode: string;
  apiModel: string;
  keyType: string;
  configured: boolean;
}

// 可切换的图像模型目录（数据实时来自后台 model_price 表）
export interface ImageModelCatalogItem {
  modelCode: string;
  modelName: string;
  provider: string;
  family: 'gpt' | 'nano';
  options: ImageModelOption[];
}

// Model Price API (Public)
export const modelPriceApi = {
  // 获取所有启用的模型价格
  getEnabledPrices: () =>
    api.get<{ modelCode: string; modelName: string; provider: string; price: number }[]>('/public/model-prices') as unknown as Promise<{ modelCode: string; modelName: string; provider: string; price: number }[]>,

  // 获取可切换的图像模型目录（前台下拉使用）
  getCatalog: () =>
    api.get<ImageModelCatalogItem[]>('/public/model-prices/catalog') as unknown as Promise<ImageModelCatalogItem[]>,

  // 获取指定模型的价格
  getPrice: (modelCode: string) =>
    api.get<{ modelCode: string; price: number }>('/public/model-prices/price', { params: { modelCode } }) as unknown as Promise<{ modelCode: string; price: number }>,
};

// 余额统计类型
export interface BalanceStats {
  userId: number;
  balance: number;
  totalRecharged: number;
  totalConsumed: number;
  todayConsumed: number;
  todayOperations: number;
}

// 消费日志类型
export interface ConsumeLog {
  id: number;
  userId: number;
  taskId: string;
  operationType: string;
  modelCode: string;
  modelName: string;
  status: string;
  imageSize: string;
  cost: number;  // 本次花费（元）
  durationMs: number;
  errorMsg: string;
  resultUrl: string;
  createTime: string;
}

// 消费图表响应类型
export interface ConsumeChartResponse {
  hourlyStats: HourlyStats[];
  modelStats: ModelStats[];
}

export interface HourlyStats {
  hour: string;
  cost: number;
  count: number;
  modelDistribution: ModelDistribution[];
}

export interface ModelStats {
  modelName: string;
  modelCode: string;
  cost: number;
  count: number;
  percentage: number;
}

export interface ModelDistribution {
  modelName: string;
  cost: number;
  count: number;
}

interface InspirationTemplate {
  id: number;
  title: string;
  prompt: string;
  category: string;
  imageUrl: string | null;
  sortOrder: number;
  createTime?: string;
  updateTime?: string;
}

// ===== 素材库类型 =====

/** 素材分类 */
export interface MaterialCategory {
  id?: number;
  groupType: string;
  libraryType: string;
  categoryCode: string;
  categoryName: string;
  categoryNameOrigin?: string;
  sortOrder?: number;
  status?: number;
  assetCount?: number;
}

/** 素材 */
export interface MaterialAsset {
  id?: number;
  groupType: string;
  libraryType: string;
  categoryCode: string;
  categoryName?: string;
  sourceId: string;
  title: string;
  titleOrigin?: string;
  thumbUrl?: string;
  fullUrl?: string;
  width?: number;
  height?: number;
  extra?: string;
  sortOrder?: number;
  status?: number;
  createTime?: string;
  updateTime?: string;
}

/** 换装风格 */
export interface MaterialStyle {
  code: string;
  name: string;
  stylePrompt: string;
  realistic: boolean;
}

/** 换装地点背景 */
export interface MaterialScene {
  code: string;
  name: string;
  scenePrompt: string;
}

/** 素材分页响应 */
export interface MaterialPageResponse {
  content: MaterialAsset[];
  totalElements: number;
  totalPages: number;
  currentPage: number;
}

// 图像任务记录类型
export interface ImageTaskRecord {
  id: number;
  taskId: string;
  userId: number;
  taskType: string;
  status: string;
  prompt: string;
  size: string;
  referenceImageUrls: string | null;
  originalImageUrl: string | null;
  maskImageUrl: string | null;
  model: string | null;
  resultImageUrl: string | null;
  errorMsg: string | null;
  duration: number | null;
  songId?: string | null;
  songName?: string | null;
  artistName?: string | null;
  createTime: string;
  updateTime: string;
}

// Recharge Types
export interface RechargePackage {
  id: number;
  amount: number;
  creditAmount: number;
  bonusAmount: number;
  recommended: boolean;
  sortOrder: number;
  enabled: boolean;
}

export interface RechargeOrder {
  id: number;
  orderNo: string;
  amount: number;
  creditAmount: number;
  paidAmount: number;
  paymentMethod: string;
  paymentChannel: string;
  status: string;
  payUrl: string;
  expireTime: string;
  createTime: string;
  payTime?: string;
}

export interface CreateOrderResponse {
  orderNo: string;
  qrCodeUrl: string;
  payUrl: string;
  amount: number;
  paidAmount: number;
  creditAmount: number;
  expireTime: string;
}

// Music API
export const musicApi = {
  // 搜索歌曲
  search: (keyword: string, limit?: number, musicU?: string) =>
    api.get<{ list: any[] }>('/music/search', { 
      params: { keyword, limit }, 
      headers: musicU ? { 'X-Music-U': musicU } : {} 
    }) as unknown as Promise<{ list: any[] }>,

  // 获取歌曲详情
  song: (id: string, musicU?: string) =>
    api.get<any>('/music/song/' + id, { 
      headers: musicU ? { 'X-Music-U': musicU } : {} 
    }) as unknown as Promise<any>,

  // 获取歌曲播放链接
  url: (id: string, br?: number, musicU?: string) =>
    api.get<{ url: string }>('/music/url/' + id, { 
      params: { br }, 
      headers: musicU ? { 'X-Music-U': musicU } : {} 
    }) as unknown as Promise<{ url: string }>,

  // 获取歌词
  lyric: (id: string, musicU?: string) =>
    api.get<{ lyric: { lyric: string; tlyric: string } }>('/music/lyric/' + id, { 
      headers: musicU ? { 'X-Music-U': musicU } : {} 
    }) as unknown as Promise<{ lyric: { lyric: string; tlyric: string } }>,

  // 获取歌单
  playlist: (id: string, musicU?: string) =>
    api.get<{ list: any[] }>('/music/playlist/' + id, { 
      headers: musicU ? { 'X-Music-U': musicU } : {} 
    }) as unknown as Promise<{ list: any[] }>,

  // 刷新歌单缓存
  refreshPlaylist: (id: string, musicU?: string) =>
    api.post<{ list: any[] }>('/music/playlist/' + id + '/refresh', {}, { 
      headers: musicU ? { 'X-Music-U': musicU } : {} 
    }) as unknown as Promise<{ list: any[] }>,
};

// Music Cover API
export const musicCoverApi = {
  // 异步创建音乐封面
  createAsync: (songId: string, songName: string, includeLyric: boolean, style?: string, model?: string, n?: number) => {
    const params = new URLSearchParams();
    params.append('songId', songId);
    params.append('songName', songName);
    params.append('includeLyric', includeLyric.toString());
    if (style) params.append('style', style);
    if (model) params.append('model', model);
    if (n) params.append('n', n.toString());
    return api.post<{ taskId: string; cost: number }>('/music-cover/create_async', params, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    }) as unknown as Promise<{ taskId: string; cost: number }>;
  },

  // 查询任务结果
  getResult: (taskId: string) =>
    api.get<{
      status: 'pending' | 'done' | 'error' | 'not_found';
      imageUrl?: string;
      msg?: string;
    }>('/music-cover/result', { params: { id: taskId } }) as unknown as Promise<{
      status: 'pending' | 'done' | 'error' | 'not_found';
      imageUrl?: string;
      msg?: string;
    }>,

  // 获取用户的任务历史
  getHistory: (page = 1, size = 10) =>
    api.get<{
      records: ImageTaskRecord[];
      total: number;
      pages: number;
      current: number;
      size: number;
    }>('/music-cover/history', { params: { page, size } }) as unknown as Promise<{
      records: ImageTaskRecord[];
      total: number;
      pages: number;
      current: number;
      size: number;
    }>,
};

export default api;
