import { useState, useRef, useCallback, useEffect, useMemo } from 'react';
import { message, Spin, Modal, Image, Pagination, Empty, Popover } from 'antd';
import {
  CloudUploadOutlined,
  DownloadOutlined,
  HistoryOutlined,
  ClockCircleOutlined,
  UndoOutlined,
  RedoOutlined,
  ClearOutlined, RollbackOutlined, RetweetOutlined,
} from '@ant-design/icons';
import { Paintbrush, Square, CircleDot, LucideIcon } from 'lucide-react';
import {
  userApi,
  ImageTaskRecord,
  imageEditApi,
  modelPriceApi,
  balanceApi,
  BalanceStats,
  ImageModelCatalogItem,
} from '@/api';
import demoBefore from '@/assets/image-edit/before.jpg';
import demoAfter from '@/assets/image-edit/after.jpg';
import rmbCircle from '@/assets/media/rmb-circle.svg';
import { addOssThumbnailStyle } from '@/lib/utils';
import { useAuth } from '@/context/AuthContext';
import { AuthModal } from '@/components/auth/AuthModal';

// 页面标题闪烁 hook
function useTitleFlash() {
  const flashRef = useRef<number | null>(null);
  const originalTitle = useRef<string>(document.title);
  const isFlashing = useRef(false);

  const startFlash = useCallback((status: 'done' | 'error' = 'done') => {
    if (document.hasFocus()) return;
    if (isFlashing.current) return;
    isFlashing.current = true;
    originalTitle.current = document.title;

    const successText = '✅';
    const errorText = '❌';
    let showIcon = false;
    const flash = () => {
      if (!isFlashing.current) return;
      document.title = showIcon
        ? (status === 'done' ? successText : errorText)
        : 'AI 局部改图';
      showIcon = !showIcon;
      flashRef.current = window.setTimeout(flash, 600);
    };
    flash();
  }, []);

  const stopFlash = useCallback(() => {
    if (!isFlashing.current) return;
    isFlashing.current = false;
    if (flashRef.current) {
      clearTimeout(flashRef.current);
      flashRef.current = null;
    }
    document.title = originalTitle.current;
  }, []);

  useEffect(() => {
    const handleFocus = () => stopFlash();
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        stopFlash();
      }
    };
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      stopFlash();
    };
  }, [stopFlash]);

  return { startFlash };
}

// 选区工具类型
type ToolType = 'brush' | 'rect' | 'lasso';

interface ToolConfig {
  key: ToolType;
  name: string;
  icon: LucideIcon;
}

const tools: ToolConfig[] = [
  { key: 'brush', name: '涂抹', icon: Paintbrush },
  { key: 'rect', name: '框选', icon: Square },
  { key: 'lasso', name: '圈选', icon: CircleDot },
];

// 预置提示词
const presetPrompts = [
  { key: 'remove', label: '去除', prompt: '移除该物体并补全' },
  { key: 'pedestrian', label: '去路人', prompt: '移除多余路人并补全' },
  { key: 'sky', label: '换天空', prompt: '把天空替换成晴朗的蓝天白云' },
  { key: 'hairstyle', label: '变发型', prompt: '替换为双马尾麻花辫' },
  { key: 'outfit', label: '换穿搭', prompt: '替换为古典大气的国风服装' },
];

// 选区路径历史记录
interface MaskPath {
  type: ToolType;
  points: { x: number; y: number }[];
  brushSize?: number;
}

// 橘色遮罩颜色
const MASK_COLOR = 'rgba(255, 140, 0, 0.5)';
const MASK_COLOR_SOLID = 'rgba(255, 140, 0, 1)';

// 局部改图固定按 1K 档位计费（上游 /v1/images/edits 未指定 size）
const EDIT_RESOLUTION = '1K';

// 判断是否为 Nano（Google）系列模型
const isNanoModelCode = (model: string): boolean => {
  const m = (model || '').toLowerCase();
  return m.includes('gemini') || m.includes('nano');
};

