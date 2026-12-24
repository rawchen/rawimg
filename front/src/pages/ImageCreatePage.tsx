import React, { useState, useRef, useCallback, useEffect, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import {
  message,
  Spin,
  Modal,
  Image,
  Pagination,
  Empty,
  InputNumber,
} from "antd";
import {
  DownloadOutlined,
  PlusOutlined,
  CloseOutlined,
  BulbOutlined,
  HistoryOutlined,
  ClockCircleOutlined,
  LoadingOutlined,
  ClearOutlined,
  AppstoreOutlined,
  PictureOutlined,
} from "@ant-design/icons";
import {
  imageCreateApi,
  ossApi,
  ImageTaskRecord,
  modelPriceApi,
  balanceApi,
  BalanceStats,
  ImageModelCatalogItem,
} from "@/api";
import previewImage from "@/assets/image-create/preview_image.jpg";
import rmbCircle from "@/assets/media/rmb-circle.svg";
import { addOssThumbnailStyle, removeOssProcessStyle, parseAspectRatio } from "@/lib/utils";
import { useAuth } from "@/context/AuthContext";
import { AuthModal } from "@/components/auth/AuthModal";
import { PublishGalleryModal } from "@/components/gallery/PublishGalleryModal";
import useFancybox from "@/hooks/useFancybox";
import { Fancybox } from "@fancyapps/ui";
import "@fancyapps/ui/dist/fancybox/fancybox.css";

// 页面标题闪烁 hook
function useTitleFlash() {
  const flashRef = useRef<number | null>(null);
  const originalTitle = useRef<string>(document.title);
  const isFlashing = useRef(false);

  const startFlash = useCallback((status: "done" | "error" = "done") => {
    // 如果页面有焦点，不需要闪烁
    if (document.hasFocus()) {
      return;
    }
    if (isFlashing.current) return;
    isFlashing.current = true;
    originalTitle.current = document.title;

    const successText = "✅";
    const errorText = "❌";
    let showIcon = false;
    const flash = () => {
      if (!isFlashing.current) return;
      document.title = showIcon
        ? status === "done"
          ? successText
          : errorText
        : "生图";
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

  // 页面获得焦点或变为可见时停止闪烁
  useEffect(() => {
    const handleFocus = () => stopFlash();
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        stopFlash();
      }
    };
    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      stopFlash();
    };
  }, [stopFlash]);

  return { startFlash };
}

// 图片尺寸选项
const sizeOptions = [
  {
    value: "1024x1024",
    label: "1:1",
    desc: "正方形",
    displayWidth: 16,
    displayHeight: 16,
  },
  {
    value: "1536x1024",
    label: "3:2",
    desc: "横屏",
    displayWidth: 18,
    displayHeight: 12,
  },
  {
    value: "1024x1536",
    label: "2:3",
    desc: "竖屏",
    displayWidth: 12,
    displayHeight: 18,
  },
  {
    value: "1536x864",
    label: "16:9",
    desc: "横屏",
    displayWidth: 20,
    displayHeight: 11,
  },
  {
    value: "864x1536",
    label: "9:16",
    desc: "竖屏",
    displayWidth: 11,
    displayHeight: 20,
  },
];

// 分辨率选项
const resolutionOptions = [
  { value: "1K", label: "1K" },
  { value: "2K", label: "2K" },
  { value: "4K", label: "4K" },
];

// 根据比例字符串（如 16:9 / 2:3）匹配最接近的尺寸选项
const matchSizeByRatio = (ratio?: string | null): string | null => {
  const parsed = parseAspectRatio(ratio);
  if (!parsed) return null;
  let matched: string | null = null;
  let minDiff = Infinity;
  for (const option of sizeOptions) {
    const [width, height] = option.value.split("x").map(Number);
    if (!width || !height) continue;
    const diff = Math.abs(width / height - parsed);
    if (diff < minDiff) {
      minDiff = diff;
      matched = option.value;
    }
  }
  return matched;
};

// 判断比例是否支持高清分辨率切换
const isHdSupported = (size: string) => {
  return size === "1536x864" || size === "864x1536";
};

// 判断比例是否显示分辨率切换组件（所有比例都显示）
const shouldShowResolutionToggle = () => true;

// 根据比例和分辨率计算实际size
const getActualSize = (baseSize: string, resolution: string) => {
  if (!isHdSupported(baseSize)) return baseSize;

  const isLandscape = baseSize === "1536x864";

  switch (resolution) {
    case "1K":
      return baseSize;
    case "2K":
      return isLandscape ? "2560x1440" : "1440x2560";
    case "4K":
      return isLandscape ? "3840x2160" : "2160x3840";
    default:
      return baseSize;
  }
};

// 反推实际尺寸对应的 base size 和 resolution（与 getActualSize 映射保持一致）
const reverseActualSize = (
  actualSize: string,
): { baseSize: string; resolution: string } => {
  const reverseMap: Record<string, { baseSize: string; resolution: string }> = {
    "1024x1024": { baseSize: "1024x1024", resolution: "1K" },
    "1536x1024": { baseSize: "1536x1024", resolution: "1K" },
    "1024x1536": { baseSize: "1024x1536", resolution: "1K" },
    "1536x864": { baseSize: "1536x864", resolution: "1K" },
    "864x1536": { baseSize: "864x1536", resolution: "1K" },
    "2560x1440": { baseSize: "1536x864", resolution: "2K" },
    "1440x2560": { baseSize: "864x1536", resolution: "2K" },
    "3840x2160": { baseSize: "1536x864", resolution: "4K" },
    "2160x3840": { baseSize: "864x1536", resolution: "4K" },
    // 兼容历史记录中的旧尺寸（16:9 / 9:16）
    "1920x1080": { baseSize: "1536x864", resolution: "1K" },
    "1080x1920": { baseSize: "864x1536", resolution: "1K" },
  };
  return reverseMap[actualSize] || { baseSize: "1536x864", resolution: "1K" };
};

// 模型代码转显示名
const getModelDisplayName = (model: string | null | undefined): string => {
  if (!model) return "-";
  const m = model.toLowerCase();
  if (m.includes("gemini")) return "Nano";
  return "GPT";
};

// 去掉模型代码中的分辨率后缀，得到基础模型代码
const stripResolutionSuffix = (model: string): string =>
  model.replace(/-(2k|4k)$/i, "");

// 判断是否为 Nano（Google）系列模型
const isNanoModelCode = (model: string): boolean => {
  const m = model.toLowerCase();
  return m.includes("gemini") || m.includes("nano");
};

// 根据模型和分辨率获取价格模型代码
// 说明：正常情况下价格来自后台模型目录（modelPriceApi.getCatalog），
// 此方法仅作为模型目录不可用时的兜底查询，规则与后端保持一致
const getEffectiveModelCode = (model: string, resolution: string): string => {
  // Nano 家族高分辨率统一走 preview 系列价格点
  if (isNanoModelCode(model)) {
    switch (resolution) {
      case "2K":
        return "gemini-3.1-flash-image-preview-2k";
      case "4K":
        return "gemini-3.1-flash-image-preview-4k";
      default:
        return model;
    }
  }

  // GPT 家族按分辨率后缀区分价格点
  switch (resolution) {
    case "2K":
      return `${model}-2k`;
    case "4K":
      return `${model}-4k`;
    default:
      return model;
  }
};

interface InspirationTemplate {
  id: number;
  title: string;
  prompt: string;
  category: string;
  imageUrl: string | null;
  sortOrder: number;
  attachExampleImage?: number;
  requireUserPhoto?: number;
}

export function ImageCreatePage() {
  const { startFlash } = useTitleFlash();
  const { isAuthenticated } = useAuth();
  const [prompt, setPrompt] = useState("");
  const [uploadedImages, setUploadedImages] = useState<string[]>([]); // 本地预览图
  const [uploadedOssUrls, setUploadedOssUrls] = useState<string[]>([]); // OSS URL
  const [uploadingIndex, setUploadingIndex] = useState<number | null>(null); // 正在上传的图片索引
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null); // 正在拖拽的图片索引
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null); // 拖拽悬停的目标索引
  const [selectedSize, setSelectedSize] = useState("1536x864");
  const [selectedResolution, setSelectedResolution] = useState("1K"); // 分辨率选择
  const [selectedModel, setSelectedModel] = useState("gpt-image-2"); // 模型选择
  const [generateCount, setGenerateCount] = useState(1); // 生成数量，默认为1
  const [createdImage, setCreatedImage] = useState<string | null>(null);
  const [currentTaskId, setCurrentTaskId] = useState<string | null>(null); // 当前生成任务ID（发布图集用）
  const [publishModalVisible, setPublishModalVisible] = useState(false);
  const [publishTarget, setPublishTarget] = useState<{
    taskId?: string | null;
    prompt?: string | null;
    imageUrls?: string[];
  }>({});
  const [loading, setLoading] = useState(false);
  const [taskSubmitTime, setTaskSubmitTime] = useState<number | null>(null); // 任务提交时间戳
  const [currentElapsed, setCurrentElapsed] = useState<number>(0); // 当前耗时（秒）
  const [templates, setTemplates] = useState<InspirationTemplate[]>([]);
  const [templateTotal, setTemplateTotal] = useState(0);
  const [templatePage, setTemplatePage] = useState(1);
  const [categories, setCategories] = useState<string[]>([]);
  const [selectedCategory, setSelectedCategory] = useState("全部");
  const [templateModalVisible, setTemplateModalVisible] = useState(false);
  const [loadingTemplates, setLoadingTemplates] = useState(false);
  const [randomTemplates, setRandomTemplates] = useState<InspirationTemplate[]>(
    [],
  );
  const [selectedInspiration, setSelectedInspiration] =
    useState<InspirationTemplate | null>(null);
  const [currentInspiration, setCurrentInspiration] =
    useState<InspirationTemplate | null>(null);
  const [inspirationModalVisible, setInspirationModalVisible] = useState(false);
  const [hoveredTemplate, setHoveredTemplate] =
    useState<InspirationTemplate | null>(null);
  const [hoverPreviewVisible, setHoverPreviewVisible] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  // 生成历史相关状态
  const [historyModalVisible, setHistoryModalVisible] = useState(false);
  const [historyRecords, setHistoryRecords] = useState<ImageTaskRecord[]>([]);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [selectedHistory, setSelectedHistory] =
    useState<ImageTaskRecord | null>(null);
  const [historyDetailModalVisible, setHistoryDetailModalVisible] =
    useState(false);
  // 实时更新pending任务耗时
  const [, setHistoryUpdateTick] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const promptTextareaRef = useRef<HTMLTextAreaElement>(null);
  const animationRef = useRef<number | null>(null);
  const positionRef = useRef(0);
  const [fancyboxRef] = useFancybox();

  // URL 参数预填（图集弹窗「使用提示词」跳转时携带 prompt / ratio）
  const [searchParams] = useSearchParams();
  const prefillAppliedRef = useRef(false);
  useEffect(() => {
    if (prefillAppliedRef.current) return;
    const promptParam = searchParams.get("prompt");
    const ratioParam = searchParams.get("ratio");
    if (!promptParam && !ratioParam) return;
    prefillAppliedRef.current = true;
    if (promptParam) {
      setPrompt(promptParam);
    }
    if (ratioParam) {
      const matchedSize = matchSizeByRatio(ratioParam);
      if (matchedSize) {
        setSelectedSize(matchedSize);
        // 切换到不支持高清的尺寸时，分辨率保持 1K
        if (!isHdSupported(matchedSize)) {
          setSelectedResolution("1K");
        }
      }
    }
  }, [searchParams]);

  // 价格和余额相关状态
  const [modelPrice, setModelPrice] = useState<number>(0);
  const [balanceStats, setBalanceStats] = useState<BalanceStats | null>(null);
  // 可用模型目录（实时来自后台价格配置）与下拉展开状态
  const [modelCatalog, setModelCatalog] = useState<ImageModelCatalogItem[]>([]);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  // 下拉菜单关闭延时，避免鼠标快速移动时菜单闪退
  const modelMenuCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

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

  // 当前模型所属家族（GPT / Nano）
  const currentFamily: "gpt" | "nano" = useMemo(() => {
    const item = modelCatalog.find((i) => i.modelCode === selectedModel);
    if (item) {
      return item.family;
    }
    return isNanoModelCode(selectedModel) ? "nano" : "gpt";
  }, [modelCatalog, selectedModel]);

  // 当前家族下可选择的模型列表
  const familyModels = useMemo(
    () => modelCatalog.filter((item) => item.family === currentFamily),
    [modelCatalog, currentFamily],
  );

  // 当前模型 + 当前分辨率对应的价格档位
  const currentOption = useMemo(() => {
    const item = modelCatalog.find((i) => i.modelCode === selectedModel);
    if (!item) {
      return undefined;
    }
    return item.options.find((o) => o.resolution === selectedResolution);
  }, [modelCatalog, selectedModel, selectedResolution]);

  // 加载模型价格和余额
  useEffect(() => {
    const loadData = async () => {
      try {
        // 价格优先取模型目录（后台实时配置），目录缺失时回退到价格查询接口
        if (currentOption) {
          setModelPrice(currentOption.price);
        } else {
          const effectiveModel = getEffectiveModelCode(
            selectedModel,
            selectedResolution,
          );
          const priceRes = await modelPriceApi.getPrice(effectiveModel);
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
        console.error("Failed to load price or balance:", error);
      }
    };
    loadData();
  }, [selectedModel, selectedResolution, isAuthenticated, currentOption]);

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
          const family = isNanoModelCode(current) ? "nano" : "gpt";
          const fallback = list.find((item) => item.family === family);
          return fallback ? fallback.modelCode : current;
        });
      } catch (error) {
        console.error("Failed to load model catalog:", error);
      }
    };
    loadCatalog();
  }, []);

  // 切换 GPT / Nano 家族（自动选中该家族下第一个可用模型）
  const handleToggleModelFamily = () => {
    if (loading) return;
    const targetFamily: "gpt" | "nano" = currentFamily === "gpt" ? "nano" : "gpt";
    const candidates = modelCatalog.filter((item) => item.family === targetFamily);
    if (candidates.length > 0) {
      const matched =
        candidates.find((item) =>
          item.options.some((o) => o.resolution === selectedResolution),
        ) || candidates[0];
      setSelectedModel(matched.modelCode);
      return;
    }
    // 模型目录为空时的兜底
    setSelectedModel(
      targetFamily === "gpt" ? "gpt-image-2" : "gemini-2.5-flash-image",
    );
  };

  // 加载随机模板（灵感示例滚动）
  useEffect(() => {
    const loadRandomTemplates = async () => {
      try {
        const data = await imageCreateApi.getRandomTemplates(10);
        setRandomTemplates(data);
      } catch (error) {
        console.error("Failed to load random templates:", error);
      }
    };
    loadRandomTemplates();
  }, []);

  // 滚动动画
  useEffect(() => {
    if (isPaused || randomTemplates.length === 0) return;

    const scroll = () => {
      if (scrollRef.current) {
        positionRef.current += 0.2;
        // 当滚动完一组后重置
        const maxScroll = scrollRef.current.scrollWidth / 2;
        if (positionRef.current >= maxScroll) {
          positionRef.current = 0;
        }
        scrollRef.current.scrollLeft = positionRef.current;
      }
      animationRef.current = requestAnimationFrame(scroll);
    };

    animationRef.current = requestAnimationFrame(scroll);

    return () => {
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
      }
    };
  }, [isPaused, randomTemplates.length]);

  // 实时更新任务耗时（每秒更新）
  useEffect(() => {
    if (!loading || !taskSubmitTime) return;

    const interval = setInterval(() => {
      setCurrentElapsed(Math.floor((Date.now() - taskSubmitTime) / 1000));
    }, 1000);

    return () => clearInterval(interval);
  }, [loading, taskSubmitTime]);

  // 实时更新历史记录中pending任务的耗时显示
  useEffect(() => {
    const hasPending = historyRecords.some((r) => r.status === "pending");
    if (!hasPending) return;

    const interval = setInterval(() => {
      setHistoryUpdateTick((t) => t + 1); // 触发重新渲染
    }, 1000);

    return () => clearInterval(interval);
  }, [historyRecords]);

  // 加载模板
  const loadTemplates = useCallback(
    async (page = 1) => {
      setLoadingTemplates(true);
      try {
        const [templatesData, categoriesData] = await Promise.all([
          imageCreateApi.getTemplates(
            selectedCategory === "全部" ? undefined : selectedCategory,
            page,
            12,
          ),
          imageCreateApi.getCategories(),
        ]);
        setTemplates(templatesData?.records || []);
        setTemplateTotal(templatesData?.total || 0);
        setTemplatePage(templatesData?.current || 1);
        setCategories(["全部", ...(categoriesData || [])]);
      } catch (error: any) {
        console.error("Failed to load templates:", error);
      } finally {
        setLoadingTemplates(false);
      }
    },
    [selectedCategory],
  );

  // 分类切换时重新加载第一页模板
  useEffect(() => {
    if (templateModalVisible) {
      loadTemplates(1);
    }
  }, [selectedCategory, templateModalVisible, loadTemplates]);

  // 打开模板弹窗
  const handleOpenTemplates = () => {
    if (!isAuthenticated) {
      setShowAuthModal(true);
      return;
    }
    setTemplateModalVisible(true);
    loadTemplates();
  };

  // 处理文件上传 - 通过STS直接上传到OSS
  const handleFileSelect = useCallback(
    async (files: FileList | null) => {
      if (!files) return;

      // 未登录时弹出登录框
      if (!isAuthenticated) {
        setShowAuthModal(true);
        return;
      }

      const fileArray = Array.from(files);
      // 锁定基准长度，确保按用户选择的顺序展示（避免 FileReader 异步回调导致顺序错乱）
      const baseLength = uploadedImages.length;
      if (baseLength + fileArray.length > 5) {
        message.warning("最多上传5张图片");
        return;
      }

      // 预填充空位，确保后续可以按确定下标写入，避免异步竞态
      setUploadedImages((prev) => [
        ...prev,
        ...new Array(fileArray.length).fill(""),
      ]);
      setUploadedOssUrls((prev) => [
        ...prev,
        ...new Array(fileArray.length).fill(""),
      ]);

      // 获取STS Token
      let stsToken;
      try {
        stsToken = await ossApi.getStsToken();
      } catch (error) {
        message.error("获取上传凭证失败");
        // 清理预填充的空位
        setUploadedImages((prev) => prev.slice(0, baseLength));
        setUploadedOssUrls((prev) => prev.slice(0, baseLength));
        return;
      }

      // 动态加载 ali-oss
      const OSS = (await import("ali-oss")).default;

      // 上传 client：使用 OSS 标准 endpoint 直接上传（不走 customDomain，避免上传失败）
      const ossClient = new OSS({
        region: stsToken.region,
        accessKeyId: stsToken.accessKeyId,
        accessKeySecret: stsToken.accessKeySecret,
        stsToken: stsToken.securityToken,
        bucket: stsToken.bucketName,
      });

      // 从 customDomain 中提取 CDN 域名（路径最后一段），用于拼接干净的预览 URL。
      //   "cdn.rawchen.com"                           → "cdn.rawchen.com"
      //   "https://cdn.rawchen.com"                   → "cdn.rawchen.com"
      //   "https://img.rawchen.com/cdn.rawchen.com"   → "cdn.rawchen.com"
      const rawCustomDomain = stsToken.customDomain || "";
      const cdnDomain = rawCustomDomain
        .replace(/^https?:\/\//, "")
        .split("/")
        .pop() || "";

      // 逐个上传文件
      for (let i = 0; i < fileArray.length; i++) {
        const file = fileArray[i];
        // 按进入函数时的基准长度 + 当前循环下标，写入到固定位置，保持选择顺序
        const targetIndex = baseLength + i;

        if (!file.type.startsWith("image/")) {
          message.error(`${file.name} 不是图片文件`);
          // 清理该空位
          setUploadedImages((prev) =>
            prev.filter((_, idx) => idx !== targetIndex),
          );
          setUploadedOssUrls((prev) =>
            prev.filter((_, idx) => idx !== targetIndex),
          );
          continue;
        }

        setUploadingIndex(targetIndex);

        // 本地预览
        const reader = new FileReader();
        reader.onload = async (e) => {
          const localUrl = e.target?.result as string;
          // 按固定下标写入，保证多文件并发上传时顺序与选择时一致
          setUploadedImages((prev) => {
            const newArr = [...prev];
            newArr[targetIndex] = localUrl;
            return newArr;
          });

          // 上传到OSS
          try {
            const ext = file.name.split(".").pop() || "jpg";
            const fileName = `${stsToken.uploadFolder}/reference/${Date.now()}_${Math.random().toString(36).substr(2, 9)}.${ext}`;
            const result = await ossClient.put(fileName, file);

            // 生成干净的预览 URL（bucket 公开可读，无需签名）
            const ossUrl = `https://${cdnDomain}/${result.name}`;

            setUploadedOssUrls((prev) => {
              const newArr = [...prev];
              newArr[targetIndex] = ossUrl;
              return newArr;
            });
          } catch (error) {
            message.error(`${file.name} 上传失败`);
            // 移除失败的预览图与占位
            setUploadedImages((prev) =>
              prev.filter((_, idx) => idx !== targetIndex),
            );
            setUploadedOssUrls((prev) =>
              prev.filter((_, idx) => idx !== targetIndex),
            );
          } finally {
            // 仅在最后一项完成时清空 uploadingIndex
            if (targetIndex === baseLength + fileArray.length - 1) {
              setUploadingIndex(null);
            }
          }
        };
        reader.readAsDataURL(file);
      }
    },
    [uploadedImages.length, isAuthenticated],
  );

  // 移除图片
  const handleRemoveImage = (index: number) => {
    setUploadedImages((prev) => prev.filter((_, i) => i !== index));
    setUploadedOssUrls((prev) => prev.filter((_, i) => i !== index));
  };

  // 拖拽换位相关 ref（用于节流，避免 dragOver 高频触发导致闪烁）
  const dragOverTimeoutRef = useRef<number | null>(null);
  const pendingDragOverIndexRef = useRef<number | null>(null);
  // 参考图列表容器 ref，用于基于鼠标坐标判断目标 index
  const uploadedImagesContainerRef = useRef<HTMLDivElement | null>(null);

  // 拖拽换位 - drag start
  const handleDragStart = (index: number) => (e: React.DragEvent) => {
    if (uploadingIndex === index) {
      e.preventDefault();
      return;
    }
    setDraggedIndex(index);
    e.dataTransfer.effectAllowed = "move";
    // 必须设置 data 才能在某些浏览器(Firefox)正常触发 drop
    e.dataTransfer.setData("text/plain", String(index));
  };

  // 容器层 drag over（基于鼠标 X 坐标找最近图片卡，避免子元素边界抖动闪烁）
  // 设计要点：
  // 1. 只在外层 flex 容器监听 dragOver，子元素不监听——避免鼠标在两个子元素之间
  //    抖动时 dragOverIndex 频繁切换。
  // 2. 用鼠标 clientX 找最近的卡片中心作为目标 index——抖动只要不跨越卡片中心，
  //    目标 index 就稳定。
  // 3. 80ms 节流——避免高频触发 React 重渲染。
  // 4. 添加按钮区域（外层容器中非图片卡的部分）不更新 dragOverIndex，
  //    防止"原位 ↔ 换位"闪烁。
  const handleContainerDragOver = (e: React.DragEvent) => {
    if (draggedIndex === null) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";

    const container = uploadedImagesContainerRef.current;
    if (!container) return;

    // 找出容器内所有参考图卡片
    const cards = Array.from(
      container.querySelectorAll<HTMLElement>("[data-ref-image-card]"),
    );
    if (cards.length === 0) return;

    // 用鼠标 clientX 找最近的卡片（基于视觉位置 visualOrder 而非真实 data-index）
    let nearestVisualOrder = -1;
    let nearestDist = Infinity;
    cards.forEach((card) => {
      const rect = card.getBoundingClientRect();
      const cardCenterX = rect.left + rect.width / 2;
      const dist = Math.abs(e.clientX - cardCenterX);
      if (dist < nearestDist) {
        nearestDist = dist;
        nearestVisualOrder = Number(card.dataset.visualOrder ?? -1);
      }
    });

    if (nearestVisualOrder < 0) return;
    // 与拖拽元素自身的视觉位置相同时跳过（避免自己 trigger 自己）
    if (nearestVisualOrder === draggedIndex) return;

    // 节流更新到 state（dragOverIndex 是视觉位置，对应 visualOrder 计算）
    pendingDragOverIndexRef.current = nearestVisualOrder;
    if (dragOverTimeoutRef.current !== null) return;
    dragOverTimeoutRef.current = window.setTimeout(() => {
      if (pendingDragOverIndexRef.current !== null) {
        setDragOverIndex(pendingDragOverIndexRef.current);
      }
      dragOverTimeoutRef.current = null;
    }, 80);
  };

  // 容器层 drop（基于鼠标 X 坐标找最近卡片的视觉位置作为目标索引）
  // 关键设计：用视觉位置 (visualOrder) 作为目标索引，而非真实 data-index。
  // 原因：拖拽中 visualOrder 让被拖拽元素显示在目标位置，
  //       用户在视觉上"目标位置"释放鼠标时，data-index 找到的会是拖拽元素自身（fromIndex），
  //       导致 nearestIndex === fromIndex 直接 return，看起来"位置没变动"。
  //       用视觉位置可以正确反映用户意图："拖到视觉位置 X = drop 后数组索引 X"。
  const handleContainerDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const fromIndex = draggedIndex;
    if (fromIndex === null) return;

    // 清理节流
    if (dragOverTimeoutRef.current !== null) {
      window.clearTimeout(dragOverTimeoutRef.current);
      dragOverTimeoutRef.current = null;
    }
    pendingDragOverIndexRef.current = null;
    setDraggedIndex(null);
    setDragOverIndex(null);

    const container = uploadedImagesContainerRef.current;
    if (!container) return;
    const cards = Array.from(
      container.querySelectorAll<HTMLElement>("[data-ref-image-card]"),
    );
    if (cards.length === 0) return;

    let nearestVisualOrder = -1;
    let nearestDist = Infinity;
    cards.forEach((card) => {
      const rect = card.getBoundingClientRect();
      const cardCenterX = rect.left + rect.width / 2;
      const dist = Math.abs(e.clientX - cardCenterX);
      if (dist < nearestDist) {
        nearestDist = dist;
        nearestVisualOrder = Number(card.dataset.visualOrder ?? -1);
      }
    });

    if (nearestVisualOrder < 0) return;
    // nearestVisualOrder 等于拖拽元素自身的视觉位置 = 拖回原位置 = noop
    // 拖拽开始时 visualOrder = 真实 index（未拖拽时 visualOrder 等于 index）
    if (nearestVisualOrder === fromIndex) return;

    // 同步重排 uploadedImages 与 uploadedOssUrls
    setUploadedImages((prev) => {
      if (fromIndex < 0 || fromIndex >= prev.length) return prev;
      const filtered = prev.filter((_, idx) => idx !== fromIndex);
      const item = prev[fromIndex];
      filtered.splice(nearestVisualOrder, 0, item);
      return filtered;
    });
    setUploadedOssUrls((prev) => {
      if (fromIndex < 0 || fromIndex >= prev.length) return prev;
      const filtered = prev.filter((_, idx) => idx !== fromIndex);
      const item = prev[fromIndex];
      filtered.splice(nearestVisualOrder, 0, item);
      return filtered;
    });
  };

  // 拖拽换位 - drag end（兜底清理）
  const handleDragEnd = () => {
    if (dragOverTimeoutRef.current !== null) {
      window.clearTimeout(dragOverTimeoutRef.current);
      dragOverTimeoutRef.current = null;
    }
    pendingDragOverIndexRef.current = null;
    setDraggedIndex(null);
    setDragOverIndex(null);
  };

  // 提交创作
  const handleSubmit = async () => {
    // 未登录时弹出登录框
    if (!isAuthenticated) {
      setShowAuthModal(true);
      return;
    }

    if (!prompt.trim()) {
      message.warning("请输入描述内容");
      return;
    }

    // 检测是否存在未替换的模板变量 {{xxx}}
    const templateVarRegex = /\{\{[^}]+\}\}/g;
    const match = templateVarRegex.exec(prompt);
    if (match) {
      const varText = match[0]; // 如 {{xxx}}
      const varIndex = match.index; // 变量在文本中的位置

      // 显示提示，提取变量名（去掉{{和}}）
      const varName = varText.slice(2, -2);
      message.warning(`请替换模板变量：{{${varName}}}`);

      const textarea = promptTextareaRef.current;
      if (textarea) {
        // 滚动页面到textarea
        textarea.scrollIntoView({ behavior: "smooth", block: "center" });
        textarea.focus();

        // 设置选中
        textarea.selectionStart = varIndex;
        textarea.selectionEnd = varIndex + varText.length;

        // 使用 scrollHeight 比例计算
        requestAnimationFrame(() => {
          // 计算变量之前文本的比例
          const ratio = varIndex / prompt.length;
          // 滚动到对应比例位置，减去一些偏移让变量显示在可见区域
          const targetScroll = Math.max(
            0,
            ratio * textarea.scrollHeight - textarea.clientHeight * 0.3,
          );
          textarea.scrollTop = targetScroll;
        });
      }
      return;
    }

    // 校验当前模型在所选分辨率下是否已配置价格
    if (modelCatalog.length > 0 && !currentOption) {
      message.warning("该模型在当前分辨率下未配置价格，请切换模型或分辨率");
      return;
    }

    setLoading(true);
    setTaskSubmitTime(Date.now()); // 记录任务提交时间
    setCurrentElapsed(0); // 重置耗时计数
    try {
      // 构建参考图URL JSON数组
      const referenceUrls =
        uploadedOssUrls.length > 0
          ? JSON.stringify(uploadedOssUrls)
          : undefined;

      // 使用异步接口（只传递URL，不传递文件）
      const actualSize = getActualSize(selectedSize, selectedResolution);
      // 始终传递当前选中的模型（后端按数据库配置解析价格、上游模型与密钥通道）
      const effectiveModel = selectedModel || undefined;
      const { taskId } = await imageCreateApi.createImageAsyncWithUrls(
        referenceUrls,
        prompt,
        actualSize,
        effectiveModel,
        generateCount,
      );
      setCurrentTaskId(taskId);
      message.info("任务已提交，可稍后在生成历史查看");

      // 轮询任务结果
      const pollInterval = 5000; // 5秒轮询一次
      const maxPolls = 360; // 最多轮询360次（30分钟）
      let pollCount = 0;

      const poll = async () => {
        try {
          const result = await imageCreateApi.getTaskResult(taskId);

          if (result.status === "done") {
            setCreatedImage(result.imageUrl || null);
            message.success("图像创作成功");
            setLoading(false);
            setTaskSubmitTime(null);
            startFlash("done"); // 开始标题闪烁（成功）
            return;
          } else if (result.status === "error") {
            message.error(result.msg || "图像创作失败");
            setLoading(false);
            setTaskSubmitTime(null);
            startFlash("error"); // 开始标题闪烁（失败）
            return;
          } else if (result.status === "not_found") {
            message.error("任务不存在或已过期");
            setLoading(false);
            setTaskSubmitTime(null);
            return;
          }

          // status === 'pending'，继续轮询
          pollCount++;
          if (pollCount < maxPolls) {
            setTimeout(poll, pollInterval);
          } else {
            message.error("任务处理超时，请稍后重试");
            setLoading(false);
            setTaskSubmitTime(null);
          }
        } catch (error: any) {
          message.error(error.message || "查询任务状态失败");
          setLoading(false);
          setTaskSubmitTime(null);
        }
      };

      // 开始轮询
      setTimeout(poll, 2000); // 2秒后开始第一次轮询
    } catch (error: any) {
      message.error(error.message || "图像创作失败");
      setLoading(false);
      setTaskSubmitTime(null);
    }
  };

  // 下载图片（支持多张）
  const handleDownload = async () => {
    if (!createdImage) return;

    // 拆分多张图片URL
    const imageUrls = createdImage.split(",").map((u) => u.trim()).filter(Boolean);
    if (imageUrls.length === 0) return;

    const now = new Date();
    const baseName = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}${String(now.getHours()).padStart(2, "0")}${String(now.getMinutes()).padStart(2, "0")}${String(now.getSeconds()).padStart(2, "0")}_${String(Math.floor(Math.random() * 100)).padStart(2, "0")}`;

    const downloadSingle = async (url: string, fileName: string) => {
      const response = await fetch(url, {
        mode: "cors",
        cache: "reload",
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }
      const blob = await response.blob();
      const blobUrl = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = fileName;
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        document.body.removeChild(a);
        window.URL.revokeObjectURL(blobUrl);
      }, 100);
    };

    try {
      for (let i = 0; i < imageUrls.length; i++) {
        const fileName = imageUrls.length === 1
          ? `${baseName}.jpg`
          : `${baseName}_${i + 1}.jpg`;
        console.log(`Downloading image ${i + 1}/${imageUrls.length}:`, imageUrls[i]);
        await downloadSingle(imageUrls[i], fileName);
        // 多张图之间间隔一下，避免浏览器拦截
        if (i < imageUrls.length - 1) {
          await new Promise((r) => setTimeout(r, 300));
        }
      }
    } catch (error) {
      console.error("Download error:", error);
      // 降级方案：在新标签页打开所有图片
      imageUrls.forEach((url) => window.open(url, "_blank"));
      message.info("图片已在新标签页打开，请右键保存");
    }
  };

  // 重置
  const handleReset = () => {
    setPrompt("");
    setUploadedImages([]);
    setUploadedOssUrls([]);
    setCreatedImage(null);
    setCurrentTaskId(null);
    setCurrentInspiration(null);
    setUploadingIndex(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  // 打开发布图集弹窗（未登录时先弹登录框）
  const handleOpenPublish = (target: {
    taskId?: string | null;
    prompt?: string | null;
    imageUrls?: string[];
  }) => {
    if (!isAuthenticated) {
      setShowAuthModal(true);
      return;
    }
    setPublishTarget(target);
    setPublishModalVisible(true);
  };

  // 将结果图片URL拆分为数组
  const splitImageUrls = (urlString?: string | null): string[] => {
    if (!urlString) return [];
    return urlString
      .split(",")
      .map((u) => u.trim())
      .filter(Boolean);
  };

  // 选择模板
  const handleSelectTemplate = (template: InspirationTemplate) => {
    setPrompt(template.prompt);
    setTemplateModalVisible(false);
  };

  // 点击灵感示例项
  const handleInspirationClick = (template: InspirationTemplate) => {
    if (!isAuthenticated) {
      setShowAuthModal(true);
      return;
    }
    setSelectedInspiration(template);
    setInspirationModalVisible(true);
  };

  // 使用此灵感
  const handleUseInspiration = (template: InspirationTemplate) => {
    if (!isAuthenticated) {
      setShowAuthModal(true);
      return;
    }
    setPrompt(template.prompt);
    setCurrentInspiration(template);
    // 只有当 attachExampleImage 为 1 且有图片时才添加示例图片URL
    if (template.attachExampleImage === 1 && template.imageUrl) {
      // 清空现有图片，添加示例图片URL
      setUploadedImages([template.imageUrl]);
      setUploadedOssUrls([template.imageUrl]); // 直接使用imageUrl作为OSS URL
    }
    setInspirationModalVisible(false);
    setTemplateModalVisible(false);
  };

  // 确保URL有https前缀
  const ensureHttpsUrl = (url: string | null | undefined): string | null => {
    if (!url) return null;
    if (url.startsWith("http://") || url.startsWith("https://")) return url;
    return "https://" + url;
  };

  // 格式化耗时显示（毫秒）
  const formatDuration = (
    durationMs: number | null | undefined,
  ): string | null => {
    if (!durationMs) return null;
    return formatDurationFromSeconds(durationMs / 1000);
  };

  // 格式化耗时显示（秒）
  const formatDurationFromSeconds = (seconds: number): string => {
    if (seconds < 60) {
      // 60秒内：xs（整数）
      return `${Math.floor(seconds)}s`;
    } else if (seconds < 3600) {
      // 1分钟到60分钟：xmxs
      const minutes = Math.floor(seconds / 60);
      const remainSeconds = Math.floor(seconds % 60);
      return `${minutes}m${remainSeconds}s`;
    } else {
      // 60分钟以外：xhxm
      const hours = Math.floor(seconds / 3600);
      const remainMinutes = Math.floor((seconds % 3600) / 60);
      return `${hours}h${remainMinutes}m`;
    }
  };

  // 计算pending任务的实时耗时
  const getPendingElapsed = (createTime: string): string => {
    const elapsedMs = Date.now() - new Date(createTime).getTime();
    return formatDurationFromSeconds(elapsedMs / 1000);
  };

  // 格式化日期显示
  const formatDate = (dateStr: string | null | undefined): string => {
    if (!dateStr) return "-";
    const date = new Date(dateStr);
    const now = new Date();
    const currentYear = now.getFullYear();
    const dateYear = date.getFullYear();

    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");

    if (dateYear === currentYear) {
      // 当前年份：MM-dd
      return `${month}/${day}`;
    } else {
      // 其他年份：yyyy-MM-dd
      return `${dateYear}/${month}/${day}`;
    }
  };

  // 加载生成历史
  const loadHistory = useCallback(async (page = 1) => {
    setHistoryLoading(true);
    try {
      const result = await imageCreateApi.getHistory(page, 12);
      setHistoryRecords(result.records);
      setHistoryTotal(result.total);
      setHistoryPage(result.current);
    } catch (error) {
      console.error("Failed to load history:", error);
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  // 打开历史弹窗
  const handleOpenHistory = () => {
    if (!isAuthenticated) {
      setShowAuthModal(true);
      return;
    }
    setHistoryModalVisible(true);
    loadHistory(1);
  };

  // 点击历史记录项 - 打开详情Modal
  const handleHistoryClick = (record: ImageTaskRecord) => {
    setSelectedHistory(record);
    setHistoryDetailModalVisible(true);
  };

  // 使用历史记录的提示词
  const handleUseHistoryPrompt = (record: ImageTaskRecord) => {
    if (!isAuthenticated) {
      setShowAuthModal(true);
      return;
    }
    setPrompt(record.prompt);
    setCreatedImage(ensureHttpsUrl(record.resultImageUrl) || null);

    // 反推并应用尺寸 + 分辨率（从历史实际尺寸还原为 baseSize + resolution）
    if (record.size) {
      const { baseSize, resolution } = reverseActualSize(record.size);
      setSelectedSize(baseSize);
      setSelectedResolution(resolution);
    }

    // 应用模型（去除 2K/4K 后缀，匹配模型目录中的基础模型）
    if (record.model) {
      const normalized = stripResolutionSuffix(record.model);
      const matched =
        modelCatalog.find((item) => item.modelCode === normalized) ||
        [...modelCatalog]
          .filter((item) => normalized.startsWith(item.modelCode))
          .sort((a, b) => b.modelCode.length - a.modelCode.length)[0];
      if (matched) {
        setSelectedModel(matched.modelCode);
      } else {
        setSelectedModel(
          isNanoModelCode(record.model)
            ? "gemini-2.5-flash-image"
            : "gpt-image-2",
        );
      }
    }

    // 解析参考图URL并应用为参考图实例
    let refUrls: string[] = [];
    if (record.referenceImageUrls) {
      try {
        const parsed = JSON.parse(record.referenceImageUrls);
        if (Array.isArray(parsed)) {
          refUrls = parsed.filter((url) => typeof url === "string" && url.trim());
        }
      } catch {
        refUrls = [];
      }
    }

    // 将参考图URL转换为HTTPS，并限制最多5张
    const httpsRefUrls = refUrls
      .map((url) => ensureHttpsUrl(url))
      .filter((url): url is string => !!url)
      .slice(0, 5);

    setUploadedImages(httpsRefUrls);
    setUploadedOssUrls(httpsRefUrls);

    setHistoryDetailModalVisible(false);
    setHistoryModalVisible(false);
  };

  // 添加呼吸动画样式
  const breatheStyle = `
    @keyframes breatheAnimation {
      0%, 100% { color: #6b7280; }
      50% { color: #f97316; }
    }
    .breathe-animation {
      animation: breatheAnimation 3s ease-in-out infinite;
    }
    .breathe-animation:hover {
      animation: none;
      color: #f97316;
    }
  `;

  return (
    <>
      <style>{breatheStyle}</style>
      <div className="flex-1 bg-[#F5F7FA]">
        <div className="max-w-7xl mx-auto px-4 py-6 md:py-10">
          {/* 标题区域 */}
          <div className="text-center mb-8 md:mb-10">
            <h1 className="text-2xl md:text-4xl font-bold text-gray-900 mb-3 leading-tight">
              AI 图像创作
            </h1>
            <p className="text-gray-500 text-sm md:text-base max-w-2xl mx-auto">
              输入描述文字或上传参考图，AI 为你创作独一无二的图像
            </p>
          </div>

          <div className="flex flex-col lg:flex-row gap-6 lg:gap-8">
            {/* 左侧结果展示区域 */}
            <div className="lg:w-[56%] order-2 lg:order-1" ref={fancyboxRef}>
              {/* 生成的图片展示 */}
              {(() => {
                // 解析createdImage为图片数组
                const imageUrls = createdImage
                  ? createdImage.split(",").filter((url) => url.trim())
                  : [];
                const hasMultipleImages = imageUrls.length > 1;

                return (
                  <div
                    className={`relative w-full rounded-2xl bg-gray-200 shadow-lg ${hasMultipleImages ? "overflow-visible" : "overflow-hidden"}`}
                    style={{ aspectRatio: "16/9" }}
                  >
                    {hasMultipleImages ? (
                      // 多图重叠效果 - 扑克牌样式
                      <div
                        className="relative w-full h-full cursor-pointer"
                        onClick={(e) => {
                          e.preventDefault();
                          Fancybox.show(
                            imageUrls.map((url, index) => ({
                              src: url.trim(),
                              type: "image" as const,
                              // caption: `创作结果 ${index + 1}`,
                            })),
                            {
                              startIndex: 0,
                              Carousel: {
                                Thumbs: {
                                  type: 'classic' as const,
                                  Carousel: {
                                    vertical: true,
                                    center: (ref: any) => {
                                      return ref.getTotalSlideDim() > ref.getViewportDim();
                                    },
                                  },
                                },
                              },
                            },
                          );
                        }}
                      >
                        {imageUrls.slice(0, Math.min(imageUrls.length, 4)).map((url, index) => (
                          <div
                            key={index}
                            className="absolute transition-transform hover:scale-105"
                            style={{
                              width: "94%",
                              height: "94%",
                              left: `${index * 2}%`,
                              top: `${index * 2}%`,
                              zIndex: imageUrls.length - index,
                            }}
                          >
                            <img
                              src={url.trim()}
                              // alt={`创作结果 ${index + 1}`}
                              className="w-full h-full object-cover rounded-lg shadow-lg"
                            />
                          </div>
                        ))}

                        {/* 图片数量标签 */}
                        <div className="absolute top-3 right-3 bg-black/60 text-white text-xs px-3 py-1.5 rounded-lg z-10 flex items-center gap-1">
                          <AppstoreOutlined />
                          {imageUrls.length} 张图片
                        </div>
                      </div>
                    ) : (
                      // 单图显示
                      <>
                        <Image
                          src={createdImage || previewImage}
                          // alt="创作结果"
                          className="w-full h-full object-contain"
                          rootClassName="w-full h-full"
                          style={{
                            width: "100%",
                            height: "100%",
                            objectFit: "contain",
                          }}
                          preview={{
                            mask: <div className="text-white">点击预览</div>,
                          }}
                        />
                        {/* 示例标签 */}
                        {!createdImage && (
                          <div className="absolute top-3 right-3 bg-orange-500 text-white text-xs px-2 py-1 rounded z-10 pointer-events-none">
                            示例
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })()}

              {/* Loading提示 */}
              {loading && (
                <div className="absolute inset-0 bg-black/40 flex items-center justify-center z-20">
                  <div className="bg-white rounded-xl px-6 py-4 flex flex-col items-center gap-2">
                    <div className="flex items-center gap-2">
                      <Spin size="default" />
                      <span className="text-gray-700">
                        任务已提交，可稍后在生成历史查看{" "}
                        {formatDurationFromSeconds(currentElapsed)}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* 尺寸选择 */}
              {/*<div className="bg-white rounded-xl p-4 shadow-sm">*/}
                <div className="flex flex-wrap items-center gap-2 pt-4">
                  {sizeOptions.map((option) => (
                    <button
                      key={option.value}
                      onClick={() => {
                        setSelectedSize(option.value);
                        // 如果切换到不支持高清的尺寸，重置分辨率为1K
                        if (!isHdSupported(option.value)) {
                          setSelectedResolution("1K");
                        }
                      }}
                      className={`flex items-center gap-2 px-2.5 py-2 rounded-lg border-2 transition-all ${
                        selectedSize === option.value
                          ? "bg-orange-100 border-orange-500 text-orange-600"
                          : "bg-white border-gray-200 text-gray-700 hover:border-orange-300"
                      }`}
                    >
                    <span
                      className={`rounded-sm ${
                        selectedSize === option.value
                          ? "bg-orange-500"
                          : "bg-gray-300"
                      }`}
                      style={{
                        width: option.displayWidth,
                        height: option.displayHeight,
                      }}
                    />
                      <span className="text-sm">{option.label}</span>
                      <span className="text-xs text-gray-800">{option.desc}</span>
                    </button>
                  ))}

                  {/* 分辨率切换 */}
                  {shouldShowResolutionToggle() && (
                    <div
                      className={`relative flex items-center rounded-lg p-1 ml-1 ${
                        isHdSupported(selectedSize) ? "bg-white" : "bg-white"
                      }`}
                    >
                      {/* 滑动指示器 */}
                      <div
                        className={`absolute top-1 bottom-1 rounded transition-all duration-200 ${
                          isHdSupported(selectedSize)
                            ? "bg-orange-500"
                            : "bg-gray-300"
                        }`}
                        style={{
                          width: "calc(33.333% - 4px)",
                          left:
                            selectedResolution === "1K"
                              ? "4px"
                              : selectedResolution === "2K"
                                ? "calc(33.333% + 2px)"
                                : "calc(66.666% + 0px)",
                        }}
                      />
                      {["1K", "2K", "4K"].map((res) => (
                        <button
                          key={res}
                          onClick={() => {
                            if (isHdSupported(selectedSize)) {
                              setSelectedResolution(res);
                            }
                          }}
                          disabled={!isHdSupported(selectedSize)}
                          className={`relative z-10 px-3 py-1 text-xs font-medium transition-colors duration-200 ${
                            isHdSupported(selectedSize)
                              ? selectedResolution === res
                                ? "text-white"
                                : "text-gray-600 hover:text-gray-900"
                              : "text-gray-400 cursor-not-allowed"
                          }`}
                        >
                          {res}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              {/*</div>*/}

              {/* 灵感示例滚动 */}
              <div className="mt-4">
                <div className="flex items-center gap-2 mb-3">
                  <BulbOutlined className="text-orange-500" />
                  <h3 className="text-sm font-medium text-gray-700">灵感示例</h3>
                  <span className="text-xs text-gray-400">
                  点开看看示例prompt，适合直接套用或改写
                </span>
                </div>
                <div className="relative">
                  {/* 左侧阴影 */}
                  <div className="absolute left-0 top-0 bottom-0 w-8 bg-gradient-to-r from-[#F5F7FA] to-transparent z-10 pointer-events-none" />
                  {/* 右侧阴影 */}
                  <div className="absolute right-0 top-0 bottom-0 w-8 bg-gradient-to-l from-[#F5F7FA] to-transparent z-10 pointer-events-none" />
                  <div
                    ref={scrollRef}
                    className="flex gap-3 overflow-hidden"
                    onMouseEnter={() => setIsPaused(true)}
                    onMouseLeave={() => setIsPaused(false)}
                  >
                    {/* 复制两份实现无缝滚动 */}
                    {[...randomTemplates, ...randomTemplates].map(
                      (template, index) => (
                        <div
                          key={`${template.id}-${index}`}
                          onClick={() => handleInspirationClick(template)}
                          onMouseEnter={() => {
                            if (template.imageUrl) {
                              setHoveredTemplate(template);
                              setHoverPreviewVisible(true);
                            }
                          }}
                          onMouseLeave={() => {
                            setHoverPreviewVisible(false);
                            setHoveredTemplate(null);
                          }}
                          className="flex-shrink-0 w-20 rounded-lg overflow-hidden cursor-pointer hover:ring-2 hover:ring-orange-400 transition-all"
                        >
                          <div className="w-20 h-20 relative">
                            {template.imageUrl ? (
                              <img
                                src={template.imageUrl}
                                alt={template.title}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <div className="w-full h-full bg-gradient-to-br from-orange-100 to-orange-200 flex items-center justify-center">
                                <span className="text-2xl">✨</span>
                              </div>
                            )}
                          </div>
                          <div className="h-6 bg-white flex items-center justify-center">
                          <span
                            className="text-xs text-gray-600 truncate px-1"
                            title={template.title}
                          >
                            {template.title}
                          </span>
                          </div>
                        </div>
                      ),
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* 右侧输入区域 */}
            <div className="lg:w-[41%] order-1 lg:order-2 flex flex-col gap-4">


              {/* 描述输入 */}
              <div className="bg-white rounded-xl p-4 shadow-sm">
              <div className="flex items-center justify-between mb-2">
                <h3 className="font-semibold text-gray-900">描述画面</h3>
                <div className="flex items-center gap-3">
                  {/* 操作按钮 */}
                  {/*{createdImage && (*/}
                  {/*  <button*/}
                  {/*    onClick={handleReset}*/}
                  {/*    className="text-sm text-gray-500 hover:text-orange-600 flex items-center gap-1"*/}
                  {/*  >*/}
                  {/*    <ClearOutlined />*/}
                  {/*    清除*/}
                  {/*  </button>*/}
                  {/*)}*/}
                  {createdImage && (
                    <button
                      onClick={handleDownload}
                      className="text-sm breathe-animation transition-transform duration-200 flex items-center gap-1"
                    >
                      <DownloadOutlined />
                      下载图片
                    </button>
                  )}

                  {createdImage && (
                    <button
                      onClick={() =>
                        handleOpenPublish({
                          taskId: currentTaskId,
                          prompt,
                          imageUrls: splitImageUrls(createdImage),
                        })
                      }
                      className="text-sm text-gray-500 hover:text-orange-600 flex items-center gap-1"
                    >
                      <PictureOutlined />
                      发布图集
                    </button>
                  )}

                  <button
                    onClick={handleOpenHistory}
                    className="text-sm text-gray-500 hover:text-orange-600 flex items-center gap-1"
                  >
                    <HistoryOutlined />
                    生成历史
                  </button>
                  <button
                    onClick={handleOpenTemplates}
                    className="text-sm text-orange-500 hover:text-orange-600 flex items-center gap-1"
                  >
                    <BulbOutlined />
                    灵感示例
                  </button>
                  {/* 模型切换开关 + 模型下拉选择 */}
                  <div
                    className="ml-auto flex items-center gap-2 relative"
                    onMouseEnter={openModelMenu}
                    onMouseLeave={closeModelMenu}
                  >
                    {/*<span className="text-xs text-gray-500">模型:</span>*/}
                    <div
                      onClick={handleToggleModelFamily}
                      title="点击切换 GPT / Nano，鼠标移入可选择具体模型"
                      className={`relative flex items-center w-[68px] h-7 rounded-full transition-colors ${
                        loading
                          ? "opacity-50 cursor-not-allowed"
                          : "cursor-pointer"
                      } ${currentFamily === "gpt" ? "bg-orange-500" : "bg-purple-500"}`}
                    >
                      <span
                        className={`absolute text-xs font-medium transition-all select-none ${
                          currentFamily === "gpt"
                            ? "left-2 text-white"
                            : "left-8 text-white"
                        }`}
                      >
                        {currentFamily === "gpt" ? "GPT" : "Nano"}
                      </span>
                      <div
                        className={`absolute w-5 h-5 bg-white rounded-full shadow transition-transform duration-300 ease-in-out ${
                          currentFamily === "gpt"
                            ? "translate-x-[2.75rem]"
                            : "translate-x-1"
                        }`}
                      />
                    </div>

                    {/* 模型下拉列表：模型与价格均实时来自后台配置
                        外层容器紧贴按钮（top-full）并自带透明 padding 作为缓冲带，
                        保证鼠标从按钮移动到菜单的过程中不会离开 hover 区域 */}
                    <div
                      className={`absolute right-0 top-full z-50 w-[260px] pt-2 transition-all ${
                        modelMenuOpen
                          ? "opacity-100 visible"
                          : "opacity-0 invisible pointer-events-none"
                      }`}
                      onMouseEnter={openModelMenu}
                      onMouseLeave={closeModelMenu}
                    >
                      <div className="rounded-xl border border-gray-200 bg-white shadow-xl overflow-hidden">
                        <div className="px-3 py-2 text-[11px] text-gray-400 border-b border-gray-100 flex items-center justify-between">
                          <span>
                            {currentFamily === "gpt" ? "GPT 模型" : "Nano 模型"}
                          </span>
                          <span>价格（{selectedResolution}）</span>
                        </div>
                        <div className="max-h-[300px] overflow-y-auto py-1">
                          {familyModels.length === 0 ? (
                            <div className="px-3 py-4 text-xs text-gray-400 text-center">
                              暂无可用模型
                            </div>
                          ) : (
                            familyModels.map((item) => {
                              const option = item.options.find(
                                (o) => o.resolution === selectedResolution,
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
                                      ? "bg-orange-50 text-orange-600 font-medium"
                                      : disabled
                                        ? "text-gray-300 cursor-not-allowed"
                                        : "text-gray-700 hover:bg-gray-50"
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
                                      : "未配置"}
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
              <p className="text-xs text-gray-400 mb-3">
                先说主体、场景、时间氛围，再补充想要的细节和风格
              </p>
              <textarea
                ref={promptTextareaRef}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="例如：一位穿着白色连衣裙的少女站在樱花树下，阳光透过花瓣洒下斑驳的光影，梦幻般的氛围..."
                className="w-full h-32 p-3 rounded-lg resize-none focus:outline-none focus:ring-2 focus:ring-orange-400/50 bg-gray-50/80 backdrop-blur-sm border border-gray-200/50"
              />
              </div>

              {/* 参考图上传 */}
              <div className="bg-white rounded-xl p-4 shadow-sm">
              <div className="flex items-center gap-2 mb-2">
                <h3 className="font-semibold text-gray-900">
                  参考图（可选）
                </h3>
                {currentInspiration?.requireUserPhoto === 1 && (
                  <span className="text-xs text-orange-500 font-medium animate-pulse">
                    该模板需上传真实照片
                  </span>
                )}
                <span className="text-xs text-gray-400 ml-auto flex items-center gap-2">
                  最多上传5张
                  <span className="text-gray-300">|</span>
                  <span className="text-gray-500">生成数量</span>
                  <InputNumber
                    min={1}
                    max={4}
                    value={generateCount}
                    onChange={(value) => setGenerateCount(value || 1)}
                    size="small"
                    className="w-12"
                  />
                </span>
              </div>
              <p className="text-xs text-gray-400 mb-3">
                帮助模型理解你想要的风格和构图
              </p>

              <div
                ref={uploadedImagesContainerRef}
                className="flex flex-wrap gap-3"
                onDragOver={handleContainerDragOver}
                onDrop={handleContainerDrop}
              >
                {uploadedImages.map((img, index) => {
                  // 过滤掉预填充的空位（极短时间内出现）
                  if (!img) return null;
                  const isUploading = uploadingIndex === index;
                  const isDragging = draggedIndex === index;
                  // 计算视觉位置：使用 flex order 让目标位置立即变成即将换位的图
                  // 序号也跟着视觉位置走（visualOrder + 1），即"立即见效"
                  let visualOrder = index;
                  if (
                    draggedIndex !== null &&
                    dragOverIndex !== null &&
                    draggedIndex !== dragOverIndex
                  ) {
                    if (index === draggedIndex) {
                      visualOrder = dragOverIndex;
                    } else if (
                      draggedIndex < dragOverIndex &&
                      index > draggedIndex &&
                      index <= dragOverIndex
                    ) {
                      visualOrder = index - 1;
                    } else if (
                      draggedIndex > dragOverIndex &&
                      index >= dragOverIndex &&
                      index < draggedIndex
                    ) {
                      visualOrder = index + 1;
                    }
                  }
                  return (
                    <div
                      key={index}
                      data-ref-image-card="true"
                      data-index={index}
                      data-visual-order={visualOrder}
                      draggable={!isUploading}
                      onDragStart={handleDragStart(index)}
                      onDragEnd={handleDragEnd}
                      onClick={() => {
                        // 点击预览大图（Fancybox 灯箱）
                        // 优先使用 OSS 大图 URL，否则回退本地预览 URL
                        const srcUrl = uploadedOssUrls[index] || img;
                        Fancybox.show([
                          { src: srcUrl, type: "image" as const },
                        ]);
                      }}
                      style={{ order: visualOrder }}
                      className={`relative w-20 h-20 rounded-lg overflow-hidden border-2 select-none cursor-pointer hover:border-orange-300 ${
                        isDragging
                          ? "opacity-40 border-orange-400"
                          : "border-gray-200"
                      }`}
                      title="点击查看大图"
                    >
                      <img
                        src={img}
                        alt={`参考图 ${index + 1}`}
                        draggable={false}
                        className="w-full h-full object-cover pointer-events-none"
                      />
                      {/* 上传中提示 */}
                      {isUploading && (
                        <div className="absolute inset-0 bg-black/50 flex items-center justify-center">
                          <LoadingOutlined className="text-white text-lg" />
                        </div>
                      )}
                      {/* 删除按钮（上传完成后显示） */}
                      {!isUploading && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRemoveImage(index);
                          }}
                          onMouseDown={(e) => e.stopPropagation()}
                          className="absolute top-1 right-1 w-5 h-5 bg-black/50 rounded-full flex items-center justify-center text-white hover:bg-black/70 z-10"
                          title="删除"
                        >
                          <CloseOutlined className="text-xs" />
                        </button>
                      )}
                    </div>
                  );
                })}

                {uploadedImages.length < 5 && uploadingIndex === null && (
                  <label
                    style={{ order: 999 }}
                    className="w-20 h-20 rounded-lg border-2 border-dashed border-gray-300 flex items-center justify-center cursor-pointer hover:border-orange-400 transition-colors"
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      multiple
                      className="hidden"
                      onChange={(e) => handleFileSelect(e.target.files)}
                    />
                    <PlusOutlined className="text-2xl text-gray-400" />
                  </label>
                )}
              </div>
              </div>

              {/* 创作按钮 */}
              <button
              onClick={handleSubmit}
              disabled={loading || !prompt.trim()}
              className={`w-full py-3 rounded-xl font-medium text-white transition-all flex items-center justify-center gap-2 ${
                loading || !prompt.trim()
                  ? "bg-gray-300 cursor-not-allowed"
                  : "bg-gradient-to-r from-amber-500 to-orange-600 hover:shadow-lg hover:shadow-orange-500/30"
              }`}
            >
              {loading ? (
                "处理中..."
              ) : (
                <>
                  <span>开始创作</span>
                  <span className="flex items-center gap-1">
                    {modelPrice.toFixed(2)}
                    <img
                      src={rmbCircle}
                      alt="费用"
                      className={`w-4 h-4 ${loading || !prompt.trim() ? "grayscale opacity-50" : ""}`}
                    />
                  </span>
                </>
              )}
            </button>

              {/* 提示信息 */}
              <div className="bg-orange-100 rounded-xl p-4">
              <h3 className="font-semibold text-gray-900 mb-1 flex items-center gap-2">
                <span className="text-orange-500">💡</span>
                使用提示
              </h3>
              <ul className="text-sm text-gray-600 space-y-1">
                <li>
                  • 描述越详细，生成效果越好，可上传参考图帮助AI理解风格
                </li>
                <li>• 任务提交后等待处理时间约30秒-2分钟，页面可刷新</li>
              </ul>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 灵感示例弹窗 */}
      <Modal
        title="灵感示例"
        open={templateModalVisible}
        onCancel={() => setTemplateModalVisible(false)}
        footer={null}
        width={800}
      >
        <div className="relative">
          {/* 分类选择 */}
          <div className="flex flex-wrap gap-2 mb-4">
            {categories.map((cat) => (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className={`px-3 py-1 rounded-full text-sm transition-all ${
                  selectedCategory === cat
                    ? "bg-orange-500 text-white"
                    : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {/* 加载指示器 - 覆盖在内容上方 */}
          {loadingTemplates && (
            <div className="absolute inset-0 bg-white/50 flex items-center justify-center z-10">
              <Spin />
            </div>
          )}

          {/* 模板列表 */}
          {(!templates || templates.length === 0) && !loadingTemplates ? (
            <div className="text-center py-8 text-gray-400">暂无模板数据</div>
          ) : (
            <div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                {templates &&
                  templates.map((template) => (
                    <div
                      key={template.id}
                      onClick={() => {
                        if (!isAuthenticated) {
                          setShowAuthModal(true);
                          return;
                        }
                        setSelectedInspiration(template);
                        setInspirationModalVisible(true);
                      }}
                      className="bg-gray-50 rounded-lg overflow-hidden cursor-pointer hover:bg-orange-50 hover:ring-2 hover:ring-orange-400 transition-all"
                    >
                      {/* 图片 */}
                      <div className="relative w-full h-32">
                        {template.imageUrl ? (
                          <img
                            src={template.imageUrl}
                            alt={template.title}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full bg-gradient-to-br from-orange-100 to-orange-200 flex items-center justify-center">
                            <span className="text-2xl">✨</span>
                          </div>
                        )}
                        {/* 分类标签 */}
                        <div className="absolute top-2 right-2">
                          <span className="text-xs bg-orange-500 text-white px-2 py-0.5 rounded shadow-sm">
                            {template.category}
                          </span>
                        </div>
                      </div>
                      {/* 内容 */}
                      <div className="p-3">
                        <h4 className="font-medium text-gray-900 text-sm mb-1 truncate">
                          {template.title}
                        </h4>
                        {/*<p className="text-xs text-gray-500 line-clamp-1">*/}
                        {/*  {template.prompt}*/}
                        {/*</p>*/}
                      </div>
                    </div>
                  ))}
              </div>

              {/* 分页 */}
              {templateTotal > 12 && (
                <div className="flex justify-center mt-4">
                  <Pagination
                    current={templatePage}
                    total={templateTotal}
                    pageSize={12}
                    onChange={(page) => loadTemplates(page)}
                    showSizeChanger={false}
                    simple
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </Modal>

      {/* 灵感详情弹窗 */}
      <Modal
        title={selectedInspiration?.title}
        open={inspirationModalVisible}
        onCancel={() => setInspirationModalVisible(false)}
        footer={null}
        width={500}
      >
        {selectedInspiration && (
          <div>
            {/* 图片示例 */}
            {selectedInspiration.imageUrl && (
              <div className="flex justify-center mb-4">
                <Image
                  src={removeOssProcessStyle(selectedInspiration.imageUrl)}
                  alt={selectedInspiration.title}
                  className="rounded-lg"
                  style={{ maxHeight: 256, objectFit: "contain" }}
                  preview={{
                    src: removeOssProcessStyle(selectedInspiration.imageUrl),
                    mask: <div className="text-white">点击预览大图</div>,
                  }}
                />
              </div>
            )}

            {/* 提示词 */}
            <div className="bg-gray-50 rounded-lg p-4 mb-4">
              <h4 className="text-sm font-medium text-gray-700 mb-2">
                提示词
              </h4>
              <div className="max-h-40 overflow-y-auto">
                <p className="text-sm text-gray-600">
                  {selectedInspiration.prompt}
                </p>
              </div>
            </div>

            {/* 分类标签 */}
            <div className="mb-4">
              <span className="inline-block bg-orange-100 text-orange-600 px-3 py-1 rounded-full text-sm">
                {selectedInspiration.category}
              </span>
            </div>

            {/* 使用按钮 */}
            <button
              onClick={() => handleUseInspiration(selectedInspiration)}
              className="w-full py-2.5 bg-gradient-to-r from-amber-500 to-orange-600 text-white rounded-lg font-medium hover:shadow-lg transition-all"
            >
              使用此灵感
            </button>
          </div>
        )}
      </Modal>

      {/* 悬停预览浮层 */}
      {hoverPreviewVisible && hoveredTemplate?.imageUrl && (
        <div className="fixed bottom-8 right-8 z-50 animate-fade-in">
          <div className="bg-white rounded-xl shadow-2xl overflow-hidden border border-gray-200 max-w-xs">
            <img
              src={hoveredTemplate.imageUrl}
              alt={hoveredTemplate.title}
              className="w-full max-h-64 object-contain"
            />
            <div className="p-2 bg-white">
              <p className="text-sm font-medium text-gray-900 truncate">
                {hoveredTemplate.title}
              </p>
              <p className="text-xs text-gray-500">
                {hoveredTemplate.category}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* 生成历史弹窗 */}
      <Modal
        title="生成历史"
        open={historyModalVisible}
        onCancel={() => setHistoryModalVisible(false)}
        footer={null}
        width={800}
      >
        <div className="relative">
          {/* 加载指示器 - 覆盖在内容上方 */}
          {historyLoading && (
            <div className="absolute inset-0 bg-white/50 flex items-center justify-center z-10">
              <Spin />
            </div>
          )}

          {historyRecords.length === 0 && !historyLoading ? (
            <Empty description="暂无生成历史" />
          ) : (
            <div>
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                {historyRecords.map((record) => (
                  <div
                    key={record.taskId}
                    onClick={() => handleHistoryClick(record)}
                    className="bg-gray-50 rounded-lg overflow-hidden cursor-pointer hover:bg-orange-50 hover:ring-2 hover:ring-orange-400 transition-all"
                  >
                    {/* 结果图片 */}
                    <div className="relative w-full h-32">
                      {record.resultImageUrl ? (
                        (() => {
                          const imageUrls = record.resultImageUrl
                          .split(",")
                          .filter((url) => url.trim());
                          const hasMultipleImages = imageUrls.length > 1;

                          // 列表中只显示第一张图片，不堆叠
                          return (
                            <>
                              <img
                                src={
                                  addOssThumbnailStyle(
                                    ensureHttpsUrl(imageUrls[0].trim()),
                                  ) || ""
                                }
                                alt="生成结果"
                                className="w-full h-full object-cover"
                              />
                              {/* 多图数量标签 */}
                              {hasMultipleImages && (
                                <div className="absolute top-2 right-2 bg-black/60 text-white text-xs px-2 py-1 rounded z-20 flex items-center gap-1">
                                  <AppstoreOutlined />
                                  {imageUrls.length}
                                </div>
                              )}
                            </>
                          );
                        })()
                      ) : (
                        <div className="w-full h-full bg-gray-200 flex items-center justify-center">
                          <span className="text-gray-400">无图片</span>
                        </div>
                      )}
                      {/* 参考图缩略图 */}
                      {record.referenceImageUrls && (
                        <div className="absolute bottom-2 right-2 w-12 h-12 rounded border border-white shadow-sm overflow-hidden">
                          <img
                            src={
                              addOssThumbnailStyle(
                                ensureHttpsUrl(
                                  JSON.parse(record.referenceImageUrls)[0],
                                ),
                              ) || ""
                            }
                            alt="参考图"
                            className="w-full h-full object-cover"
                          />
                        </div>
                      )}
                    </div>
                    {/* 提示词 */}
                    <div className="p-2">
                      <p className="text-xs text-gray-600 line-clamp-1">
                        {record.prompt}
                      </p>
                      {/* 日期和状态 */}
                      <div className="flex items-center justify-between mt-1 text-xs text-gray-400">
                        <div className="flex items-center gap-1">
                          <ClockCircleOutlined className="text-xs" />
                          <span>{formatDate(record.createTime)}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          {/* 耗时 */}
                          {record.status === "pending" ? (
                            <span className="text-gray-500">
                              {getPendingElapsed(record.createTime)}
                            </span>
                          ) : (
                            formatDuration(record.duration) && (
                              <span className="text-gray-500">
                                {formatDuration(record.duration)}
                              </span>
                            )
                          )}
                          {/* 状态标签 */}
                          <span
                            className={`px-2 py-0.5 rounded ${
                              record.status === "done"
                                ? "bg-green-500 text-white"
                                : record.status === "pending"
                                  ? "bg-blue-500 text-white"
                                  : "bg-red-500 text-white"
                            }`}
                          >
                            {record.status === "done"
                              ? "完成"
                              : record.status === "pending"
                                ? "处理中"
                                : "失败"}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              {/* 分页 */}
              {historyTotal > 12 && (
                <div className="flex justify-center mt-4">
                  <Pagination
                    current={historyPage}
                    total={historyTotal}
                    pageSize={12}
                    onChange={(page) => loadHistory(page)}
                    showSizeChanger={false}
                    simple
                  />
                </div>
              )}
            </div>
          )}
        </div>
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
            {/* 结果图片 */}
            {selectedHistory.resultImageUrl && (
              <div className="relative mb-4 flex justify-center">
                {(() => {
                  const imageUrls = selectedHistory.resultImageUrl
                    .split(",")
                    .filter((url) => url.trim());
                  const hasMultipleImages = imageUrls.length > 1;

                  if (hasMultipleImages) {
                    // 多图堆叠展示
                    return (
                      <div className="relative inline-block">
                        {imageUrls.map((url, index) => (
                          <div
                            key={index}
                            className="cursor-pointer"
                            style={{
                              position: index === 0 ? 'relative' : 'absolute',
                              left: index === 0 ? 0 : `${index * 4}px`,
                              top: index === 0 ? 0 : `${index * 4}px`,
                              zIndex: imageUrls.length - index,
                            }}
                            onClick={() => {
                              // 使用 Fancybox 灯箱查看所有图片
                              Fancybox.show(
                                imageUrls.map((imgUrl, imgIndex) => ({
                                  src: ensureHttpsUrl(imgUrl.trim()),
                                  type: "image" as const,
                                  // caption: `创作结果 ${imgIndex + 1}`,
                                })),
                                {
                                  startIndex: index,
                                  Carousel: {
                                    Thumbs: {
                                      type: 'classic' as const,
                                      Carousel: {
                                        vertical: true,
                                        center: (ref: any) => {
                                          return ref.getTotalSlideDim() > ref.getViewportDim();
                                        },
                                      },
                                    },
                                  },
                                },
                              );
                            }}
                          >
                            <img
                              src={addOssThumbnailStyle(ensureHttpsUrl(url.trim())) || ""}
                              alt={`生成结果 ${index + 1}`}
                              className="rounded-lg shadow-lg"
                              style={{ maxWidth: 400, maxHeight: 390, display: 'block' }}
                            />
                            <div className="absolute inset-0 bg-black/0 hover:bg-black/20 transition-colors rounded-lg flex items-center justify-center">
                              <div className="text-white opacity-0 hover:opacity-100 transition-opacity">
                                点击预览大图
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    );
                  } else {
                    // 单图展示
                    return (
                      <div
                        className="cursor-pointer inline-block"
                        onClick={() => {
                          Fancybox.show(
                            [
                              {
                                src: ensureHttpsUrl(selectedHistory.resultImageUrl) || "",
                                type: "image" as const,
                                // caption: "创作结果",
                              },
                            ],
                            {
                              startIndex: 0,
                              Carousel: {
                                Thumbs: {
                                  type: 'classic' as const,
                                  Carousel: {
                                    vertical: true,
                                    center: (ref: any) => {
                                      return ref.getTotalSlideDim() > ref.getViewportDim();
                                    },
                                  },
                                },
                              },
                            },
                          );
                        }}
                      >
                        <img
                          src={addOssThumbnailStyle(ensureHttpsUrl(selectedHistory.resultImageUrl)) || ""}
                          alt="生成结果"
                          className="rounded-lg"
                          style={{ maxHeight: 390, objectFit: "contain" }}
                        />
                        <div className="absolute inset-0 bg-black/0 hover:bg-black/20 transition-colors rounded-lg flex items-center justify-center">
                          <div className="text-white opacity-0 hover:opacity-100 transition-opacity">
                            点击预览大图
                          </div>
                        </div>
                      </div>
                    );
                  }
                })()}
                {/* 参考图 */}
                {selectedHistory.referenceImageUrls &&
                  (() => {
                    let refUrls: string[] = [];
                    try {
                      refUrls = JSON.parse(selectedHistory.referenceImageUrls);
                    } catch {
                      refUrls = [];
                    }
                    if (!refUrls || refUrls.length === 0) return null;
                    const hasMultiple = refUrls.length > 1;
                    const displayUrls = refUrls.slice(
                      0,
                      Math.min(refUrls.length, 4),
                    );
                    return (
                      <div
                        className={`absolute bottom-4 right-4 w-24 h-24 z-50 ${
                          hasMultiple ? "overflow-visible" : "overflow-hidden"
                        }`}
                      >
                        {displayUrls.map((url, index) => (
                          <div
                            key={index}
                            className={`absolute rounded-lg border-2 border-white shadow-lg overflow-hidden transition-transform hover:scale-105 cursor-pointer ${
                              hasMultiple ? "" : "w-full h-full"
                            }`}
                            style={
                              hasMultiple
                                ? {
                                    width: "75%",
                                    height: "75%",
                                    left: `${index * 8}%`,
                                    top: `${index * 8}%`,
                                    zIndex: displayUrls.length - index,
                                  }
                                : undefined
                            }
                            onClick={() => {
                              Fancybox.show(
                                refUrls.map((imgUrl) => ({
                                  src: ensureHttpsUrl(imgUrl) || "",
                                  type: "image" as const,
                                })),
                                {
                                  startIndex: refUrls.indexOf(url),
                                  Carousel: {
                                    Thumbs: {
                                      type: 'classic' as const,
                                      Carousel: {
                                        vertical: true,
                                        center: (ref: any) => {
                                          return (
                                            ref.getTotalSlideDim() >
                                            ref.getViewportDim()
                                          );
                                        },
                                      },
                                    },
                                  },
                                },
                              );
                            }}
                          >
                            <img
                              src={
                                addOssThumbnailStyle(ensureHttpsUrl(url)) || ""
                              }
                              alt={`参考图 ${index + 1}`}
                              className="w-full h-full"
                              style={{ objectFit: "cover" }}
                            />
                            <div className="absolute inset-0 bg-black/0 hover:bg-black/30 transition-colors flex items-center justify-center">
                              <div className="text-white opacity-0 hover:opacity-100 transition-opacity text-xs">
                                预览
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    );
                  })()}
              </div>
            )}

            {/* 提示词 */}
            <div className="bg-gray-50 rounded-lg p-4 mb-4">
              <h4 className="text-sm font-medium text-gray-700 mb-2">
                提示词
              </h4>
              <div className="max-h-28 overflow-y-auto">
                <p className="text-sm text-gray-600">
                  {selectedHistory.prompt}
                </p>
              </div>
            </div>

            {/* 其他信息 */}
            <div className="flex items-center gap-4 mb-4 text-xs text-gray-500">
              <span>尺寸: {selectedHistory.size}</span>
              <span>
                类型:{" "}
                {selectedHistory.taskType === "create" ? "创作" : "增强"}
              </span>
              {formatDuration(selectedHistory.duration) && (
                <span>耗时: {formatDuration(selectedHistory.duration)}</span>
              )}
              <span>时间: {formatDate(selectedHistory.createTime)}</span>
              <span>模型: {getModelDisplayName(selectedHistory.model)}</span>
            </div>

            {/* 使用按钮 */}
            <div className="flex items-center gap-2">
              {selectedHistory.resultImageUrl && (
                <button
                  onClick={() =>
                    handleOpenPublish({
                      taskId: selectedHistory.taskId,
                      prompt: selectedHistory.prompt,
                      imageUrls: splitImageUrls(selectedHistory.resultImageUrl),
                    })
                  }
                  className="flex-1 py-2.5 border border-gray-300 rounded-lg text-gray-700 font-medium hover:bg-gray-50 transition-colors"
                >
                  发布图集
                </button>
              )}
              <button
                onClick={() => handleUseHistoryPrompt(selectedHistory)}
                className="flex-1 py-2.5 bg-gradient-to-r from-amber-500 to-orange-600 text-white rounded-lg font-medium hover:shadow-lg transition-all"
              >
                使用此提示词
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* 发布图集弹窗 */}
      <PublishGalleryModal
        open={publishModalVisible}
        onClose={() => setPublishModalVisible(false)}
        taskId={publishTarget.taskId}
        prompt={publishTarget.prompt}
        imageUrls={publishTarget.imageUrls}
      />

      {/* 登录弹窗 */}
      <AuthModal
        isOpen={showAuthModal}
        onClose={() => setShowAuthModal(false)}
        initialMode="login"
      />
    </>
  );
}
