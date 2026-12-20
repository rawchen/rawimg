import { useState, useEffect, useCallback, useMemo, useRef, type DragEvent } from 'react';
import {
  Card,
  Table,
  Button,
  Modal,
  Form,
  Input,
  InputNumber,
  Select,
  message,
  Space,
  Popconfirm,
  Tag,
  Image,
  Spin,
  Switch,
  Tabs,
  Upload,
  Alert,
  Checkbox,
  Drawer,
} from 'antd';
import {
  PlusOutlined,
  EditOutlined,
  DeleteOutlined,
  DatabaseOutlined,
  PictureOutlined,
  AppstoreOutlined,
  ReloadOutlined,
  ThunderboltOutlined,
  CloseOutlined,
  LoadingOutlined,
} from '@ant-design/icons';
import {
  materialAdminApi,
  userApi,
  MaterialAsset,
  MaterialCategory,
  MaterialAiGenerateItem,
  MaterialAiRecord,
  MaterialAiRecordDetail,
} from '@/api';
import { AdminLayout } from '@/components/layout/AdminLayout';
import MaterialCombinationPanel from './MaterialCombinationPanel';
import { addOssThumbnailStyle, removeOssProcessStyle } from '@/lib/utils';
import { Fancybox } from '@fancyapps/ui';
import '@fancyapps/ui/dist/fancybox/fancybox.css';
import type { UploadFile, UploadProps } from 'antd';

interface GroupTab {
  key: string;
  label: string;
  libraryTypes: { value: string; label: string }[];
}

const GROUP_TABS: GroupTab[] = [
  {
    key: 'portrait',
    label: '人物素材库',
    libraryTypes: [
      { value: 'portrait_face', label: '人脸' },
      { value: 'portrait_styling', label: '造型' },
    ],
  },
  {
    key: 'costume',
    label: '服装素材库',
    libraryTypes: [
      { value: 'costume_real', label: '写实' },
      { value: 'costume_anime', label: '动漫' },
    ],
  },
  {
    key: 'pose',
    label: '姿态库',
    libraryTypes: [{ value: 'pose', label: '全部' }],
  },
];

/** 取子库（父分类）的展示名 */
const getLibraryLabel = (libraryType: string) => {
  for (const group of GROUP_TABS) {
    const hit = group.libraryTypes.find((item) => item.value === libraryType);
    if (hit) return hit.label;
  }
  return libraryType;
};

/** 分类选项的唯一值：子库 + 分类编码（不同子库允许同名编码） */
const categoryValue = (libraryType: string, code: string) => `${libraryType}::${code}`;

/** 兼容旧值：没有 :: 时只当作分类编码 */
const parseCategoryValue = (value?: string) => {
  if (!value) return {};
  const index = value.indexOf('::');
  if (index < 0) return { categoryCode: value };
  return {
    libraryType: value.slice(0, index),
    categoryCode: value.slice(index + 2),
  };
};

/** 只保留属于当前大类的分类，避免切换到服装库后残留人物库的分类 */
const categoriesOfGroup = (categories: MaterialCategory[], groupType: string) => {
  const group = GROUP_TABS.find((item) => item.key === groupType);
  const allowed = new Set(group?.libraryTypes.map((item) => item.value) ?? []);
  return categories.filter((c) => c.groupType === groupType && allowed.has(c.libraryType));
};

/** AI 生成目标（与后端 MaterialAiGenerateService 保持一致） */
const AI_TARGET_OPTIONS = [
  { value: 'portrait', label: '人物' },
  { value: 'costume', label: '服装' },
  { value: 'pose', label: '姿态' },
];

/** AI 生成尺寸（按素材类型固定，不可选） */
const AI_FIXED_SIZE: Record<string, string> = {
  portrait: '4:5 · 1024×1280',
  costume: '2:3 · 1024×1536',
  pose: '3:4 · 1152×1536',
};

/** AI 生成状态文案 */
const AI_STATUS_TEXT: Record<string, string> = {
  pending: '排队中',
  running: '生成中',
  success: '成功',
  failed: '失败',
};

/** AI 生成状态颜色 */
const AI_STATUS_COLOR: Record<string, string> = {
  pending: 'default',
  running: 'processing',
  success: 'success',
  failed: 'error',
};

/** 系列实拍图最大上传数量 */
const AI_MAX_REFERENCE = 5;

/** 「AI 生成记录」Tab 的 key */
const AI_RECORD_TAB_KEY = 'ai-records';

/** 「组合服装」Tab 的 key */
const COMBINATION_TAB_KEY = 'combination';

/** 默认每页条数（各 Tab 统一） */
const DEFAULT_PAGE_SIZE = 10;

/** 每页条数可选值 */
const PAGE_SIZE_OPTIONS = ['10', '20', '30', '50'];

/** 素材列表预览图宽高比（按素材分组，保持各类素材的原始观感） */
const PREVIEW_ASPECT_CLASS: Record<string, string> = {
  portrait: 'aspect-[4/5]',
  costume: 'aspect-[2/3]',
  pose: 'aspect-[3/4]',
};

/** 预览图高度与宽度的比值，用于给 antd Image 容器一个确定的像素高度 */
const PREVIEW_ASPECT_RATIO: Record<string, number> = {
  portrait: 5 / 4,
  costume: 3 / 2,
  pose: 4 / 3,
};

/** 预览图宽度（按素材分组，配合各自的宽高比使缩略图高度基本一致） */
const PREVIEW_THUMB_WIDTH: Record<string, number> = {
  portrait: 45,
  costume: 37,
  pose: 42,
};

/** AI 入库的「自定义」分类素材，查看原图时改用 OSS 压缩样式 */
const CUSTOM_CATEGORY_CODE = 'custom';

const isCustomAsset = (record: MaterialAsset) =>
  record.categoryCode === CUSTOM_CATEGORY_CODE || record.categoryName === '自定义';

/**
 * 构造用于「查看原图」的地址。
 * 普通素材去掉 OSS 处理参数；自定义素材按约定追加 `?x-oss-process=style/rawimg`。
 */
const buildAssetViewUrl = (record: MaterialAsset) => {
  const source = record.fullUrl || record.thumbUrl || '';
  const original = removeOssProcessStyle(source);
  if (!original || !isCustomAsset(record)) return original;
  try {
    const parsed = new URL(original);
    if (parsed.hostname !== 'cdn.rawchen.com') return original;
  } catch {
    return original;
  }
  const separator = original.includes('?') ? '&' : '?';
  return `${original}${separator}x-oss-process=style/rawimg`;
};

/** 批次状态文案 */
const AI_BATCH_STATUS_TEXT: Record<string, string> = {
  pending: '排队中',
  running: '生成中',
  done: '已完成',
};

const AI_BATCH_STATUS_COLOR: Record<string, string> = {
  pending: 'default',
  running: 'processing',
  done: 'success',
};