export function ImageEditPage() {
  const { startFlash } = useTitleFlash();
  const { isAuthenticated } = useAuth();

  // 图片状态
  const [originalImage, setOriginalImage] = useState<string | null>(null);
  const [originalImageUrl, setOriginalImageUrl] = useState<string | null>(null);
  const [editedImage, setEditedImage] = useState<string | null>(null);
  const [imageWidth, setImageWidth] = useState(0);
  const [imageHeight, setImageHeight] = useState(0);

  // 选区工具状态
  const [selectedTool, setSelectedTool] = useState<ToolType>('brush');
  const [brushSize, setBrushSize] = useState(20);
  const [brushMin, setBrushMin] = useState(5);
  const [brushMax, setBrushMax] = useState(100);
  const [maskPaths, setMaskPaths] = useState<MaskPath[]>([]);
  const [pathIndex, setPathIndex] = useState(-1);
  const [isDrawing, setIsDrawing] = useState(false);
  const [currentPoints, setCurrentPoints] = useState<{ x: number; y: number }[]>([]);
  const [rectStart, setRectStart] = useState<{ x: number; y: number } | null>(null);
  const [rectEnd, setRectEnd] = useState<{ x: number; y: number } | null>(null);

  // 鼠标指示器位置（相对于容器）
  const [cursorPos, setCursorPos] = useState<{ x: number; y: number } | null>(null);
  const [cursorInCanvas, setCursorInCanvas] = useState(false);

  // 涂抹大小预览
  const [showBrushPreview, setShowBrushPreview] = useState(false);
  const brushPreviewTimerRef = useRef<number | null>(null);

  // 提示词和模型
  const [prompt, setPrompt] = useState('');
  const [selectedModel, setSelectedModel] = useState('gpt-image-2');

  // 可用模型目录（模型列表与价格实时来自后台配置）
  const [modelCatalog, setModelCatalog] = useState<ImageModelCatalogItem[]>([]);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  // 下拉菜单关闭延时，避免鼠标快速移动时菜单闪退
  const modelMenuCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 当前模型所属家族（GPT / Nano）
  const currentFamily: 'gpt' | 'nano' = useMemo(() => {
    const item = modelCatalog.find((i) => i.modelCode === selectedModel);
    if (item) return item.family;
    return isNanoModelCode(selectedModel) ? 'nano' : 'gpt';
  }, [modelCatalog, selectedModel]);

  // 当前家族下可选择的模型列表
  const familyModels = useMemo(
    () => modelCatalog.filter((item) => item.family === currentFamily),
    [modelCatalog, currentFamily],
  );

  // 当前模型对应的价格档位（局部改图固定 1K）
  const currentOption = useMemo(() => {
    const item = modelCatalog.find((i) => i.modelCode === selectedModel);
    if (!item) return undefined;
    return item.options.find((o) => o.resolution === EDIT_RESOLUTION);
  }, [modelCatalog, selectedModel]);

  // 任务状态
  const [loading, setLoading] = useState(false);
  const [taskSubmitTime, setTaskSubmitTime] = useState<number | null>(null);
  const [currentElapsed, setCurrentElapsed] = useState(0);

  // 价格和余额相关状态
  const [modelPrice, setModelPrice] = useState<number>(0);
  const [balanceStats, setBalanceStats] = useState<BalanceStats | null>(null);

  // 模型下拉菜单的展开控制（鼠标移入展开，移出延时关闭，避免快速移动时闪退）
  const openModelMenu = () => {
    if (modelMenuCloseTimer.current) {
      clearTimeout(modelMenuCloseTimer.current);
      modelMenuCloseTimer.current = null;
    }
    if (!loading) setModelMenuOpen(true);
  };

  const closeModelMenu = () => {
    if (modelMenuCloseTimer.current) {
      clearTimeout(modelMenuCloseTimer.current);
    }
    modelMenuCloseTimer.current = setTimeout(() => {
      setModelMenuOpen(false);
      modelMenuCloseTimer.current = null;
    }, 180);
  };

  // 登录弹窗状态
  const [showAuthModal, setShowAuthModal] = useState(false);

  // 加载模型价格和余额
  useEffect(() => {
    const loadData = async () => {
      try {
        // 价格优先取模型目录（后台实时配置），目录缺失时回退到价格查询接口
        if (currentOption) {
          setModelPrice(currentOption.price);
        } else {
          const priceRes = await modelPriceApi.getPrice(selectedModel);
          setModelPrice(priceRes.price);
        }

        // 获取余额（需要登录，未登录时静默失败）
        if (isAuthenticated) {
          const balanceRes = await balanceApi.getStats();
          setBalanceStats(balanceRes);
        } else {
          setBalanceStats(null);
        }
      } catch (error) {
        console.error('Failed to load price or balance:', error);
      }
    };
    loadData();
  }, [selectedModel, isAuthenticated, currentOption]);

  // 加载可用模型目录（模型列表与价格实时来自后台配置）
  useEffect(() => {
    const loadCatalog = async () => {
      try {
        const data = await modelPriceApi.getCatalog();
        const list = data || [];
        setModelCatalog(list);
        // 校正当前选中的模型：若已不在目录中，回退到同家族的第一个可用模型
        setSelectedModel((current) => {
          if (list.some((item) => item.modelCode === current)) {
            return current;
          }
          const family = isNanoModelCode(current) ? 'nano' : 'gpt';
          const fallback = list.find((item) => item.family === family);
          return fallback ? fallback.modelCode : current;
        });
      } catch (error) {
        console.error('Failed to load model catalog:', error);
      }
    };
    loadCatalog();
  }, []);

  // 切换 GPT / Nano 家族（自动选中该家族下第一个可用模型）
  const handleToggleModelFamily = () => {
    if (loading) return;
    const targetFamily: 'gpt' | 'nano' = currentFamily === 'gpt' ? 'nano' : 'gpt';
    const candidates = modelCatalog.filter((item) => item.family === targetFamily);
    if (candidates.length > 0) {
      const matched =
        candidates.find((item) => item.options.some((o) => o.resolution === EDIT_RESOLUTION)) ||
        candidates[0];
      setSelectedModel(matched.modelCode);
      return;
    }
    // 模型目录为空时的兜底
    setSelectedModel(targetFamily === 'gpt' ? 'gpt-image-2' : 'gemini-2.5-flash-image');
  };

  // 对比滑块
  const [sliderPosition, setSliderPosition] = useState(50);
  const [isSliderDragging, setIsSliderDragging] = useState(false);

  // 历史记录
  const [historyModalVisible, setHistoryModalVisible] = useState(false);
  const [historyRecords, setHistoryRecords] = useState<ImageTaskRecord[]>([]);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [selectedHistory, setSelectedHistory] = useState<ImageTaskRecord | null>(null);
  const [historyDetailModalVisible, setHistoryDetailModalVisible] = useState(false);
  const [, setHistoryUpdateTick] = useState(0);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const sliderRef = useRef<HTMLDivElement>(null);

  // 使用 ref 跟踪绘制状态（用于全局 mouseup）
  const drawingStateRef = useRef({
    isDrawing: false,
    currentPoints: [] as { x: number; y: number }[],
    selectedTool: 'brush' as ToolType,
    brushSize: 20,
    maskPaths: [] as MaskPath[],
    pathIndex: -1,
    rectStart: null as { x: number; y: number } | null,
    rectEnd: null as { x: number; y: number } | null,
  });

  // 同步 state 到 ref
  useEffect(() => {
    drawingStateRef.current = {
      isDrawing,
      currentPoints,
      selectedTool,
      brushSize,
      maskPaths,
      pathIndex,
      rectStart,
      rectEnd,
    };
  }, [isDrawing, currentPoints, selectedTool, brushSize, maskPaths, pathIndex, rectStart, rectEnd]);

  // 全局鼠标释放监听（处理鼠标移出容器后释放的情况）
  useEffect(() => {
    const handleGlobalMouseUp = () => {
      const state = drawingStateRef.current;
      if (!state.isDrawing) return;

      if (state.selectedTool === 'brush' && state.currentPoints.length > 0) {
        const newPath: MaskPath = {
          type: 'brush',
          points: state.currentPoints,
          brushSize: state.brushSize,
        };
        const newPaths = [...state.maskPaths.slice(0, state.pathIndex + 1), newPath];
        setMaskPaths(newPaths);
        setPathIndex(newPaths.length - 1);
      } else if (state.selectedTool === 'rect' && state.rectStart && state.rectEnd) {
        const newPath: MaskPath = {
          type: 'rect',
          points: [state.rectStart, state.rectEnd],
        };
        const newPaths = [...state.maskPaths.slice(0, state.pathIndex + 1), newPath];
        setMaskPaths(newPaths);
        setPathIndex(newPaths.length - 1);
        setRectStart(null);
        setRectEnd(null);
      } else if (state.selectedTool === 'lasso' && state.currentPoints.length > 2) {
        const closedPoints = [...state.currentPoints, state.currentPoints[0]];
        const newPath: MaskPath = {
          type: 'lasso',
          points: closedPoints,
        };
        const newPaths = [...state.maskPaths.slice(0, state.pathIndex + 1), newPath];
        setMaskPaths(newPaths);
        setPathIndex(newPaths.length - 1);
      }

      setIsDrawing(false);
      setCurrentPoints([]);
    };

    document.addEventListener('mouseup', handleGlobalMouseUp);
    return () => document.removeEventListener('mouseup', handleGlobalMouseUp);
  }, []);

  // 实时更新任务耗时
  useEffect(() => {
    if (!loading || !taskSubmitTime) return;
    const interval = setInterval(() => {
      setCurrentElapsed(Math.floor((Date.now() - taskSubmitTime) / 1000));
    }, 1000);
    return () => clearInterval(interval);
  }, [loading, taskSubmitTime]);

  // 实时更新历史记录中pending任务的耗时
  useEffect(() => {
    const hasPending = historyRecords.some(r => r.status === 'pending');
    if (!hasPending) return;
    const interval = setInterval(() => {
      setHistoryUpdateTick(t => t + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [historyRecords]);

  // 绘制Canvas
  const drawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || !originalImage) return;

    const img = new window.Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      // 清空canvas
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      // 绘制原图
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      // 绘制遮罩路径
      ctx.fillStyle = MASK_COLOR;
      ctx.strokeStyle = MASK_COLOR;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // 只绘制当前索引之前的路径（支持撤销）
      const pathsToDraw = maskPaths.slice(0, pathIndex + 1);

      for (const path of pathsToDraw) {
        if (path.type === 'brush' && path.points.length > 0) {
          ctx.lineWidth = path.brushSize || 20;
          ctx.beginPath();
          ctx.moveTo(path.points[0].x, path.points[0].y);
          for (let i = 1; i < path.points.length; i++) {
            ctx.lineTo(path.points[i].x, path.points[i].y);
          }
          ctx.stroke();
        } else if (path.type === 'rect' && path.points.length === 2) {
          const start = path.points[0];
          const end = path.points[1];
          ctx.fillRect(start.x, start.y, end.x - start.x, end.y - start.y);
        } else if (path.type === 'lasso' && path.points.length > 2) {
          ctx.beginPath();
          ctx.moveTo(path.points[0].x, path.points[0].y);
          for (let i = 1; i < path.points.length; i++) {
            ctx.lineTo(path.points[i].x, path.points[i].y);
          }
          ctx.closePath();
          ctx.fill();
        }
      }

      // 绘制当前正在绘制的路径
      if (isDrawing) {
        if (selectedTool === 'brush' && currentPoints.length > 0) {
          ctx.lineWidth = brushSize;
          ctx.beginPath();
          ctx.moveTo(currentPoints[0].x, currentPoints[0].y);
          for (let i = 1; i < currentPoints.length; i++) {
            ctx.lineTo(currentPoints[i].x, currentPoints[i].y);
          }
          ctx.stroke();
        } else if (selectedTool === 'rect' && rectStart && rectEnd) {
          ctx.fillRect(rectStart.x, rectStart.y, rectEnd.x - rectStart.x, rectEnd.y - rectStart.y);
        } else if (selectedTool === 'lasso' && currentPoints.length > 0) {
          ctx.beginPath();
          ctx.moveTo(currentPoints[0].x, currentPoints[0].y);
          for (let i = 1; i < currentPoints.length; i++) {
            ctx.lineTo(currentPoints[i].x, currentPoints[i].y);
          }
          ctx.stroke();
        }
      }
    };
    img.src = originalImage;
  }, [originalImage, maskPaths, pathIndex, isDrawing, currentPoints, selectedTool, brushSize, rectStart, rectEnd]);

  // 监听绘制更新
  useEffect(() => {
    drawCanvas();
  }, [drawCanvas]);

  // 处理文件上传
  const handleFileSelect = useCallback(async (file: File) => {
    if (!file.type.startsWith('image/')) {
      message.error('请上传图片文件');
      return;
    }

    setEditedImage(null);
    setMaskPaths([]);
    setPathIndex(-1);
    setSliderPosition(50);

    try {
      message.info('正在上传图片...');
      const ossUrl = await userApi.uploadImageToOss(file, 'edit-original/');
      setOriginalImageUrl(ossUrl);

      // 加载图片
      const reader = new FileReader();
      reader.onload = (e) => {
        const dataUrl = e.target?.result as string;
        setOriginalImage(dataUrl);

        const img = new window.Image();
        img.onload = () => {
          setImageWidth(img.width);
          setImageHeight(img.height);

          // 设置canvas尺寸
          if (canvasRef.current) {
            canvasRef.current.width = img.width;
            canvasRef.current.height = img.height;
          }

          // 根据图片尺寸计算合适的涂抹大小（按对角线比例）
          const diagonal = Math.sqrt(img.width * img.width + img.height * img.height);
          const referenceDiagonal = 800; // 参考对角线长度（约565x565的正方形）
          const scale = diagonal / referenceDiagonal;

          // 基础大小20px，按比例缩放
          const baseSize = 20;
          const scaledSize = Math.round(baseSize * scale);
          const minSize = Math.max(5, Math.round(5 * scale));
          const maxSize = Math.max(100, Math.round(100 * scale));

          setBrushSize(scaledSize);
          setBrushMin(minSize);
          setBrushMax(maxSize);
        };
        img.src = dataUrl;
      };
      reader.readAsDataURL(file);

      message.success('图片上传成功');
    } catch (error: any) {
      message.error('图片上传失败: ' + error.message);
    }
  }, []);

  const handleUploadClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      handleFileSelect(file);
      e.target.value = '';
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    if (file) {
      handleFileSelect(file);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  // 获取canvas坐标（考虑 objectFit: contain 的偏移）
  const getCanvasCoords = (e: React.MouseEvent | MouseEvent): { x: number; y: number } | null => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return null;

    const rect = canvas.getBoundingClientRect();
    const canvasRatio = canvas.width / canvas.height;
    const rectRatio = rect.width / rect.height;

    // 计算实际内容区域（考虑 contain 后的偏移）
    let contentX = rect.left;
    let contentY = rect.top;
    let contentWidth = rect.width;
    let contentHeight = rect.height;

    if (rectRatio > canvasRatio) {
      // 容器更宽，左右有留白
      contentWidth = rect.height * canvasRatio;
      contentX = rect.left + (rect.width - contentWidth) / 2;
    } else {
      // 容器更高，上下有留白
      contentHeight = rect.width / canvasRatio;
      contentY = rect.top + (rect.height - contentHeight) / 2;
    }

    // 鼠标相对于内容区域的位置
    const x = e.clientX - contentX;
    const y = e.clientY - contentY;

    // 检查是否在内容区域内
    if (x < 0 || x > contentWidth || y < 0 || y > contentHeight) {
      return null;
    }

    // 转换到 Canvas 逻辑坐标
    const scaleX = canvas.width / contentWidth;
    const scaleY = canvas.height / contentHeight;

    return {
      x: x * scaleX,
      y: y * scaleY,
    };
  };

  // Canvas鼠标事件
  const handleCanvasMouseDown = (e: React.MouseEvent) => {
    if (!originalImage || loading) return;
    if (e.button !== 0) return; // 只处理左键

    const coords = getCanvasCoords(e);
    if (!coords) return;

    setIsDrawing(true);
    setCurrentPoints([coords]);

    if (selectedTool === 'rect') {
      setRectStart(coords);
      setRectEnd(coords);
    }
  };

  const handleCanvasMouseMove = (e: React.MouseEvent) => {
    if (!originalImage) return;

    // 更新鼠标位置（用于圆形指示器）
    const container = containerRef.current;
    if (container) {
      const rect = container.getBoundingClientRect();
      setCursorPos({ x: e.clientX - rect.left, y: e.clientY - rect.top });
    }

    const coords = getCanvasCoords(e);
    if (!coords) return;

    if (isDrawing) {
      if (selectedTool === 'brush') {
        setCurrentPoints(prev => [...prev, coords]);
      } else if (selectedTool === 'rect' && rectStart) {
        setRectEnd(coords);
      } else if (selectedTool === 'lasso') {
        setCurrentPoints(prev => [...prev, coords]);
      }
    }
  };

  const handleContainerMouseEnter = () => {
    setCursorInCanvas(true);
  };

  const handleContainerMouseLeave = () => {
    setCursorInCanvas(false);
    setCursorPos(null);

    // 如果正在绘制，保存当前路径但保持绘制状态（移入后继续新笔画）
    if (isDrawing) {
      if (selectedTool === 'brush' && currentPoints.length > 0) {
        const newPath: MaskPath = {
          type: 'brush',
          points: currentPoints,
          brushSize,
        };
        const newPaths = [...maskPaths.slice(0, pathIndex + 1), newPath];
        setMaskPaths(newPaths);
        setPathIndex(newPaths.length - 1);
        setCurrentPoints([]);
      } else if (selectedTool === 'rect' && rectStart && rectEnd) {
        const newPath: MaskPath = {
          type: 'rect',
          points: [rectStart, rectEnd],
        };
        const newPaths = [...maskPaths.slice(0, pathIndex + 1), newPath];
        setMaskPaths(newPaths);
        setPathIndex(newPaths.length - 1);
        setRectStart(null);
        setRectEnd(null);
      } else if (selectedTool === 'lasso' && currentPoints.length > 2) {
        const closedPoints = [...currentPoints, currentPoints[0]];
        const newPath: MaskPath = {
          type: 'lasso',
          points: closedPoints,
        };
        const newPaths = [...maskPaths.slice(0, pathIndex + 1), newPath];
        setMaskPaths(newPaths);
        setPathIndex(newPaths.length - 1);
        setCurrentPoints([]);
      }
      // 不重置 isDrawing，保持绘制状态
    }
  };

  // 计算圆形指示器的显示大小
  const getCursorSize = (): number => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return brushSize;

    const rect = container.getBoundingClientRect();
    const canvasRatio = canvas.width / canvas.height;
    const rectRatio = rect.width / rect.height;

    // 计算canvas实际显示的尺寸（考虑objectFit: contain）
    let displayWidth: number;
    let displayHeight: number;

    if (rectRatio > canvasRatio) {
      // 容器更宽，上下有留白
      displayHeight = rect.height;
      displayWidth = rect.height * canvasRatio;
    } else {
      // 容器更高，左右有留白
      displayWidth = rect.width;
      displayHeight = rect.width / canvasRatio;
    }

    // 计算缩放比例（显示尺寸 / 逻辑尺寸）
    const scale = displayWidth / canvas.width;

    return brushSize * scale;
  };

  // 处理涂抹大小调整，显示预览圆圈
  const handleBrushSizeChange = (value: number) => {
    setBrushSize(value);
    setShowBrushPreview(true);

    // 清除之前的定时器
    if (brushPreviewTimerRef.current) {
      clearTimeout(brushPreviewTimerRef.current);
    }

    // 1秒后隐藏预览
    brushPreviewTimerRef.current = window.setTimeout(() => {
      setShowBrushPreview(false);
    }, 500);
  };

  // 组件卸载时清理定时器
  useEffect(() => {
    return () => {
      if (brushPreviewTimerRef.current) {
        clearTimeout(brushPreviewTimerRef.current);
      }
    };
  }, []);

  // 撤销/重做
  const handleUndo = () => {
    if (pathIndex >= 0) {
      setPathIndex(prev => prev - 1);
    }
  };

  const handleRedo = () => {
    if (pathIndex < maskPaths.length - 1) {
      setPathIndex(prev => prev + 1);
    }
  };

  // 清除所有选区
  const handleClearMask = () => {
    setMaskPaths([]);
    setPathIndex(-1);
  };

  // 生成遮罩图片（涂抹部分纯透明，其余部分原图像素）
  const generateMaskImage = async (): Promise<File> => {
    return new Promise((resolve, reject) => {
      const canvas = document.createElement('canvas');
      canvas.width = imageWidth;
      canvas.height = imageHeight;
      const ctx = canvas.getContext('2d');

      if (!ctx) {
        reject(new Error('无法创建canvas'));
        return;
      }

      // 先加载原图
      const img = new window.Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        // 1. 绘制原图作为背景
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        // 2. 使用 destination-out 模式将涂抹部分"挖空"为透明
        ctx.globalCompositeOperation = 'destination-out';
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        const pathsToDraw = maskPaths.slice(0, pathIndex + 1);

        for (const path of pathsToDraw) {
          if (path.type === 'brush' && path.points.length > 0) {
            ctx.lineWidth = path.brushSize || 20;
            ctx.beginPath();
            ctx.moveTo(path.points[0].x, path.points[0].y);
            for (let i = 1; i < path.points.length; i++) {
              ctx.lineTo(path.points[i].x, path.points[i].y);
            }
            ctx.stroke();
          } else if (path.type === 'rect' && path.points.length === 2) {
            const start = path.points[0];
            const end = path.points[1];
            ctx.fillRect(start.x, start.y, end.x - start.x, end.y - start.y);
          } else if (path.type === 'lasso' && path.points.length > 2) {
            ctx.beginPath();
            ctx.moveTo(path.points[0].x, path.points[0].y);
            for (let i = 1; i < path.points.length; i++) {
              ctx.lineTo(path.points[i].x, path.points[i].y);
            }
            ctx.closePath();
            ctx.fill();
          }
        }

        canvas.toBlob((blob) => {
          if (!blob) {
            reject(new Error('生成遮罩失败'));
            return;
          }
          const file = new File([blob], 'mask.png', { type: 'image/png' });
          resolve(file);
        }, 'image/png');
      };
      img.onerror = () => {
        reject(new Error('加载原图失败'));
      };
      img.src = originalImage;
    });
  };

  // 将图片转换为 PNG 格式
  const convertToPng = async (imageUrl: string): Promise<File> => {
    return new Promise((resolve, reject) => {
      const img = new window.Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('无法创建canvas'));
          return;
        }
        ctx.drawImage(img, 0, 0);
        canvas.toBlob((blob) => {
          if (!blob) {
            reject(new Error('转换PNG失败'));
            return;
          }
          const file = new File([blob], 'original.png', { type: 'image/png' });
          resolve(file);
        }, 'image/png');
      };
      img.onerror = () => reject(new Error('加载图片失败'));
      img.src = imageUrl;
    });
  };

  // 提交编辑任务
  const handleSubmit = async () => {
    if (!originalImageUrl) {
      message.warning('请先上传图片');
      return;
    }

    if (maskPaths.length === 0 || pathIndex < 0) {
      message.warning('请先绘制选区');
      return;
    }

    // 检查登录状态
    if (!isAuthenticated) {
      setShowAuthModal(true);
      return;
    }

    if (!prompt.trim()) {
      message.warning('请输入提示词');
      return;
    }

    // 校验当前模型是否已配置价格
    if (modelCatalog.length > 0 && !currentOption) {
      message.warning('该模型未配置价格，请切换模型');
      return;
    }

    setLoading(true);
    setTaskSubmitTime(Date.now());
    setCurrentElapsed(0);

    try {
      // 1. 将原始图片转换为 PNG 格式（gpt-image-2 要求原图必须是 PNG）
      message.info('正在转换图片格式...');
      const originalPngFile = await convertToPng(originalImage || originalImageUrl);

      // 2. 上传转换后的 PNG 原图到 OSS
      message.info('正在上传原图...');
      const pngOriginalUrl = await userApi.uploadImageToOss(originalPngFile, 'edit-original-png/');

      // 3. 生成遮罩图片
      message.info('正在生成遮罩...');
      const maskFile = await generateMaskImage();

      // 4. 上传遮罩到OSS
      message.info('正在上传遮罩...');
      const maskUrl = await userApi.uploadImageToOss(maskFile, 'edit-mask/');

      // 5. 调用API（使用转换后的 PNG URL）
      message.info('正在提交任务...');
      const { taskId } = await imageEditApi.editImageAsync(pngOriginalUrl, maskUrl, prompt, selectedModel);
      message.info('任务已提交，可稍后在生成历史查看');

      // 轮询任务结果
      const pollInterval = 5000;
      const maxPolls = 120;
      let pollCount = 0;

      const poll = async () => {
        try {
          const result = await imageEditApi.getTaskResult(taskId);

          if (result.status === 'done' && result.imageUrl) {
            setEditedImage(result.imageUrl);
            message.success('图像编辑成功');
            setLoading(false);
            setTaskSubmitTime(null);
            startFlash('done');
          } else if (result.status === 'error') {
            message.error(result.msg || '图像编辑失败');
            setLoading(false);
            setTaskSubmitTime(null);
            startFlash('error');
          } else if (result.status === 'not_found') {
            message.error('任务不存在或已过期');
            setLoading(false);
            setTaskSubmitTime(null);
          } else {
            pollCount++;
            if (pollCount < maxPolls) {
              setTimeout(poll, pollInterval);
            } else {
              message.error('任务处理超时，请稍后重试');
              setLoading(false);
              setTaskSubmitTime(null);
            }
          }
        } catch (error: any) {
          message.error(error.message || '查询任务状态失败');
          setLoading(false);
          setTaskSubmitTime(null);
        }
      };

      setTimeout(poll, 2000);
    } catch (error: any) {
      message.error(error.message || '提交失败');
      setLoading(false);
      setTaskSubmitTime(null);
    }
  };

  // 下载结果
  const handleDownload = async () => {
    if (!editedImage) return;

    const now = new Date();
    const fileName = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}_${String(Math.floor(Math.random() * 100)).padStart(2, '0')}.jpg`;

    try {
      const response = await fetch(editedImage);
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
    } catch {
      const a = document.createElement('a');
      a.href = editedImage;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }
  };

  // 加载生成历史
  const loadHistory = useCallback(async (page = 1) => {
    setHistoryLoading(true);
    try {
      const result = await imageEditApi.getHistory(page, 12);
      setHistoryRecords(result.records);
      setHistoryTotal(result.total);
      setHistoryPage(result.current);
    } catch (error) {
      console.error('Failed to load history:', error);
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  const handleOpenHistory = useCallback(() => {
    setHistoryModalVisible(true);
    loadHistory(1);
  }, [loadHistory]);

  // 辅助函数
  const ensureHttpsUrl = (url: string | null | undefined): string | null => {
    if (!url) return null;
    if (url.startsWith('http://') || url.startsWith('https://')) return url;
    return 'https://' + url;
  };

  const formatDate = (dateStr: string | null | undefined): string => {
    if (!dateStr) return '-';
    const date = new Date(dateStr);
    const now = new Date();
    const currentYear = now.getFullYear();
    const dateYear = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');

    if (dateYear === currentYear) return `${month}/${day}`;
    else return `${dateYear}/${month}/${day}`;
  };

  const formatDurationFromSeconds = (seconds: number): string => {
    if (seconds < 60) return `${Math.floor(seconds)}s`;
    else if (seconds < 3600) {
      const minutes = Math.floor(seconds / 60);
      const remainSeconds = Math.floor(seconds % 60);
      return `${minutes}m${remainSeconds}s`;
    } else {
      const hours = Math.floor(seconds / 3600);
      const remainMinutes = Math.floor((seconds % 3600) / 60);
      return `${hours}h${remainMinutes}m`;
    }
  };

  const formatDuration = (durationMs: number | null | undefined): string | null => {
    if (!durationMs) return null;
    return formatDurationFromSeconds(durationMs / 1000);
  };

  const getPendingElapsed = (createTime: string): string => {
    const elapsedMs = Date.now() - new Date(createTime).getTime();
    return formatDurationFromSeconds(elapsedMs / 1000);
  };

  // 滑块拖动
  const handleSliderMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    setIsSliderDragging(true);
  };

  const handleSliderTouchStart = () => {
    setIsSliderDragging(true);
  };

  const handleMouseMove = useCallback((e: MouseEvent) => {
    if (isSliderDragging && sliderRef.current) {
      const rect = sliderRef.current.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const percentage = Math.max(0, Math.min(100, (x / rect.width) * 100));
      setSliderPosition(percentage);
    }
  }, [isSliderDragging]);

  const handleTouchMove = useCallback((e: TouchEvent) => {
    if (isSliderDragging && sliderRef.current) {
      const touch = e.touches[0];
      const rect = sliderRef.current.getBoundingClientRect();
      const x = touch.clientX - rect.left;
      const percentage = Math.max(0, Math.min(100, (x / rect.width) * 100));
      setSliderPosition(percentage);
    }
  }, [isSliderDragging]);

  const handleMouseUpCallback = useCallback(() => {
    setIsSliderDragging(false);
  }, []);

  useEffect(() => {
    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUpCallback);
    document.addEventListener('touchmove', handleTouchMove);
    document.addEventListener('touchend', handleMouseUpCallback);
    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUpCallback);
      document.removeEventListener('touchmove', handleTouchMove);
      document.removeEventListener('touchend', handleMouseUpCallback);
    };
  }, [handleMouseMove, handleTouchMove, handleMouseUpCallback]);

  // 显示的图片
  const displayBeforeImage = originalImage || demoBefore;
  const displayAfterImage = editedImage || (originalImage ? originalImage : demoAfter);

  return (
    <div className="flex-1 bg-[#F5F7FA]">
      <div className="max-w-[85rem] mx-auto px-4 py-6 md:py-10">
        {/* 标题 */}
        <div className="text-center mb-6 md:mb-8">
          <h1 className="text-2xl md:text-4xl font-bold text-gray-900 mb-3 leading-tight">
            AI 局部改图
          </h1>
          <p className="text-gray-500 text-sm md:text-base max-w-2xl mx-auto">
            使用 AI 智能修改局部画面保持原风格和内容的连贯性，保持选区外现有像素不变。
          </p>
        </div>

        <div className="flex flex-col lg:flex-row gap-6 lg:gap-8">
          {/* 左侧展示区域 */}
          <div className="lg:w-[75%] order-2 lg:order-1">
            {/* 编辑区/对比图 */}
            <div
              ref={sliderRef}
              className="relative w-full rounded-2xl overflow-hidden bg-gray-200 shadow-lg select-none"
              style={{ aspectRatio: '3/2' }}
            >
              {editedImage ? (
                // 完成后显示对比滑块
                <>
                  <img
                    src={displayAfterImage}
                    alt="编辑后"
                    className="absolute inset-0 w-full h-full object-contain bg-white"
                    draggable={false}
                  />
                  <div
                    className="absolute inset-0"
                    style={{ clipPath: `polygon(0 0, ${sliderPosition}% 0, ${sliderPosition}% 100%, 0 100%)` }}
                  >
                    <img
                      src={displayBeforeImage}
                      alt="原图"
                      className="w-full h-full object-contain bg-white"
                      draggable={false}
                    />
                  </div>
                  <div
                    className="absolute top-0 bottom-0 w-8 -ml-4 cursor-ew-resize"
                    style={{ left: `${sliderPosition}%` }}
                    onMouseDown={handleSliderMouseDown}
                    onTouchStart={handleSliderTouchStart}
                  >
                    <div className="absolute top-0 bottom-0 left-1/2 w-0.5 bg-white shadow-lg -translate-x-1/2">
                      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-6 h-6 bg-white rounded-full shadow-lg flex items-center justify-center">
                        <svg viewBox="0 0 24 24" fill="currentColor" className="w-3 h-3 md:w-5 md:h-5 rotate-90 text-gray-800">
                          <path fillRule="evenodd" d="M11.47 4.72a.75.75 0 0 1 1.06 0l3.75 3.75a.75.75 0 0 1-1.06 1.06L12 6.31 8.78 9.53a.75.75 0 0 1-1.06-1.06l3.75-3.75Zm-3.75 9.75a.75.75 0 0 1 1.06 0L12 17.69l3.22-3.22a.75.75 0 1 1 1.06 1.06l-3.75 3.75a.75.75 0 0 1-1.06 0l-3.75-3.75a.75.75 0 0 1 0-1.06Z" clipRule="evenodd" />
                        </svg>
                      </div>
                    </div>
                  </div>
                  <div className="absolute top-3 left-3 bg-blue-500 text-white text-xs px-2 py-1 rounded z-10">
                    原图
                  </div>
                  <div className="absolute top-3 right-3 bg-green-500 text-white text-xs px-2 py-1 rounded z-10">
                    编辑后
                  </div>
                </>
              ) : originalImage ? (
                // Canvas编辑模式
                <div
                  ref={containerRef}
                  className="w-full h-full bg-gray-100 relative overflow-hidden flex items-center justify-center"
                  style={{ cursor: selectedTool === 'brush' ? 'none' : 'crosshair' }}
                  onMouseDown={handleCanvasMouseDown}
                  onMouseMove={handleCanvasMouseMove}
                  onMouseEnter={handleContainerMouseEnter}
                  onMouseLeave={handleContainerMouseLeave}
                >
                  <canvas
                    ref={canvasRef}
                    className="bg-white shadow-lg"
                    style={{
                      width: '100%',
                      height: '100%',
                      objectFit: 'contain',
                    }}
                  />

                  {/* 圆形涂抹指示器 */}
                  {selectedTool === 'brush' && cursorInCanvas && cursorPos && (
                    <div
                      className="absolute pointer-events-none border-2 border-orange-500 rounded-full"
                      style={{
                        width: getCursorSize(),
                        height: getCursorSize(),
                        left: cursorPos.x - getCursorSize() / 2,
                        top: cursorPos.y - getCursorSize() / 2,
                        backgroundColor: 'rgba(255, 140, 0, 0.3)',
                      }}
                    />
                  )}

                  {/* 涂抹大小预览圆圈（调整滑块时显示） */}
                  {showBrushPreview && selectedTool === 'brush' && (
                    <div
                      className="absolute inset-0 flex items-center justify-center pointer-events-none z-20"
                    >
                      <div
                        className="border-2 border-orange-500 rounded-full"
                        style={{
                          width: getCursorSize(),
                          height: getCursorSize(),
                          backgroundColor: 'rgba(255, 140, 0, 0.3)',
                        }}
                      />
                    </div>
                  )}

                  {/* 工具提示 */}
                  <div className="absolute top-3 left-3 bg-black/60 text-white text-xs px-2 py-1 rounded flex items-center gap-1">
                    {selectedTool === 'brush' ? '涂抹绘制选区' : selectedTool === 'rect' ? '框选矩形区域' : '圈选闭合区域'}
                  </div>

                  {/* Loading */}
                  {loading && (
                    <div className="absolute inset-0 bg-black/40 flex items-center justify-center z-10">
                      <div className="bg-white rounded-xl px-6 py-4 flex flex-col items-center gap-2">
                        <div className="flex items-center gap-2">
                          <Spin size="default" />
                          <span className="text-gray-700">处理中... {formatDurationFromSeconds(currentElapsed)}</span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                // 示例模式
                <>
                  <img
                    src={displayAfterImage}
                    alt="编辑后"
                    className="absolute inset-0 w-full h-full object-contain bg-white"
                    draggable={false}
                  />
                  <div
                    className="absolute inset-0"
                    style={{ clipPath: `polygon(0 0, ${sliderPosition}% 0, ${sliderPosition}% 100%, 0 100%)` }}
                  >
                    <img
                      src={displayBeforeImage}
                      alt="原图"
                      className="w-full h-full object-contain bg-white"
                      draggable={false}
                    />
                  </div>
                  <div
                    className="absolute top-0 bottom-0 w-8 -ml-4 cursor-ew-resize"
                    style={{ left: `${sliderPosition}%` }}
                    onMouseDown={handleSliderMouseDown}
                    onTouchStart={handleSliderTouchStart}
                  >
                    <div className="absolute top-0 bottom-0 left-1/2 w-0.5 bg-white shadow-lg -translate-x-1/2">
                      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-6 h-6 bg-white rounded-full shadow-lg flex items-center justify-center">
                        <svg viewBox="0 0 24 24" fill="currentColor" className="w-3 h-3 md:w-5 md:h-5 rotate-90 text-gray-800">
                          <path fillRule="evenodd" d="M11.47 4.72a.75.75 0 0 1 1.06 0l3.75 3.75a.75.75 0 0 1-1.06 1.06L12 6.31 8.78 9.53a.75.75 0 0 1-1.06-1.06l3.75-3.75Zm-3.75 9.75a.75.75 0 0 1 1.06 0L12 17.69l3.22-3.22a.75.75 0 1 1 1.06 1.06l-3.75 3.75a.75.75 0 0 1-1.06 0l-3.75-3.75a.75.75 0 0 1 0-1.06Z" clipRule="evenodd" />
                        </svg>
                      </div>
                    </div>
                  </div>
                  <div className="absolute top-3 right-3 bg-orange-500 text-white text-xs px-2 py-1 rounded z-10">
                    示例
                  </div>
                </>
              )}
            </div>

            {/* 下载按钮 */}
            {editedImage && (
              <div className="flex justify-center mt-5">
                <button
                  onClick={handleDownload}
                  className="flex items-center gap-2 px-4 py-2 bg-gradient-to-r from-amber-500 to-orange-600 text-white rounded-lg hover:shadow-lg"
                >
                  <DownloadOutlined />
                  <span>下载图片</span>
                </button>
              </div>
            )}
          </div>

          {/* 右侧控制区域 */}
          <div className="lg:w-[44%] order-1 lg:order-2 flex flex-col gap-4">
            {/* 选区工具栏 */}
            <div className="flex flex-wrap items-center gap-2">
              {/* 工具按钮 */}
              {tools.map((tool) => (
                tool.key === 'brush' ? (
                  <Popover
                    key={tool.key}
                    trigger="click"
                    placement="top"
                    content={
                      <div className="flex items-center gap-2 py-1">
                        <span className="text-sm text-gray-600">大小</span>
                        <input
                          type="range"
                          min={brushMin}
                          max={brushMax}
                          value={brushSize}
                          onChange={(e) => handleBrushSizeChange(Number(e.target.value))}
                          className="w-24"
                        />
                        <span className="text-sm text-gray-600 w-8">{brushSize}</span>
                      </div>
                    }
                  >
                    <button
                      onClick={() => setSelectedTool(tool.key)}
                      className={`flex items-center gap-1.5 px-2 py-2 rounded-lg border-2 transition-all ${
                        selectedTool === tool.key
                          ? 'bg-orange-100 border-orange-500 text-orange-600'
                          : 'bg-white border-gray-200 text-gray-700 hover:border-orange-300'
                      }`}
                    >
                      <tool.icon className="w-4 h-4"/>
                      <span className="text-sm">{tool.name}</span>
                    </button>
                  </Popover>
                ) : (
                  <button
                    key={tool.key}
                    onClick={() => setSelectedTool(tool.key)}
                    className={`flex items-center gap-1.5 px-2 py-2 rounded-lg border-2 transition-all ${
                      selectedTool === tool.key
                        ? 'bg-orange-100 border-orange-500 text-orange-600'
                        : 'bg-white border-gray-200 text-gray-700 hover:border-orange-300'
                    }`}
                  >
                    <tool.icon className="w-4 h-4"/>
                    <span className="text-sm">{tool.name}</span>
                  </button>
                )
              ))}

              {/* 分隔线 */}
              <div className="w-px h-6 mx-2 bg-gray-200"/>

              {/* 撤销/重做/清除 */}
              <button
                onClick={handleUndo}
                disabled={pathIndex < 0}
                className={`flex items-center gap-1 px-2 py-2 rounded-lg border transition-all ${
                  pathIndex < 0
                    ? 'bg-gray-100 text-gray-400 cursor-not-allowed'
                    : 'bg-white text-gray-700 hover:bg-gray-50 border-gray-200'
                }`}
              >
                <RollbackOutlined/>
                <span className="text-sm">撤销</span>
              </button>
              <button
                onClick={handleRedo}
                disabled={pathIndex >= maskPaths.length - 1}
                className={`flex items-center gap-1 px-2 py-2 rounded-lg border transition-all ${
                  pathIndex >= maskPaths.length - 1
                    ? 'bg-gray-100 text-gray-400 cursor-not-allowed'
                    : 'bg-white text-gray-700 hover:bg-gray-50 border-gray-200'
                }`}
              >
                <RetweetOutlined/>
                <span className="text-sm">重做</span>
              </button>
              <button
                onClick={handleClearMask}
                disabled={maskPaths.length === 0}
                className={`flex items-center gap-1 px-2 py-2 rounded-lg border transition-all ${
                  maskPaths.length === 0
                    ? 'bg-gray-100 text-gray-400 cursor-not-allowed'
                    : 'bg-red-50 text-red-600 hover:bg-red-100 border-red-200'
                }`}
              >
                <ClearOutlined/>
                <span className="text-sm">清除</span>
              </button>
            </div>

            {/* 上传框 */}
            <div
              className="relative flex flex-col justify-center items-center h-[150px] rounded-2xl border-2 border-dashed border-gray-300 bg-white hover:border-orange-400 hover:bg-orange-50/30 transition-colors cursor-pointer"
              onDrop={handleDrop}
              onDragOver={handleDragOver}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/jpg"
                className="absolute inset-0 opacity-0 cursor-pointer"
                onChange={handleFileChange}
              />
              <CloudUploadOutlined className="text-4xl text-orange-400 mb-3" />
              <span className="text-gray-600 font-medium mb-1">拖拽或选择图片</span>
              <button
                type="button"
                className="px-5 py-2 bg-gradient-to-r from-amber-500 to-orange-600 text-white font-medium rounded-full hover:shadow-lg hover:shadow-orange-500/30 text-sm"
                onClick={(e) => {
                  e.stopPropagation();
                  handleUploadClick();
                }}
              >
                上传图片
              </button>
            </div>

            {/* 提示词输入 */}
            <div className="bg-white rounded-xl p-4 shadow-sm">
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-semibold text-gray-900">提示词</h3>
                <div className="flex flex-wrap gap-3">
                  {presetPrompts.map((preset) => (
                    <span
                      key={preset.key}
                      onClick={() => setPrompt(preset.prompt)}
                      className={`text-sm cursor-pointer transition-colors ${
                        prompt === preset.prompt
                          ? 'text-orange-600 font-medium'
                          : 'text-gray-500 hover:text-orange-500'
                      }`}
                    >
                      {preset.label}
                    </span>
                  ))}
                </div>
              </div>
              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="描述您想要如何修改选区内容..."
                className="w-full h-20 p-3 border border-gray-200 rounded-lg resize-none focus:outline-none focus:ring-2 focus:ring-orange-500"
              />
            </div>

            {/* 生成按钮 */}
            {originalImage && (
              <button
                onClick={handleSubmit}
                disabled={loading || !prompt.trim() || maskPaths.length === 0 || pathIndex < 0}
                className={`w-full py-3 rounded-xl font-medium text-white transition-all flex items-center justify-center gap-2 ${
                  loading || !prompt.trim() || maskPaths.length === 0 || pathIndex < 0
                    ? 'bg-gray-300 cursor-not-allowed'
                    : 'bg-gradient-to-r from-amber-500 to-orange-600 hover:shadow-lg hover:shadow-orange-500/30'
                }`}
              >
                {loading ? '处理中...' : !prompt.trim() ? '请输入提示词' : maskPaths.length === 0 || pathIndex < 0 ? '请绘制选区' : (
                  <>
                    <span>开始编辑</span>
                    <span className="flex items-center gap-1">
                      {modelPrice.toFixed(2)}
                      <img
                        src={rmbCircle}
                        alt="费用"
                        className={`w-4 h-4 ${loading || !prompt.trim() || maskPaths.length === 0 || pathIndex < 0 ? 'grayscale opacity-50' : ''}`}
                      />
                    </span>
                  </>
                )}
              </button>
            )}

            {/* 功能介绍 */}
            <div className="bg-white rounded-xl p-4 shadow-sm">
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-semibold text-gray-900">AI 局部改图功能</h3>
                <div className="flex items-center gap-4">
                  <button
                    onClick={handleOpenHistory}
                    className="text-sm text-gray-500 hover:text-orange-600 flex items-center gap-1"
                  >
                    <HistoryOutlined />
                    生成历史
                  </button>
                  {/* 模型切换开关 + 模型下拉选择 */}
                  <div
                    className="flex items-center gap-2 relative"
                    onMouseEnter={openModelMenu}
                    onMouseLeave={closeModelMenu}
                  >
                    <div
                      onClick={handleToggleModelFamily}
                      title="点击切换 GPT / Nano，鼠标移入可选择具体模型"
                      className={`relative flex items-center w-[68px] h-7 rounded-full transition-colors ${
                        loading
                          ? 'opacity-50 cursor-not-allowed'
                          : 'cursor-pointer'
                      } ${currentFamily === 'gpt' ? 'bg-orange-500' : 'bg-purple-500'}`}
                    >
                      <span
                        className={`absolute text-xs font-medium transition-all select-none ${
                          currentFamily === 'gpt'
                            ? 'left-2 text-white'
                            : 'left-8 text-white'
                        }`}
                      >
                        {currentFamily === 'gpt' ? 'GPT' : 'Nano'}
                      </span>
                      <div
                        className={`absolute w-5 h-5 bg-white rounded-full shadow transition-transform duration-300 ease-in-out ${
                          currentFamily === 'gpt'
                            ? 'translate-x-[2.75rem]'
                            : 'translate-x-1'
                        }`}
                      />
                    </div>

                    {/* 模型下拉列表：模型与价格均实时来自后台配置 */}
                    <div
                      className={`absolute right-0 bottom-full z-50 w-[240px] pb-2 transition-all ${
                        modelMenuOpen
                          ? 'opacity-100 visible'
                          : 'opacity-0 invisible pointer-events-none'
                      }`}
                      onMouseEnter={openModelMenu}
                      onMouseLeave={closeModelMenu}
                    >
                      <div className="rounded-xl border border-gray-200 bg-white shadow-xl overflow-hidden">
                        <div className="px-3 py-2 text-[11px] text-gray-400 border-b border-gray-100 flex items-center justify-between">
                          <span>
                            {currentFamily === 'gpt' ? 'GPT 模型' : 'Nano 模型'}
                          </span>
                          <span>价格</span>
                        </div>
                        <div className="max-h-[300px] overflow-y-auto py-1">
                          {familyModels.length === 0 ? (
                            <div className="px-3 py-4 text-xs text-gray-400 text-center">
                              暂无可用模型
                            </div>
                          ) : (
                            familyModels.map((item) => {
                              const option = item.options.find(
                                (o) => o.resolution === EDIT_RESOLUTION,
                              );
                              const disabled = !option;
                              const active = item.modelCode === selectedModel;
                              return (
                                <button
                                  key={item.modelCode}
                                  type="button"
                                  disabled={disabled}
                                  onClick={() => {
                                    if (disabled) return;
                                    setSelectedModel(item.modelCode);
                                    setModelMenuOpen(false);
                                  }}
                                  className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors ${
                                    active
                                      ? 'bg-orange-50 text-orange-600 font-medium'
                                      : disabled
                                        ? 'text-gray-300 cursor-not-allowed'
                                        : 'text-gray-700 hover:bg-gray-50'
                                  }`}
                                >
                                  <span
                                    className="truncate"
                                    title={item.modelName || item.modelCode}
                                  >
                                    {item.modelName || item.modelCode}
                                  </span>
                                  <span className="shrink-0 text-[11px] text-gray-400">
                                    {option
                                      ? `¥${option.price.toFixed(2)}`
                                      : '未配置'}
                                  </span>
                                </button>
                              );
                            })
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-4 gap-3 text-sm">
                <div className="flex items-center gap-2 text-gray-600">
                  <span className="w-2 h-2 bg-orange-500 rounded-full"></span>
                  智能修改局部
                </div>
                <div className="flex items-center gap-2 text-gray-600">
                  <span className="w-2 h-2 bg-orange-500 rounded-full"></span>
                  保持风格连贯
                </div>
                <div className="flex items-center gap-2 text-gray-600">
                  <span className="w-2 h-2 bg-orange-500 rounded-full"></span>
                  多种选区工具
                </div>
                <div className="flex items-center gap-2 text-gray-600">
                  <span className="w-2 h-2 bg-orange-500 rounded-full"></span>
                  支持撤销重做
                </div>
              </div>
            </div>

            {/* 使用提示 */}
            {/*<div className="bg-orange-100 rounded-xl p-4">*/}
            {/*  <h3 className="font-semibold text-gray-900 mb-2 flex items-center gap-2">*/}
            {/*    <span className="text-orange-500">💡</span>*/}
            {/*    使用提示*/}
            {/*  </h3>*/}
            {/*  <ul className="text-sm text-gray-600 space-y-1">*/}
            {/*    <li>• 上传图片后使用涂抹、框选或圈选工具绘制需要修改的区域</li>*/}
            {/*    <li>• 支持多次绘制，选区会自动合并；可使用撤销/重做调整</li>*/}
            {/*    <li>• 输入提示词描述修改内容，或选择预置模板快速开始</li>*/}
            {/*  </ul>*/}
            {/*</div>*/}
          </div>
        </div>
      </div>

      {/* 生成历史弹窗 */}
      <Modal
        title="生成历史"
        open={historyModalVisible}
        onCancel={() => setHistoryModalVisible(false)}
        footer={null}
        width={800}
      >
        {historyLoading ? (
          <div className="flex justify-center py-8">
            <Spin />
          </div>
        ) : historyRecords.length === 0 ? (
          <Empty description="暂无生成历史" />
        ) : (
          <div>
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
              {historyRecords.map(record => (
                <div
                  key={record.taskId}
                  onClick={() => {
                    setSelectedHistory(record);
                    setHistoryDetailModalVisible(true);
                  }}
                  className="bg-gray-50 rounded-lg overflow-hidden cursor-pointer hover:bg-orange-50 hover:ring-2 hover:ring-orange-400 transition-all"
                >
                  <div className="relative w-full h-32">
                    {record.resultImageUrl ? (
                      <img
                        src={addOssThumbnailStyle(ensureHttpsUrl(record.resultImageUrl)) || ''}
                        alt="生成结果"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full bg-gray-200 flex items-center justify-center">
                        <span className="text-gray-400">无图片</span>
                      </div>
                    )}
                    {record.originalImageUrl && (
                      <div className="absolute bottom-2 right-2 w-12 h-12 rounded border border-white shadow-sm overflow-hidden">
                        <img
                          src={addOssThumbnailStyle(ensureHttpsUrl(record.originalImageUrl)) || ''}
                          alt="原图"
                          className="w-full h-full object-cover"
                        />
                      </div>
                    )}
                  </div>
                  <div className="p-2">
                    <p className="text-xs text-gray-600 truncate">{record.prompt || '局部改图'}</p>
                    <div className="flex items-center justify-between mt-1 text-xs text-gray-400">
                      <div className="flex items-center gap-1">
                        <ClockCircleOutlined className="text-xs" />
                        <span>{formatDate(record.createTime)}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        {record.status === 'pending' ? (
                          <span className="text-gray-500">{getPendingElapsed(record.createTime)}</span>
                        ) : (
                          formatDuration(record.duration) && (
                            <span className="text-gray-500">{formatDuration(record.duration)}</span>
                          )
                        )}
                        <span className={`px-2 py-0.5 rounded ${
                          record.status === 'done' ? 'bg-green-500 text-white' :
                          record.status === 'pending' ? 'bg-blue-500 text-white' :
                          'bg-red-500 text-white'
                        }`}>
                          {record.status === 'done' ? '完成' : record.status === 'pending' ? '处理中' : '失败'}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            {historyTotal > 12 && (
              <div className="flex justify-center mt-4">
                <Pagination
                  current={historyPage}
                  total={historyTotal}
                  pageSize={12}
                  onChange={(page) => loadHistory(page)}
                  showSizeChanger={false}
                />
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* 历史详情弹窗 */}
      <Modal
        title="生成详情"
        open={historyDetailModalVisible}
        onCancel={() => setHistoryDetailModalVisible(false)}
        footer={null}
        width={600}
      >
        {selectedHistory && (
          <div>
            {selectedHistory.resultImageUrl && (
              <div className="relative mb-4 flex justify-center">
                <Image
                  src={ensureHttpsUrl(selectedHistory.resultImageUrl) || ''}
                  alt="生成结果"
                  className="rounded-lg"
                  style={{ maxHeight: 400, objectFit: 'contain' }}
                  preview={{
                    mask: <div className="text-white">点击预览大图</div>,
                  }}
                />
                {selectedHistory.originalImageUrl && (
                  <div className="absolute bottom-4 right-4 w-24 h-24 rounded-lg border-2 border-white shadow-lg overflow-hidden">
                    <Image
                      src={ensureHttpsUrl(selectedHistory.originalImageUrl) || ''}
                      alt="原图"
                      className="w-full h-full object-cover"
                      preview={{
                        mask: <div className="text-white text-xs">预览</div>,
                      }}
                    />
                  </div>
                )}
              </div>
            )}
            <div className="flex items-center gap-4 mb-4 text-xs text-gray-500 flex-wrap">
              <span>提示词: {selectedHistory.prompt || '局部改图'}</span>
              {formatDuration(selectedHistory.duration) && (
                <span>耗时: {formatDuration(selectedHistory.duration)}</span>
              )}
              <span>时间: {formatDate(selectedHistory.createTime)}</span>
            </div>
            <button
              onClick={() => {
                if (selectedHistory.originalImageUrl) {
                  setOriginalImage(ensureHttpsUrl(selectedHistory.originalImageUrl));
                  setOriginalImageUrl(ensureHttpsUrl(selectedHistory.originalImageUrl));
                  setEditedImage(ensureHttpsUrl(selectedHistory.resultImageUrl));
                  setSliderPosition(50);
                }
                setHistoryDetailModalVisible(false);
                setHistoryModalVisible(false);
              }}
              className="w-full py-2.5 bg-gradient-to-r from-amber-500 to-orange-600 text-white rounded-lg font-medium hover:shadow-lg transition-all"
            >
              查看此记录
            </button>
          </div>
        )}
      </Modal>

      {/* 登录弹窗 */}
      <AuthModal
        isOpen={showAuthModal}
        onClose={() => setShowAuthModal(false)}
      />
    </div>
  );
}