export function MaterialLibraryAdminPage() {
  const [groupType, setGroupType] = useState('portrait');
  const [libraryType, setLibraryType] = useState('portrait_face');
  const [categories, setCategories] = useState<MaterialCategory[]>([]);
  /** 分类请求序号，用于丢弃切换 Tab 后返回的旧请求结果 */
  const categoriesRequestSeqRef = useRef(0);
  const [assets, setAssets] = useState<MaterialAsset[]>([]);
  const [loading, setLoading] = useState(false);
  const [pagination, setPagination] = useState({ current: 1, pageSize: DEFAULT_PAGE_SIZE, total: 0 });
  const [keyword, setKeyword] = useState('');
  /** 分类下拉选中值，格式为 `${libraryType}::${categoryCode}` */
  const [categoryKey, setCategoryKey] = useState<string | undefined>(undefined);
  const [statusFilter, setStatusFilter] = useState<number | undefined>(undefined);

  const [editVisible, setEditVisible] = useState(false);
  const [editing, setEditing] = useState<MaterialAsset | null>(null);
  const [form] = Form.useForm();

  const [categoryVisible, setCategoryVisible] = useState(false);
  const [categoryForm] = Form.useForm();
  const [editingCategory, setEditingCategory] = useState<MaterialCategory | null>(null);

  // ---------- AI 生成素材 ----------
  const [aiTab, setAiTab] = useState<'manual' | 'ai'>('manual');
  const [aiFiles, setAiFiles] = useState<UploadFile[]>([]);
  /** 选中的 AI 生成类型（默认三类全选） */
  const [aiTargets, setAiTargets] = useState<string[]>(['portrait', 'costume', 'pose']);
  const [aiModel, setAiModel] = useState('gpt-image-2');
  const [aiRunning, setAiRunning] = useState(false);
  const [aiItems, setAiItems] = useState<MaterialAiGenerateItem[]>([]);
  /** 当前 AI 生成批次ID（确认入库 / 重新生成时需要） */
  const [aiBatchId, setAiBatchId] = useState<string>('');
  /** 确认入库请求进行中 */
  const [aiConfirming, setAiConfirming] = useState(false);
  /** 正在重新生成的素材类型 */
  const [aiRegeneratingTarget, setAiRegeneratingTarget] = useState<string>('');
  const aiMountedRef = useRef(true);
  /** 已占用的上传名额（含上传中），用于多选时严格限制最多 5 张 */
  const aiSlotRef = useRef(0);
  /** 已被移除、但上传请求仍在进行中的文件 uid */
  const aiCancelledRef = useRef<Set<string>>(new Set());
  /** 参考图拖拽排序：被拖拽项 / 悬停目标项的下标（仅已上传完成的图片参与排序） */
  const [aiDragIndex, setAiDragIndex] = useState<number | null>(null);
  const [aiDragOverIndex, setAiDragOverIndex] = useState<number | null>(null);
  /** 参考图列表容器 ref，用于按鼠标位置计算目标卡片 */
  const aiRefContainerRef = useRef<HTMLDivElement | null>(null);
  /** dragOver 节流，避免高频触发重渲染导致闪烁 */
  const aiDragOverTimeoutRef = useRef<number | null>(null);
  const aiPendingDragOverRef = useRef<number | null>(null);

  // ---------- AI 生成记录 ----------
  const [aiRecordList, setAiRecordList] = useState<MaterialAiRecord[]>([]);
  const [aiRecordLoading, setAiRecordLoading] = useState(false);
  const [aiRecordPagination, setAiRecordPagination] = useState({ current: 1, pageSize: DEFAULT_PAGE_SIZE, total: 0 });
  const [aiRecordDetail, setAiRecordDetail] = useState<MaterialAiRecordDetail | null>(null);
  const [aiRecordDrawerOpen, setAiRecordDrawerOpen] = useState(false);
  /** AI 生成记录表格中勾选的记录ID（用于批量删除） */
  const [aiRecordSelectedKeys, setAiRecordSelectedKeys] = useState<number[]>([]);

  /**
   * 已上传完成的参考图 URL（按用户选择顺序排列）。
   * 由 aiFiles 派生而非单独存 state，保证并发上传完成顺序不同也不会打乱「第一张」的语义。
   */
  const aiUrls = useMemo(
    () => aiFiles.filter((f) => f.status === 'done' && !!f.url).map((f) => f.url as string),
    [aiFiles],
  );

  useEffect(() => {
    aiMountedRef.current = true;
    return () => {
      aiMountedRef.current = false;
    };
  }, []);

  /** 当前素材大类；AI 生成记录 Tab 沿用最后加载的分类所属的库 */
  const currentGroup =
    GROUP_TABS.find((g) => g.key === groupType) ??
    GROUP_TABS.find((g) => g.libraryTypes.some((lt) => lt.value === categories[0]?.libraryType)) ??
    GROUP_TABS[0];
  const categoryGroupType = currentGroup.key;

  const fetchCategories = useCallback(async () => {
    // 「AI 生成记录」「组合服装」Tab 使用独立数据源，沿用上一次加载的分类供分类管理弹窗使用
    if (groupType === AI_RECORD_TAB_KEY || groupType === COMBINATION_TAB_KEY) {
      return;
    }
    const seq = ++categoriesRequestSeqRef.current;
    try {
      const list = await materialAdminApi.categories({ groupType });
      // 切换 Tab 后，旧请求的结果不再覆盖当前分组数据
      if (seq !== categoriesRequestSeqRef.current) {
        return;
      }
      setCategories(list || []);
    } catch (error) {
      console.error('Failed to load categories:', error);
    }
  }, [groupType]);

  const fetchAssets = useCallback(async () => {
    // 「AI 生成记录」「组合服装」Tab 使用独立数据源
    if (groupType === AI_RECORD_TAB_KEY || groupType === COMBINATION_TAB_KEY) {
      return;
    }
    const selectedCategory = parseCategoryValue(categoryKey);
    setLoading(true);
    try {
      const res = await materialAdminApi.list({
        groupType,
        // 未选分类时按大类展示；选中分类后按分类所属子库过滤
        libraryType: selectedCategory.libraryType,
        categoryCode: selectedCategory.categoryCode,
        keyword: keyword.trim() || undefined,
        status: statusFilter,
        page: pagination.current,
        size: pagination.pageSize,
      });
      setAssets(res?.content || []);
      setPagination((prev) => ({ ...prev, total: res?.totalElements || 0 }));
    } catch (error: any) {
      message.error(error?.msg || '获取素材列表失败');
    } finally {
      setLoading(false);
    }
  }, [groupType, categoryKey, keyword, statusFilter, pagination.current, pagination.pageSize]);

  useEffect(() => {
    fetchCategories();
  }, [fetchCategories]);

  useEffect(() => {
    fetchAssets();
  }, [fetchAssets]);

  /**
   * 加载 AI 生成记录列表（一次生成 = 一组参考图 = 一条记录）。
   */
  const fetchAiRecords = useCallback(async (page?: number, size?: number) => {
    const current = page ?? aiRecordPagination.current;
    const pageSize = size ?? aiRecordPagination.pageSize;
    setAiRecordLoading(true);
    try {
      const res = await materialAdminApi.aiRecords({ page: current, size: pageSize });
      setAiRecordList(res?.content || res?.records || []);
      setAiRecordPagination((prev) => ({
        ...prev,
        current,
        pageSize,
        total: res?.totalElements ?? res?.total ?? 0,
      }));
    } catch (error: any) {
      message.error(error?.msg || '获取 AI 生成记录失败');
    } finally {
      setAiRecordLoading(false);
    }
  }, [aiRecordPagination.current, aiRecordPagination.pageSize]);

  /**
   * 打开 AI 生成记录明细。
   */
  const openAiRecordDetail = async (record: MaterialAiRecord) => {
    setAiRecordDrawerOpen(true);
    setAiRecordDetail(null);
    try {
      const detail = await materialAdminApi.aiRecordDetail(record.id);
      setAiRecordDetail(detail);
    } catch (error: any) {
      message.error(error?.msg || '获取生成明细失败');
    }
  };

  /**
   * 删除单条 AI 生成记录（仅删除记录，已入库素材保留）。
   */
  const handleDeleteAiRecord = async (id: number) => {
    try {
      await materialAdminApi.removeAiRecord(id);
      message.success('删除生成记录成功');
      setAiRecordSelectedKeys((prev) => prev.filter((key) => key !== id));
      if (aiRecordDrawerOpen && aiRecordDetail?.id === id) {
        setAiRecordDrawerOpen(false);
        setAiRecordDetail(null);
      }
      // 当前页删空且不是第一页时，自动回到上一页
      const nextPage =
        aiRecordList.length <= 1 && aiRecordPagination.current > 1
          ? aiRecordPagination.current - 1
          : aiRecordPagination.current;
      fetchAiRecords(nextPage, aiRecordPagination.pageSize);
    } catch (error: any) {
      message.error(error?.msg || '删除生成记录失败');
    }
  };

  /**
   * 批量删除 AI 生成记录（仅删除记录，已入库素材保留）。
   */
  const handleBatchDeleteAiRecords = async () => {
    if (aiRecordSelectedKeys.length === 0) {
      message.warning('请先勾选要删除的生成记录');
      return;
    }
    try {
      await materialAdminApi.removeAiRecords(aiRecordSelectedKeys);
      message.success(`已删除 ${aiRecordSelectedKeys.length} 条生成记录`);
      setAiRecordSelectedKeys([]);
      fetchAiRecords(aiRecordPagination.current, aiRecordPagination.pageSize);
    } catch (error: any) {
      message.error(error?.msg || '批量删除生成记录失败');
    }
  };

  /**
   * 灯箱预览图片集合（OSS 私有读 + 防盗链，不能新标签页直连）。
   */
  const handleAiRecordPreview = (urls: (string | undefined)[]) => {
    const items = urls.filter((u): u is string => !!u).map((src) => ({ src, type: 'image' as const }));
    if (items.length === 0) {
      return;
    }
    Fancybox.show(items, {
      Carousel: { Thumbs: { type: 'classic' as const, Carousel: { vertical: true } } },
    });
  };

  /** 预览列点击缩略图：列表继续显示原缩略图，灯箱里查看原图 */
  const handleAssetPreview = (record: MaterialAsset) => {
    handleAiRecordPreview([buildAssetViewUrl(record)]);
  };

  const handleGroupChange = (key: string) => {
    setGroupType(key);
    setAiRecordSelectedKeys([]);
    if (key === AI_RECORD_TAB_KEY) {
      fetchAiRecords(1, aiRecordPagination.pageSize);
      return;
    }
    // 「组合服装」Tab 自带独立的数据源（解析 / 生成 / 记录）
    if (key === COMBINATION_TAB_KEY) {
      return;
    }
    // 立即清空上一个 Tab 的分类，避免新数据返回前下拉框显示错误分组的分类
    categoriesRequestSeqRef.current += 1;
    setCategories([]);
    const group = GROUP_TABS.find((g) => g.key === key) ?? GROUP_TABS[0];
    setLibraryType(group.libraryTypes[0].value);
    setCategoryKey(undefined);
    setKeyword('');
    setStatusFilter(undefined);
    setPagination((prev) => ({ ...prev, current: 1 }));
  };

  const handleSearch = () => {
    setPagination((prev) => ({ ...prev, current: 1 }));
    fetchAssets();
  };

  const handleEdit = (asset: MaterialAsset) => {
    setEditing(asset);
    form.setFieldsValue({
      title: asset.title,
      titleOrigin: asset.titleOrigin,
      categoryKey: categoryValue(asset.libraryType, asset.categoryCode),
      sortOrder: asset.sortOrder,
      status: asset.status === 1,
      thumbUrl: asset.thumbUrl,
      fullUrl: asset.fullUrl,
      extra: asset.extra,
    });
    setEditVisible(true);
  };

  // ---------- AI 生成素材 ----------
  const resetAiPanel = () => {
    setAiFiles([]);
    setAiItems([]);
    setAiRunning(false);
    setAiBatchId('');
    setAiConfirming(false);
    setAiRegeneratingTarget('');
    setAiTargets(['portrait', 'costume', 'pose']);
    setAiModel('gpt-image-2');
    aiSlotRef.current = 0;
    aiCancelledRef.current.clear();
  };

  const handleAdd = () => {
    setEditing(null);
    form.resetFields();
    form.setFieldsValue({ sortOrder: 0, status: true });
    resetAiPanel();
    setAiTab('manual');
    setEditVisible(true);
  };

  const handleAiBeforeUpload = async (file: File) => {
    // 多选时 beforeUpload 会被并发调用，这里用 ref 计数保证最多 5 张
    if (aiSlotRef.current >= AI_MAX_REFERENCE) {
      message.warning(`系列实拍图最多上传 ${AI_MAX_REFERENCE} 张`);
      return Upload.LIST_IGNORE;
    }
    aiSlotRef.current += 1;
    const uid = `${file.name}-${file.size}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setAiFiles((prev) => [...prev, { uid, name: file.name, status: 'uploading', url: '' }]);
    try {
      const url = await userApi.uploadImageToOss(file, 'material-ref/');
      // 上传期间被移除：丢弃结果，不占用名额
      if (aiCancelledRef.current.delete(uid)) {
        return Upload.LIST_IGNORE;
      }
      setAiFiles((prev) =>
        prev.map((f) =>
          f.uid === uid ? { ...f, status: 'done', url, thumbUrl: addOssThumbnailStyle(url) } : f,
        ),
      );
    } catch (error: any) {
      if (aiCancelledRef.current.delete(uid)) {
        return Upload.LIST_IGNORE;
      }
      aiSlotRef.current = Math.max(0, aiSlotRef.current - 1);
      setAiFiles((prev) => prev.filter((f) => f.uid !== uid));
      message.error(error?.msg || '参考图上传失败');
    }
    return Upload.LIST_IGNORE;
  };

  const handleAiRemove = (file: UploadFile) => {
    aiCancelledRef.current.add(file.uid);
    aiSlotRef.current = Math.max(0, aiSlotRef.current - 1);
    setAiFiles((prev) => prev.filter((f) => f.uid !== file.uid));
    return true;
  };

  /**
   * 用 Fancybox 灯箱预览参考图（多图可轮播）。
   * antd 默认预览是 new tab 直接打开 OSS 直链，会触发 bucket 防盗链 403，
   * 这里接管 onPreview（antd 内部会先 preventDefault），改为页面内灯箱查看原图。
   */
  const handleAiPreview = (file: UploadFile) => {
    const doneFiles = aiFiles.filter((f) => f.status === 'done' && !!f.url);
    if (doneFiles.length === 0) {
      return;
    }
    const startIndex = Math.max(
      doneFiles.findIndex((f) => f.uid === file.uid),
      0,
    );
    Fancybox.show(
      doneFiles.map((f) => ({
        src: removeOssProcessStyle(f.url),
        type: 'image' as const,
      })),
      {
        startIndex,
        Carousel: {
          Thumbs: {
            type: 'classic' as const,
            Carousel: { vertical: true },
          },
        },
      },
    );
  };

  const aiUploadProps: UploadProps = {
    accept: 'image/*',
    fileList: aiFiles,
    beforeUpload: handleAiBeforeUpload,
    onRemove: handleAiRemove,
    onPreview: handleAiPreview,
    multiple: true,
    maxCount: AI_MAX_REFERENCE,
  };

  /**
   * 调整已上传完成的参考图顺序（上传中的文件保持在前面，不参与排序）。
   * @param from 拖拽起始下标（已完成图片列表内的下标）
   * @param to 拖拽目标下标（已完成图片列表内的下标）
   */
  const reorderAiFiles = (from: number, to: number) => {
    setAiFiles((prev) => {
      const done = prev.filter((f) => f.status === 'done');
      const pending = prev.filter((f) => f.status !== 'done');
      if (from < 0 || from >= done.length || to < 0 || to >= done.length || from === to) {
        return prev;
      }
      const nextDone = [...done];
      const [moved] = nextDone.splice(from, 1);
      nextDone.splice(to, 0, moved);
      return [...pending, ...nextDone];
    });
  };

  const handleAiDragStart = (index: number) => (e: DragEvent<HTMLDivElement>) => {
    setAiDragIndex(index);
    e.dataTransfer.effectAllowed = 'move';
    // Firefox 必须设置数据才会触发拖拽
    e.dataTransfer.setData('text/plain', String(index));
  };

  /**
   * 找出鼠标 X 坐标最近的卡片所对应的「视觉位置」。
   * 关键：拖拽中被拖元素已通过 order 移到了目标格，此时鼠标下方的 DOM 元素就是它自己，
   * 若用真实 data-index 计算目标，会得到 fromIndex === 目标，导致松手后"弹回原位"。
   * 因此统一使用视觉位置（visualOrder）作为目标下标。
   */
  const findAiNearestVisualOrder = (clientX: number): number => {
    const container = aiRefContainerRef.current;
    if (!container) {
      return -1;
    }
    const cards = Array.from(
      container.querySelectorAll<HTMLElement>('[data-ai-ref-card="true"]'),
    );
    if (cards.length === 0) {
      return -1;
    }
    let nearest = -1;
    let nearestDist = Infinity;
    cards.forEach((card) => {
      const rect = card.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const dist = Math.abs(clientX - centerX);
      if (dist < nearestDist) {
        nearestDist = dist;
        nearest = Number(card.dataset.visualOrder ?? -1);
      }
    });
    return nearest;
  };

  // 容器层 drag over（只在容器监听，避免子元素边界抖动；按鼠标位置找最近卡片）
  const handleAiContainerDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (aiDragIndex === null) {
      return;
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const nearest = findAiNearestVisualOrder(e.clientX);
    if (nearest < 0 || nearest === aiDragIndex) {
      return;
    }
    aiPendingDragOverRef.current = nearest;
    if (aiDragOverTimeoutRef.current !== null) {
      return;
    }
    aiDragOverTimeoutRef.current = window.setTimeout(() => {
      if (aiPendingDragOverRef.current !== null) {
        setAiDragOverIndex(aiPendingDragOverRef.current);
      }
      aiDragOverTimeoutRef.current = null;
    }, 80);
  };

  // 容器层 drop：按视觉位置重排
  const handleAiContainerDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const from = aiDragIndex;
    if (aiDragOverTimeoutRef.current !== null) {
      window.clearTimeout(aiDragOverTimeoutRef.current);
      aiDragOverTimeoutRef.current = null;
    }
    aiPendingDragOverRef.current = null;
    setAiDragIndex(null);
    setAiDragOverIndex(null);
    if (from === null) {
      return;
    }
    const nearest = findAiNearestVisualOrder(e.clientX);
    // 拖回自身视觉位置 = 无变化
    if (nearest < 0 || nearest === from) {
      return;
    }
    reorderAiFiles(from, nearest);
  };

  const handleAiDragEnd = () => {
    if (aiDragOverTimeoutRef.current !== null) {
      window.clearTimeout(aiDragOverTimeoutRef.current);
      aiDragOverTimeoutRef.current = null;
    }
    aiPendingDragOverRef.current = null;
    setAiDragIndex(null);
    setAiDragOverIndex(null);
  };

  /**
   * 轮询批次状态。
   * @param silent 重新生成时静默处理（不重复弹出「生成完成」提示）
   */
  const pollAiBatch = async (batchId: string, silent = false) => {
    for (let i = 0; i < 200; i++) {
      if (!aiMountedRef.current) {
        return;
      }
      const status = await materialAdminApi.aiGenerateStatus(batchId);
      if (!aiMountedRef.current) {
        return;
      }
      setAiItems(status.items || []);
      if (status.status === 'done') {
        const successCount = (status.items || []).filter((it) => it.status === 'success').length;
        if (!silent) {
          if (successCount > 0) {
            message.success(`生成完成，成功 ${successCount} 条，请确认后入库`);
          } else {
            message.warning('生成失败，请查看下方错误信息');
          }
        }
        setAiRunning(false);
        // 只有已确认入库的素材才会出现在列表中，未确认的不刷新列表
        if ((status.confirmedCount || 0) > 0) {
          fetchAssets();
          fetchCategories();
        }
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
    setAiRunning(false);
    message.warning('生成任务等待超时，可稍后在素材列表查看结果');
  };

  const handleAiGenerate = async () => {
    if (aiUrls.length === 0) {
      message.warning('请先上传系列实拍图（1~5 张）');
      return;
    }
    const targets = aiTargets;
    if (targets.length === 0) {
      message.warning('请至少选择一种要生成的素材类型');
      return;
    }
    setAiRunning(true);
    setAiItems([]);
    setAiBatchId('');
    try {
      const { batchId } = await materialAdminApi.aiGenerate({
        referenceUrls: aiUrls,
        targets,
        model: aiModel,
      });
      setAiBatchId(batchId);
      await pollAiBatch(batchId);
    } catch (error: any) {
      message.error(error?.msg || '提交生成任务失败');
      setAiRunning(false);
    }
  };

  /**
   * 确认入库：把生成成功的素材写入素材库。
   * 不传 targets 表示确认本批次全部生成成功的素材。
   */
  const handleAiConfirm = async (targets?: string[]) => {
    if (!aiBatchId) {
      message.warning('请先生成素材');
      return;
    }
    setAiConfirming(true);
    try {
      const res = await materialAdminApi.aiGenerateConfirm(aiBatchId, targets);
      message.success(`已确认入库 ${res?.count || 0} 条素材`);
      // 同步最新的确认状态
      const status = await materialAdminApi.aiGenerateStatus(aiBatchId);
      setAiItems(status.items || []);
      fetchAssets();
      fetchCategories();
    } catch (error: any) {
      message.error(error?.msg || '确认入库失败');
    } finally {
      setAiConfirming(false);
    }
  };

  /**
   * 重新生成单个素材类型（复用原批次参考图与模型）。
   */
  const handleAiRegenerate = async (target: string) => {
    if (!aiBatchId) {
      message.warning('请先生成素材');
      return;
    }
    const item = aiItems.find((it) => it.target === target);
    Modal.confirm({
      title: `重新生成「${item?.targetLabel || target}」？`,
      content: item?.confirmed
        ? '该素材已入库，重新生成会产出新的待确认结果；原素材仍保留在素材库中，需要时请手动删除。'
        : '重新生成会清空当前结果并重新调用图像与标签解析服务，可能需要数分钟。',
      okText: '重新生成',
      cancelText: '取消',
      onOk: async () => {
        setAiRunning(true);
        setAiRegeneratingTarget(target);
        try {
          await materialAdminApi.aiGenerateRegenerate(aiBatchId, target);
          await pollAiBatch(aiBatchId, true);
        } catch (error: any) {
          message.error(error?.msg || '重新生成失败');
          setAiRunning(false);
        } finally {
          setAiRegeneratingTarget('');
        }
      },
    });
  };

  /**
   * 用 Fancybox 灯箱预览生成结果原图。
   * OSS 私有读 + 防盗链，antd 默认新 tab 直接打开直链会 403，只能在页面内灯箱查看。
   */
  const handleAiItemPreview = (item: MaterialAiGenerateItem) => {
    const src = removeOssProcessStyle(item.originUrl || item.imageUrl || '');
    if (!src) {
      return;
    }
    Fancybox.show([{ src, type: 'image' as const }], {
      Carousel: { Thumbs: { type: 'classic' as const, Carousel: { vertical: true } } },
    });
  };

  const handleSubmit = async () => {
    try {
      const values = await form.validateFields();
      const selectedCategory = parseCategoryValue(values.categoryKey);
      const payload: Partial<MaterialAsset> = {
        groupType,
        libraryType: selectedCategory.libraryType || libraryType,
        categoryCode: selectedCategory.categoryCode,
        title: values.title,
        titleOrigin: values.titleOrigin,
        thumbUrl: values.thumbUrl,
        fullUrl: values.fullUrl,
        extra: values.extra,
        sortOrder: values.sortOrder ?? 0,
        status: values.status ? 1 : 0,
      };

      if (editing) {
        await materialAdminApi.update(editing.id!, payload);
        message.success('更新素材成功');
      } else {
        await materialAdminApi.create(payload);
        message.success('创建素材成功');
      }
      setEditVisible(false);
      fetchAssets();
      fetchCategories();
    } catch (error: any) {
      if (error?.errorFields) return;
      message.error(error?.msg || '保存素材失败');
    }
  };

  const handleToggleStatus = async (asset: MaterialAsset, checked: boolean) => {
    try {
      await materialAdminApi.updateStatus(asset.id!, checked ? 1 : 0);
      message.success(checked ? '已启用' : '已停用');
      fetchAssets();
      fetchCategories();
    } catch (error: any) {
      message.error(error?.msg || '操作失败');
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await materialAdminApi.remove(id);
      message.success('删除素材成功');
      fetchAssets();
      fetchCategories();
    } catch (error: any) {
      message.error(error?.msg || '删除素材失败');
    }
  };

  // ---------- 分类管理 ----------
  const handleEditCategory = (category: MaterialCategory) => {
    setEditingCategory(category);
    categoryForm.setFieldsValue({
      categoryCode: category.categoryCode,
      categoryName: category.categoryName,
      categoryNameOrigin: category.categoryNameOrigin,
      sortOrder: category.sortOrder,
      status: category.status === 1,
    });
  };

  const handleAddCategory = () => {
    setEditingCategory(null);
    categoryForm.resetFields();
    categoryForm.setFieldsValue({ sortOrder: 0, status: true });
  };

  const handleSubmitCategory = async () => {
    try {
      const values = await categoryForm.validateFields();
      await materialAdminApi.saveCategory({
        id: editingCategory?.id,
        groupType: categoryGroupType,
        libraryType,
        categoryCode: values.categoryCode,
        categoryName: values.categoryName,
        categoryNameOrigin: values.categoryNameOrigin,
        sortOrder: values.sortOrder ?? 0,
        status: values.status ? 1 : 0,
      });
      message.success(editingCategory ? '更新分类成功' : '创建分类成功');
      setEditingCategory(null);
      fetchCategories();
      fetchAssets();
    } catch (error: any) {
      if (error?.errorFields) return;
      message.error(error?.msg || '保存分类失败');
    }
  };

  const handleDeleteCategory = async (id: number) => {
    try {
      await materialAdminApi.removeCategory(id);
      message.success('删除分类成功');
      setEditingCategory(null);
      fetchCategories();
      fetchAssets();
    } catch (error: any) {
      message.error(error?.msg || '删除分类失败');
    }
  };

  const columns = [
    {
      title: 'ID',
      dataIndex: 'id',
      key: 'id',
      width: 70,
    },
    {
      title: '预览',
      dataIndex: 'thumbUrl',
      key: 'thumbUrl',
      width: 72,
      render: (_: any, record: MaterialAsset) => {
        const aspectClass = PREVIEW_ASPECT_CLASS[groupType] ?? 'aspect-[4/5]';
        const thumbWidth = PREVIEW_THUMB_WIDTH[groupType] ?? 45;
        const thumbHeight = Math.round(
          thumbWidth * (PREVIEW_ASPECT_RATIO[groupType] ?? 5 / 4),
        );
        return record.thumbUrl ? (
          <div
            className="cursor-pointer"
            title="点击查看原图"
            onClick={() => handleAssetPreview(record)}
          >
            <Image
              src={record.thumbUrl}
              alt={record.title}
              preview={false}
              classNames={{
                root: `!block ${aspectClass} overflow-hidden rounded`,
              }}
              styles={{
                root: { width: thumbWidth, height: thumbHeight },
                image: { objectFit: 'cover', width: '100%', height: '100%' },
              }}
            />
          </div>
        ) : (
          <div
            className={`${aspectClass} bg-gray-100 rounded flex items-center justify-center`}
            style={{ width: thumbWidth, height: thumbHeight }}
          >
            <PictureOutlined className="text-gray-400" />
          </div>
        );
      },
    },
    {
      title: '中文标题',
      dataIndex: 'title',
      key: 'title',
      width: 220,
      ellipsis: true,
      render: (title: string) => (
        <span title={title} className="text-gray-800">
          {title}
        </span>
      ),
    },
    {
      title: '原始标题',
      dataIndex: 'titleOrigin',
      key: 'titleOrigin',
      width: 220,
      ellipsis: true,
      render: (title: string) => (
        <span title={title} className="text-gray-500 text-xs">
          {title || '-'}
        </span>
      ),
    },
    {
      title: '分类',
      dataIndex: 'categoryCode',
      key: 'categoryCode',
      width: 140,
      render: (code: string, record: MaterialAsset) => (
        <Tag color="blue">{record.categoryName || code}</Tag>
      ),
    },
    {
      title: '来源ID',
      dataIndex: 'sourceId',
      key: 'sourceId',
      width: 150,
      ellipsis: true,
    },
    {
      title: '正式图',
      dataIndex: 'fullUrl',
      key: 'fullUrl',
      width: 240,
      render: (_: string, record: MaterialAsset) => {
        const url = buildAssetViewUrl(record);
        return url ? (
          <span title={url} className="block text-[10px] leading-4 text-gray-500 break-all select-all">
            {url}
          </span>
        ) : (
          '-'
        );
      },
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 80,
      render: (status: number, record: MaterialAsset) => (
        <Switch
          size="small"
          checked={status === 1}
          onChange={(checked) => handleToggleStatus(record, checked)}
        />
      ),
    },
    {
      title: '操作',
      key: 'action',
      width: 150,
      fixed: 'right' as const,
      render: (_: any, record: MaterialAsset) => (
        <Space>
          <Button type="link" size="small" icon={<EditOutlined />} onClick={() => handleEdit(record)}>
            编辑
          </Button>
          <Popconfirm
            title="确定要删除该素材吗？"
            onConfirm={() => handleDelete(record.id!)}
            okText="确定"
            cancelText="取消"
          >
            <Button type="link" danger size="small" icon={<DeleteOutlined />}>
              删除
            </Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  const assetForm = (
    <Form form={form} layout="vertical">
      <div className="flex gap-4">
        <Form.Item label="中文标题" name="title" className="flex-1" rules={[{ required: true, message: '请输入中文标题' }]}>
          <Input placeholder="如：米色 · 迷你 · 连衣裙 · 外套" />
        </Form.Item>
        <Form.Item label="排序" name="sortOrder" className="w-32">
          <InputNumber min={0} className="w-full" />
        </Form.Item>
      </div>

      <Form.Item label="原始标题（日文/英文）" name="titleOrigin">
        <Input placeholder="如：S字立ち・腰を横に突き出す" />
      </Form.Item>

      <div className="flex gap-4">
        <Form.Item label="分类" name="categoryKey" className="flex-1" rules={[{ required: true, message: '请选择分类' }]}>
          <Select
            placeholder="请选择分类"
            options={categoriesOfGroup(categories, categoryGroupType).map((c) => ({
              label: `${getLibraryLabel(c.libraryType)} / ${c.categoryName} (${c.categoryCode})`,
              value: categoryValue(c.libraryType, c.categoryCode),
            }))}
          />
        </Form.Item>
        <Form.Item label="启用" name="status" valuePropName="checked" className="w-20">
          <Switch />
        </Form.Item>
      </div>

      <Form.Item label="预览图URL（webp/jpg）" name="thumbUrl">
        <Input placeholder="https://cdn.rawchen.com/rawimg/material/..." />
      </Form.Item>
      <Form.Item label="正式图URL（png）" name="fullUrl">
        <Input placeholder="https://cdn.rawchen.com/rawimg/material/..." />
      </Form.Item>
      <Form.Item label="扩展信息JSON" name="extra">
        <Input.TextArea rows={3} placeholder='{"hair":"中长发","angle":"正面","poseType":"站立"}' />
      </Form.Item>
    </Form>
  );

  /** 待确认入库的素材类型（生成成功且尚未入库） */
  const aiConfirmableTargets = aiItems
    .filter((it) => it.status === 'success' && !it.confirmed)
    .map((it) => it.target);

  /** AI 生成记录表格列（一次生成 = 一组参考图 = 一条记录） */
  const aiRecordColumns = [
    {
      title: '生成时间',
      dataIndex: 'createTime',
      key: 'createTime',
      width: 170,
      render: (value?: string) =>
        value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '-',
    },
    {
      title: '原始参考图',
      dataIndex: 'referenceUrls',
      key: 'referenceUrls',
      width: 230,
      render: (urls?: string[]) =>
        urls && urls.length > 0 ? (
          <div className="flex items-center gap-1">
            {urls.slice(0, 5).map((url, index) => (
              <div
                key={`${url}-${index}`}
                className="w-9 h-12 rounded border border-gray-100 overflow-hidden cursor-pointer shrink-0"
                title="点击查看原图"
                onClick={() => handleAiRecordPreview(urls)}
              >
                <img src={url} alt={`参考图${index + 1}`} className="w-full h-full object-cover" />
              </div>
            ))}
            {urls.length > 5 && <span className="text-xs text-gray-400">+{urls.length - 5}</span>}
          </div>
        ) : (
          '-'
        ),
    },
    {
      title: '模型',
      dataIndex: 'model',
      key: 'model',
      width: 120,
      render: (value?: string) => value || '-',
    },
    {
      title: '生成类型',
      dataIndex: 'targets',
      key: 'targets',
      width: 230,
      render: (targets?: string[]) => (
        <Space size={4} wrap>
          {(targets || []).map((target) => (
            <Tag key={target}>
              {AI_TARGET_OPTIONS.find((option) => option.value === target)?.label || target}
            </Tag>
          ))}
        </Space>
      ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 100,
      render: (value?: string) => (
        <Tag color={AI_BATCH_STATUS_COLOR[value || ''] || 'default'}>
          {AI_BATCH_STATUS_TEXT[value || ''] || value}
        </Tag>
      ),
    },
    {
      title: '生成进度',
      dataIndex: 'completed',
      key: 'completed',
      width: 100,
      render: (value: number | undefined, record: MaterialAiRecord) => `${value || 0}/${record.total || 0}`,
    },
    {
      title: '已入库',
      dataIndex: 'confirmedCount',
      key: 'confirmedCount',
      width: 90,
      render: (value?: number) => <Tag color={value ? 'cyan' : 'default'}>{value || 0}</Tag>,
    },
    {
      title: '操作',
      key: 'action',
      width: 150,
      render: (_: any, record: MaterialAiRecord) => (
        <Space>
          <Button type="link" size="small" onClick={() => openAiRecordDetail(record)}>
            明细
          </Button>
          <Popconfirm
            title="确定要删除该生成记录吗？"
            description="仅删除生成记录，已入库的素材会保留。"
            onConfirm={() => handleDeleteAiRecord(record.id)}
            okText="确定"
            cancelText="取消"
          >
            <Button type="link" danger size="small" icon={<DeleteOutlined />}>
              删除
            </Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  /** 明细按素材类型分组（人物 / 服装 / 姿态），组内按生成轮次倒序 */
  const aiRecordItemGroups = useMemo(() => {
    const items = aiRecordDetail?.items || [];
    return AI_TARGET_OPTIONS.map((option) => ({
      target: option.value,
      label: option.label,
      items: items
        .filter((item) => item.target === option.value)
        .sort((a, b) => (b.genRound || 0) - (a.genRound || 0) || (b.id || 0) - (a.id || 0)),
    })).filter((group) => group.items.length > 0);
  }, [aiRecordDetail]);

  const aiPanel = (
    <div className="space-y-3 pt-1">
      <Alert
        type="info"
        showIcon
        banner
        message="上传实拍图后可生成人物 / 服装 / 姿态素材（自动解析标签），确认后入库「自定义」分类"
      />

      <div>
        {/*<div className="mb-1 text-sm font-medium text-gray-700">系列实拍图</div>*/}
        <div
          ref={aiRefContainerRef}
          className="flex flex-wrap gap-3"
          onDragOver={handleAiContainerDragOver}
          onDrop={handleAiContainerDrop}
        >
          {aiFiles
            .filter((f) => f.status === 'done' && !!f.url)
            .map((file, index) => {
              const isDragging = aiDragIndex === index;
              // 视觉位置：拖拽时目标位置立即变成即将换位的图
              let visualOrder = index;
              if (
                aiDragIndex !== null &&
                aiDragOverIndex !== null &&
                aiDragIndex !== aiDragOverIndex
              ) {
                if (index === aiDragIndex) {
                  visualOrder = aiDragOverIndex;
                } else if (
                  aiDragIndex < aiDragOverIndex &&
                  index > aiDragIndex &&
                  index <= aiDragOverIndex
                ) {
                  visualOrder = index - 1;
                } else if (
                  aiDragIndex > aiDragOverIndex &&
                  index >= aiDragOverIndex &&
                  index < aiDragIndex
                ) {
                  visualOrder = index + 1;
                }
              }
              return (
                <div
                  key={file.uid}
                  data-ai-ref-card="true"
                  data-visual-order={visualOrder}
                  draggable
                  onDragStart={handleAiDragStart(index)}
                  onDragEnd={handleAiDragEnd}
                  onClick={() => handleAiPreview(file)}
                  style={{ order: visualOrder }}
                  title="拖拽可调整顺序（第一张作为姿态库参考图），点击查看大图"
                  className={`relative w-20 h-20 rounded-lg overflow-hidden border-2 select-none cursor-pointer hover:border-orange-300 ${
                    isDragging ? 'opacity-40 border-orange-400' : 'border-gray-200'
                  }`}
                >
                  <img
                    src={file.thumbUrl || file.url}
                    alt={`参考图 ${index + 1}`}
                    draggable={false}
                    className="w-full h-full object-cover pointer-events-none"
                  />
                  {/* 删除按钮（右上角叉） */}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleAiRemove(file);
                    }}
                    onMouseDown={(e) => e.stopPropagation()}
                    className="absolute top-1 right-1 w-5 h-5 bg-black/50 rounded-full flex items-center justify-center text-white hover:bg-black/70 z-10"
                    title="删除"
                  >
                    <CloseOutlined className="text-xs" />
                  </button>
                </div>
              );
            })}

          {/* 上传中的占位 */}
          {aiFiles
            .filter((f) => f.status !== 'done')
            .map((file) => (
              <div
                key={file.uid}
                style={{ order: 998 }}
                className="relative w-20 h-20 rounded-lg overflow-hidden border-2 border-gray-200 bg-gray-50 flex items-center justify-center"
              >
                <LoadingOutlined className="text-gray-400 text-lg" />
              </div>
            ))}

          {/* antd Upload 的 style 会作用在内部 trigger 上而非根元素，这里外包一层控制 flex 顺序 */}
          <div style={{ order: 999 }}>
            <Upload {...aiUploadProps} showUploadList={false}>
              <div className="w-20 h-20 rounded-lg border-2 border-dashed border-gray-300 flex items-center justify-center cursor-pointer hover:border-orange-400 transition-colors">
                <PlusOutlined className="text-2xl text-gray-400" />
              </div>
            </Upload>
          </div>
        </div>
        <p className="mt-1 text-xs text-gray-400">
          最多 {AI_MAX_REFERENCE} 张，拖拽可排序，姿态库取第 1 张作参考。
        </p>
      </div>

      <div>
        {/*<div className="mb-1 text-sm font-medium text-gray-700">生成类型</div>*/}
        <Checkbox.Group
          value={aiTargets}
          onChange={(values) => setAiTargets(values as string[])}
          className="flex flex-wrap gap-x-4 gap-y-1"
        >
          {AI_TARGET_OPTIONS.map((opt) => (
            <Checkbox key={opt.value} value={opt.value}>
              {opt.label.replace(/（.*?）/g, '')}（{AI_FIXED_SIZE[opt.value]}）
            </Checkbox>
          ))}
        </Checkbox.Group>
      </div>

      <Button
        type="primary"
        icon={<ThunderboltOutlined />}
        loading={aiRunning}
        disabled={aiUrls.length === 0 || aiRunning}
        onClick={handleAiGenerate}
      >
        {aiRunning ? '生成中，请稍候…' : '开始生成'}
      </Button>

      {aiItems.length > 0 && (
        <div className="border-t border-gray-100 pt-3 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-gray-700">生成结果</span>
            <Button
              type="primary"
              size="small"
              loading={aiConfirming}
              disabled={aiRunning || aiConfirming || aiConfirmableTargets.length === 0}
              onClick={() => handleAiConfirm()}
            >
              一键确认新增（{aiConfirmableTargets.length}）
            </Button>
          </div>
          <div className="grid grid-cols-3 gap-3">
            {aiItems.map((item) => {
              const canConfirm = item.status === 'success' && !item.confirmed;
              const isRegenerating = aiRegeneratingTarget === item.target;
              const isBusy = item.status === 'pending' || item.status === 'running';
              return (
                <div key={item.target} className="border border-gray-100 rounded-lg p-2 flex flex-col">
                  <div
                    className="w-full aspect-[3/4] bg-gray-50 rounded overflow-hidden flex items-center justify-center border border-gray-100 cursor-pointer"
                    onClick={() => handleAiItemPreview(item)}
                    title="点击查看原图"
                  >
                    {item.imageUrl ? (
                      <Image
                        src={item.imageUrl}
                        alt={item.targetLabel}
                        width="100%"
                        height="100%"
                        style={{ objectFit: 'contain' }}
                        preview={false}
                      />
                    ) : item.status === 'failed' ? (
                      <PictureOutlined className="text-gray-300" />
                    ) : (
                      <Spin size="small" />
                    )}
                  </div>
                  <div className="mt-1 min-w-0 flex-1">
                    <div className="flex items-center gap-1 flex-wrap">
                      <span className="text-xs font-medium text-gray-800">{item.targetLabel}</span>
                      {item.confirmed ? (
                        <Tag color="cyan">已入库</Tag>
                      ) : (
                        <Tag color={AI_STATUS_COLOR[item.status] || 'default'}>
                          {AI_STATUS_TEXT[item.status] || item.status}
                        </Tag>
                      )}
                      {item.size && (
                        <Tag>
                          {item.ratio ? `${item.ratio} ` : ''}
                          {item.size.replace('x', '×')}
                        </Tag>
                      )}
                    </div>
                    {item.title && (
                      <div className="mt-1 text-xs text-gray-700 truncate" title={item.title}>
                        {item.title}
                      </div>
                    )}
                    {item.error && (
                      <div className="mt-1 text-xs text-red-500 truncate" title={item.error}>
                        {item.error}
                      </div>
                    )}
                    {item.assetId && (
                      <div className="mt-0.5 text-xs text-gray-400 truncate">
                        ID {item.assetId} · {item.categoryName || '自定义'}
                      </div>
                    )}
                    <div className="mt-1.5 flex items-center gap-1 flex-wrap">
                      <Button
                        size="small"
                        type="primary"
                        disabled={!canConfirm || aiRunning || aiConfirming}
                        loading={aiConfirming && aiConfirmableTargets.length === 1}
                        onClick={() => handleAiConfirm([item.target])}
                      >
                        确认新增
                      </Button>
                      <Button
                        size="small"
                        icon={<ReloadOutlined />}
                        disabled={aiRunning || isBusy}
                        loading={isRegenerating}
                        onClick={() => handleAiRegenerate(item.target)}
                      >
                        重新生成
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <AdminLayout>
      <div className="space-y-6">
        <Card
          title={
            <span className="flex items-center gap-2">
              <DatabaseOutlined className="text-violet-500" />
              素材管理
            </span>
          }
          extra={
            <div className="flex flex-wrap items-center justify-end gap-2">
              {groupType !== AI_RECORD_TAB_KEY && groupType !== COMBINATION_TAB_KEY && (
                <>
                  <Input
                    placeholder="搜索标题 / 原标题 / 来源ID"
                    value={keyword}
                    onChange={(e) => setKeyword(e.target.value)}
                    style={{ width: 200 }}
                    onPressEnter={handleSearch}
                    allowClear
                  />
                  <Select
                    placeholder="选择分类"
                    value={categoryKey}
                    onChange={(v) => {
                      setCategoryKey(v);
                      setPagination((prev) => ({ ...prev, current: 1 }));
                    }}
                    allowClear
                    style={{ width: 190 }}
                    options={categoriesOfGroup(categories, categoryGroupType).map((c) => ({
                      label: `${getLibraryLabel(c.libraryType)} / ${c.categoryName}`,
                      value: categoryValue(c.libraryType, c.categoryCode),
                    }))}
                  />
                  <Select
                    placeholder="状态"
                    value={statusFilter}
                    onChange={(v) => setStatusFilter(v)}
                    allowClear
                    style={{ width: 100 }}
                    options={[
                      { label: '启用', value: 1 },
                      { label: '停用', value: 0 },
                    ]}
                  />
                  <Button type="primary" onClick={handleSearch}>
                    搜索
                  </Button>
                  <Button icon={<ReloadOutlined />} onClick={() => { fetchAssets(); fetchCategories(); }}>
                    刷新
                  </Button>
                </>
              )}
              {groupType === AI_RECORD_TAB_KEY && (
                <>
                  <Popconfirm
                    title={`确定要删除选中的 ${aiRecordSelectedKeys.length} 条生成记录吗？`}
                    description="仅删除生成记录，已入库的素材会保留。"
                    onConfirm={handleBatchDeleteAiRecords}
                    okText="确定"
                    cancelText="取消"
                    disabled={aiRecordSelectedKeys.length === 0}
                  >
                    <Button danger icon={<DeleteOutlined />} disabled={aiRecordSelectedKeys.length === 0}>
                      批量删除{aiRecordSelectedKeys.length > 0 ? ` (${aiRecordSelectedKeys.length})` : ''}
                    </Button>
                  </Popconfirm>
                  <Button icon={<ReloadOutlined />} onClick={() => fetchAiRecords(aiRecordPagination.current, aiRecordPagination.pageSize)}>
                    刷新
                  </Button>
                </>
              )}
              <Button icon={<AppstoreOutlined />} onClick={() => setCategoryVisible(true)}>
                分类管理
              </Button>
              <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd}>
                新增素材
              </Button>
            </div>
          }
        >
          <Tabs
            activeKey={groupType}
            onChange={handleGroupChange}
            items={[
              ...GROUP_TABS.map((g) => ({ key: g.key, label: g.label })),
              { key: AI_RECORD_TAB_KEY, label: 'AI 生成记录' },
              { key: COMBINATION_TAB_KEY, label: '组合服装' },
            ]}
          />

          {groupType === COMBINATION_TAB_KEY ? (
            <MaterialCombinationPanel />
          ) : groupType === AI_RECORD_TAB_KEY ? (
            <Table
              columns={aiRecordColumns}
              dataSource={aiRecordList}
              rowKey="id"
              loading={aiRecordLoading}
              size="small"
              rowSelection={{
                selectedRowKeys: aiRecordSelectedKeys,
                onChange: (keys) => setAiRecordSelectedKeys(keys as number[]),
              }}
              pagination={{
                current: aiRecordPagination.current,
                pageSize: aiRecordPagination.pageSize,
                total: aiRecordPagination.total,
                showSizeChanger: true,
                pageSizeOptions: PAGE_SIZE_OPTIONS,
                showTotal: (total) => `共 ${total} 条`,
                onChange: (page, pageSize) => fetchAiRecords(page, pageSize),
              }}
              scroll={{ x: 1200 }}
            />
          ) : (
            <Table
              className="material-table"
              columns={columns}
              dataSource={assets}
              rowKey="id"
              loading={loading}
              size="small"
              pagination={{
                current: pagination.current,
                pageSize: pagination.pageSize,
                total: pagination.total,
                showSizeChanger: true,
                pageSizeOptions: PAGE_SIZE_OPTIONS,
                showTotal: (total) => `共 ${total} 条`,
                onChange: (page, pageSize) => {
                  setPagination((prev) => ({ ...prev, current: page, pageSize }));
                },
              }}
              scroll={{ x: 1300 }}
            />
          )}
        </Card>

        {/* AI 生成记录明细抽屉 */}
        <Drawer
          title="AI 生成记录明细"
          width={900}
          open={aiRecordDrawerOpen}
          onClose={() => setAiRecordDrawerOpen(false)}
        >
          {!aiRecordDetail ? (
            <div className="py-16 text-center">
              <Spin />
            </div>
          ) : (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-y-1 gap-x-4 text-xs text-gray-600">
                <div>生成时间：{aiRecordDetail.createTime ? new Date(aiRecordDetail.createTime).toLocaleString('zh-CN', { hour12: false }) : '-'}</div>
                <div>图像模型：{aiRecordDetail.model || '-'}</div>
                <div>批次ID：{aiRecordDetail.batchId}</div>
                <div>
                  生成进度：{aiRecordDetail.completed || 0}/{aiRecordDetail.total || 0}，已入库：
                  <span className="text-gray-800">{aiRecordDetail.confirmedCount || 0}</span>
                </div>
              </div>

              <div>
                <div className="text-sm font-medium text-gray-700 mb-2">
                  原始参考图（{aiRecordDetail.referenceCount || 0} 张）
                </div>
                <div className="flex flex-wrap gap-2">
                  {(aiRecordDetail.referenceUrls || []).map((url, index) => (
                    <div
                      key={`${url}-${index}`}
                      className="w-16 h-20 rounded border border-gray-100 overflow-hidden cursor-pointer"
                      title="点击查看原图"
                      onClick={() => handleAiRecordPreview(aiRecordDetail.referenceUrls || [])}
                    >
                      <img src={url} alt={`参考图${index + 1}`} className="w-full h-full object-cover" />
                    </div>
                  ))}
                  {(!aiRecordDetail.referenceUrls || aiRecordDetail.referenceUrls.length === 0) && (
                    <span className="text-xs text-gray-400">无参考图</span>
                  )}
                </div>
              </div>

              {aiRecordItemGroups.length === 0 ? (
                <Alert type="info" showIcon message="该次生成暂无明细" />
              ) : (
                aiRecordItemGroups.map((group) => (
                  <div key={group.target}>
                    <div className="text-sm font-medium text-gray-700 mb-2">
                      {group.label}
                      <span className="text-xs text-gray-400 ml-2">共 {group.items.length} 次生成</span>
                    </div>
                    <div className="space-y-2">
                      {group.items.map((item) => (
                        <div
                          key={item.id}
                          className="flex gap-3 items-start border border-gray-100 rounded p-2"
                        >
                          <div
                            className="w-14 h-[72px] bg-gray-50 rounded overflow-hidden flex items-center justify-center shrink-0 border border-gray-100 cursor-pointer"
                            title="点击查看原图"
                            onClick={() => handleAiRecordPreview([item.originUrl || item.imageUrl])}
                          >
                            {item.imageUrl ? (
                              <img
                                src={item.imageUrl}
                                alt={item.targetLabel}
                                className="w-full h-full object-contain"
                              />
                            ) : item.status === 'failed' ? (
                              <PictureOutlined className="text-gray-300" />
                            ) : (
                              <Spin size="small" />
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <Tag>第 {item.genRound || 1} 次生成</Tag>
                              <Tag color={AI_STATUS_COLOR[item.status] || 'default'}>
                                {AI_STATUS_TEXT[item.status] || item.status}
                              </Tag>
                              {item.confirmed ? (
                                <Tag color="cyan">已入库（ID：{item.assetId}）</Tag>
                              ) : (
                                <Tag color="orange">未入库</Tag>
                              )}
                              {item.costMs ? (
                                <span className="text-xs text-gray-400">
                                  耗时 {(item.costMs / 1000).toFixed(1)}s
                                </span>
                              ) : null}
                            </div>
                            {item.title && (
                              <div className="mt-1 text-xs text-gray-700 break-all">{item.title}</div>
                            )}
                            {item.error && (
                              <div className="mt-1 text-xs text-red-500 break-all">{item.error}</div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </Drawer>

        {/* 素材编辑弹窗 */}
        <Modal
          title={editing ? '编辑素材' : '新增素材'}
          open={editVisible}
          onCancel={() => setEditVisible(false)}
          footer={
            editing || aiTab === 'manual' ? (
              <>
                <Button key="ok" type="primary" onClick={handleSubmit}>
                  保存
                </Button>
                <Button key="cancel" onClick={() => setEditVisible(false)}>
                  取消
                </Button>
              </>
            ) : null
          }
          width={880}
          maskClosable={false}
          forceRender
          styles={{ body: { maxHeight: 'calc(100vh - 190px)', overflowY: 'auto' } }}
        >
          {editing ? (
            assetForm
          ) : (
            <Tabs
              activeKey={aiTab}
              onChange={(key) => setAiTab(key as 'manual' | 'ai')}
              items={[
                { key: 'manual', label: '手动录入', forceRender: true, children: assetForm },
                { key: 'ai', label: 'AI 生成素材', children: aiPanel },
              ]}
            />
          )}
        </Modal>

        {/* 分类管理弹窗 */}
        <Modal
          title={`分类管理 - ${currentGroup.label}`}
          open={categoryVisible}
          onCancel={() => setCategoryVisible(false)}
          footer={null}
          width={760}
        >
          <div className="mb-3 flex justify-end">
            <Button type="primary" icon={<PlusOutlined />} onClick={handleAddCategory}>
              新增分类
            </Button>
          </div>

          <Table
            size="small"
            rowKey={(r) => `${r.libraryType}-${r.categoryCode}`}
            pagination={false}
            dataSource={categoriesOfGroup(categories, categoryGroupType)}
            columns={[
              {
                title: '库',
                dataIndex: 'libraryType',
                width: 140,
                render: (value: string) => `${getLibraryLabel(value)} (${value})`,
              },
              { title: '编码', dataIndex: 'categoryCode', width: 140 },
              { title: '中文名', dataIndex: 'categoryName', width: 160 },
              { title: '原名', dataIndex: 'categoryNameOrigin', width: 160 },
              { title: '素材数', dataIndex: 'assetCount', width: 90 },
              { title: '排序', dataIndex: 'sortOrder', width: 80 },
              {
                title: '操作',
                key: 'action',
                width: 160,
                render: (_: any, record: MaterialCategory) => (
                  <Space>
                    <Button type="link" size="small" icon={<EditOutlined />} onClick={() => handleEditCategory(record)}>
                      编辑
                    </Button>
                    <Popconfirm
                      title="确定删除该分类？"
                      onConfirm={() => handleDeleteCategory(record.id!)}
                      okText="确定"
                      cancelText="取消"
                    >
                      <Button type="link" danger size="small" icon={<DeleteOutlined />}>
                        删除
                      </Button>
                    </Popconfirm>
                  </Space>
                ),
              },
            ]}
          />

          <div className="mt-4 pt-4 border-t border-gray-100">
            <p className="text-xs text-gray-500 mb-2">
              {editingCategory ? `编辑分类：${editingCategory.categoryName}` : '新增分类'}
            </p>
            <Form form={categoryForm} layout="inline">
              <Form.Item name="categoryCode" rules={[{ required: true, message: '请输入分类编码' }]}>
                <Input placeholder="分类编码" style={{ width: 160 }} />
              </Form.Item>
              <Form.Item name="categoryName" rules={[{ required: true, message: '请输入中文名' }]}>
                <Input placeholder="分类中文名" style={{ width: 160 }} />
              </Form.Item>
              <Form.Item name="categoryNameOrigin">
                <Input placeholder="原名（日/英）" style={{ width: 160 }} />
              </Form.Item>
              <Form.Item name="sortOrder">
                <InputNumber min={0} placeholder="排序" style={{ width: 100 }} />
              </Form.Item>
              <Form.Item name="status" valuePropName="checked">
                <Switch checkedChildren="启用" unCheckedChildren="停用" />
              </Form.Item>
              <Form.Item>
                <Space>
                  <Button type="primary" onClick={handleSubmitCategory}>
                    保存
                  </Button>
                  {editingCategory && (
                    <Button onClick={() => setEditingCategory(null)}>取消编辑</Button>
                  )}
                </Space>
              </Form.Item>
            </Form>
          </div>
        </Modal>
      </div>
    </AdminLayout>
  );
}
