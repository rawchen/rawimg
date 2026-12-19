import { useState, useRef, useCallback, useEffect } from 'react';
import { message, Spin, Modal, Pagination, Empty, Select } from 'antd';
import {
  CloudUploadOutlined,
  DownloadOutlined,
  HistoryOutlined,
  ClockCircleOutlined,
  PlusOutlined,
  CloseOutlined,
  LoadingOutlined,
  DatabaseOutlined,
  PictureOutlined,
  ThunderboltOutlined,
  CaretRightOutlined,
  CaretDownOutlined,
  EyeOutlined,
} from '@ant-design/icons';
import { userApi, ImageTaskRecord, imageClothesApi, modelPriceApi, balanceApi, BalanceStats, materialApi, MaterialAsset, MaterialStyle, MaterialScene } from '@/api';
import demoImage from '@/assets/image-clothes/1.jpg';
import rmbCircle from '@/assets/media/rmb-circle.svg';
import { addOssThumbnailStyle } from '@/lib/utils';
import { useAuth } from '@/context/AuthContext';
import { AuthModal } from '@/components/auth/AuthModal';
import { MaterialPickerModal, MaterialGroupType } from '@/components/material/MaterialPickerModal';
import useFancybox from '@/hooks/useFancybox';
import { Fancybox } from '@fancyapps/ui';
import '@fancyapps/ui/dist/fancybox/fancybox.css';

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
        : 'AI 智能换装';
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

// 图片尺寸选项
const sizeOptions = [
  { value: '1024x1024', label: '1:1', desc: '正方形', displayWidth: 16, displayHeight: 16 },
  { value: '1536x1024', label: '3:2', desc: '横屏', displayWidth: 18, displayHeight: 12 },
  { value: '1024x1536', label: '2:3', desc: '竖屏', displayWidth: 12, displayHeight: 18 },
  { value: '1536x864', label: '16:9', desc: '横屏', displayWidth: 20, displayHeight: 11 },
  { value: '864x1536', label: '9:16', desc: '竖屏', displayWidth: 11, displayHeight: 20 },
];

// 分辨率选项
const resolutionOptions = [
  { value: '1K', label: '1K' },
  { value: '2K', label: '2K' },
  { value: '4K', label: '4K' },
];

// 判断比例是否支持高清分辨率切换
const isHdSupported = (size: string) => {
  return size === '1536x864' || size === '864x1536';
};

// 预览容器比例跟随所选尺寸
const getPreviewAspect = (size: string) => {
  const [w, h] = (size || '').split('x').map(Number);
  if (!w || !h) return '16/9';
  return `${w}/${h}`;
};

// 是否竖屏（高 > 宽）
const isPortraitSize = (size: string) => {
  const [w, h] = (size || '').split('x').map(Number);
  if (!w || !h) return false;
  return h > w;
};

// 根据比例和分辨率计算实际size
const getActualSize = (baseSize: string, resolution: string) => {
  if (!isHdSupported(baseSize)) return baseSize;

  const isLandscape = baseSize === '1536x864';

  switch (resolution) {
    case '1K':
      return baseSize;
    case '2K':
      return isLandscape ? '2560x1440' : '1440x2560';
    case '4K':
      return isLandscape ? '3840x2160' : '2160x3840';
    default:
      return baseSize;
  }
};

// 反推实际尺寸对应的 base size 和 resolution（与 getActualSize 映射保持一致）
const reverseActualSize = (actualSize: string): { baseSize: string; resolution: string } => {
  const reverseMap: Record<string, { baseSize: string; resolution: string }> = {
    '1024x1024': { baseSize: '1024x1024', resolution: '1K' },
    '1536x1024': { baseSize: '1536x1024', resolution: '1K' },
    '1024x1536': { baseSize: '1024x1536', resolution: '1K' },
    '1536x864': { baseSize: '1536x864', resolution: '1K' },
    '864x1536': { baseSize: '864x1536', resolution: '1K' },
    '2560x1440': { baseSize: '1536x864', resolution: '2K' },
    '1440x2560': { baseSize: '864x1536', resolution: '2K' },
    '3840x2160': { baseSize: '1536x864', resolution: '4K' },
    '2160x3840': { baseSize: '864x1536', resolution: '4K' },
    // 兼容历史记录中的旧尺寸（16:9 / 9:16）
    '1920x1080': { baseSize: '1536x864', resolution: '1K' },
    '1080x1920': { baseSize: '864x1536', resolution: '1K' },
  };
  return reverseMap[actualSize] || { baseSize: '1024x1536', resolution: '1K' };
};

// 解析历史记录中的参考图地址列表
const parseReferenceUrls = (referenceImageUrls: string | null | undefined): string[] => {
  if (!referenceImageUrls) return [];
  try {
    const parsed = JSON.parse(referenceImageUrls);
    if (Array.isArray(parsed)) {
      return parsed.filter((url) => typeof url === 'string' && url.trim());
    }
  } catch {
    return [];
  }
  return [];
};

// 从提示词中取出「• 风格：」「• 背景：」段落内容（与后端拼接格式对应）
const extractPromptSection = (prompt: string, label: string): string | null => {
  if (!prompt) return null;
  const match = prompt.match(new RegExp(`•\\s*${label}：([^\\n]*)`));
  return match ? match[1].trim() : null;
};

// 根据分辨率计算实际的模型代码
const getEffectiveModelCode = (model: string, resolution: string): string => {
  if (resolution === '1K') return model;
  // 2K 和 4K 使用带后缀的模型代码
  return `${model}-${resolution.toLowerCase()}`;
};

export function ImageClothesPage() {
  const { startFlash } = useTitleFlash();
  const { isAuthenticated } = useAuth();
  const [fancyboxRef] = useFancybox();

  // 人物图片状态
  const [personImage, setPersonImage] = useState<string | null>(null);
  const [personImageUrl, setPersonImageUrl] = useState<string | null>(null);

  // 衣服图片状态（多张）
  const [clothesImages, setClothesImages] = useState<string[]>([]); // 本地预览
  const [clothesImageUrls, setClothesImageUrls] = useState<string[]>([]); // OSS URL
  const [uploadingClothesIndex, setUploadingClothesIndex] = useState<number | null>(null);

  // 素材库状态（人物 / 服装 / 姿态）
  const [personAsset, setPersonAsset] = useState<MaterialAsset | null>(null);
  const [costumeAsset, setCostumeAsset] = useState<MaterialAsset | null>(null);
  const [poseAsset, setPoseAsset] = useState<MaterialAsset | null>(null);
  const [styles, setStyles] = useState<MaterialStyle[]>([]);
  const [styleCode, setStyleCode] = useState('realistic_portrait');
  const [scenes, setScenes] = useState<MaterialScene[]>([]);
  const [sceneCode, setSceneCode] = useState('bedroom');
  const [previewPrompt, setPreviewPrompt] = useState('');
  const [promptLoading, setPromptLoading] = useState(false);
  const [promptExpanded, setPromptExpanded] = useState(false);
  const [pickerTarget, setPickerTarget] = useState<MaterialGroupType | null>(null);

  // 结果图片
  const [resultImage, setResultImage] = useState<string | null>(null);

  // 尺寸和模型
  const [selectedSize, setSelectedSize] = useState('1024x1536');
  const [selectedResolution, setSelectedResolution] = useState('1K');
  const [selectedModel, setSelectedModel] = useState('gpt-image-2');

  // 价格和余额相关状态
  const [modelPrice, setModelPrice] = useState<number>(0);
  const [balanceStats, setBalanceStats] = useState<BalanceStats | null>(null);

  // 登录弹窗状态
  const [showAuthModal, setShowAuthModal] = useState(false);

  // 任务状态
  const [loading, setLoading] = useState(false);
  const [taskSubmitTime, setTaskSubmitTime] = useState<number | null>(null);
  const [currentElapsed, setCurrentElapsed] = useState(0);

  // 加载模型价格和余额
  useEffect(() => {
    const loadData = async () => {
      try {
        // 根据分辨率计算实际的模型代码
        const effectiveModel = getEffectiveModelCode(selectedModel, selectedResolution);

        // 获取价格（无需登录）
        const priceRes = await modelPriceApi.getPrice(effectiveModel);
        setModelPrice(priceRes.price);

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
  }, [selectedModel, selectedResolution, isAuthenticated]);

  // 加载换装风格列表
  useEffect(() => {
    let cancelled = false;
    const loadStyles = async () => {
      try {
        const list = await materialApi.styles();
        if (cancelled) return;
        setStyles(list || []);
        if (list && list.length > 0 && !list.some((s) => s.code === styleCode)) {
          // 默认保持「写实人像写真」，若不存在则回退到第一项（无预设）
          const fallback = list.find((s) => s.code === 'realistic_portrait') || list[0];
          setStyleCode(fallback.code);
        }
      } catch (error) {
        console.error('Failed to load material styles:', error);
      }
    };
    loadStyles();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 加载换装地点背景列表
  useEffect(() => {
    let cancelled = false;
    const loadScenes = async () => {
      try {
        const list = await materialApi.scenes();
        if (cancelled) return;
        setScenes(list || []);
        if (list && list.length > 0 && !list.some((s) => s.code === sceneCode)) {
          // 默认保持「卧室」，若不存在则回退到第一项
          const fallback = list.find((s) => s.code === 'bedroom') || list[0];
          setSceneCode(fallback.code);
        }
      } catch (error) {
        console.error('Failed to load material scenes:', error);
      }
    };
    loadScenes();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 素材/风格/背景变化时刷新提示词预览
  useEffect(() => {
    if (!personAsset && !costumeAsset && !poseAsset) {
      setPreviewPrompt('');
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setPromptLoading(true);
      try {
        const res = await materialApi.previewPrompt({
          personAssetId: personAsset?.id ?? null,
          costumeAssetId: costumeAsset?.id ?? null,
          poseAssetId: poseAsset?.id ?? null,
          styleCode,
          sceneCode,
        });
        if (!cancelled) {
          setPreviewPrompt(res?.prompt || '');
        }
      } catch (error) {
        console.error('Failed to preview prompt:', error);
        if (!cancelled) setPreviewPrompt('');
      } finally {
        if (!cancelled) setPromptLoading(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [personAsset, costumeAsset, poseAsset, styleCode, sceneCode]);

  // 历史记录
  const [historyModalVisible, setHistoryModalVisible] = useState(false);
  const [historyRecords, setHistoryRecords] = useState<ImageTaskRecord[]>([]);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [selectedHistory, setSelectedHistory] = useState<ImageTaskRecord | null>(null);
  const [historyDetailModalVisible, setHistoryDetailModalVisible] = useState(false);
  const [, setHistoryUpdateTick] = useState(0);

  const personInputRef = useRef<HTMLInputElement>(null);
  const clothesInputRef = useRef<HTMLInputElement>(null);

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

  // 上传人物图片
  const handlePersonUpload = useCallback(async (file: File) => {
    if (!file.type.startsWith('image/')) {
      message.error('请上传图片文件');
      return;
    }

    try {
      message.info('正在上传人物图片...');
      const ossUrl = await userApi.uploadImageToOss(file, 'clothes-original/');
      setPersonImageUrl(ossUrl);
      setPersonAsset(null);

      const reader = new FileReader();
      reader.onload = (e) => {
        setPersonImage(e.target?.result as string);
      };
      reader.readAsDataURL(file);

      message.success('人物图片上传成功');
    } catch (error: any) {
      message.error('上传失败: ' + error.message);
    }
  }, []);

  // 上传衣服图片
  const handleClothesUpload = useCallback(async (files: FileList | null) => {
    if (!files) return;

    const fileArray = Array.from(files);
    if (clothesImages.length + fileArray.length > 5) {
      message.warning('最多上传5张衣服图片');
      return;
    }

    for (let i = 0; i < fileArray.length; i++) {
      const file = fileArray[i];
      if (!file.type.startsWith('image/')) {
        message.error(`${file.name} 不是图片文件`);
        continue;
      }

      const currentIndex = clothesImages.length + i;
      setUploadingClothesIndex(currentIndex);

      try {
        message.info(`正在上传衣服图片 ${i + 1}/${fileArray.length}...`);
        const ossUrl = await userApi.uploadImageToOss(file, 'clothes-original/');
        setCostumeAsset(null);

        // 本地预览
        const reader = new FileReader();
        reader.onload = (e) => {
          const localUrl = e.target?.result as string;
          setClothesImages(prev => [...prev, localUrl]);
        };
        reader.readAsDataURL(file);

        setClothesImageUrls(prev => [...prev, ossUrl]);
        message.success(`衣服图片 ${i + 1} 上传成功`);
      } catch (error: any) {
        message.error(`上传失败: ${error.message}`);
      } finally {
        setUploadingClothesIndex(null);
      }
    }
  }, [clothesImages.length]);

  // 移除衣服图片
  const handleRemoveClothes = (index: number) => {
    setClothesImages(prev => prev.filter((_, i) => i !== index));
    setClothesImageUrls(prev => prev.filter((_, i) => i !== index));
  };

  // 提交换装任务
  const useMaterialMode = !!costumeAsset;
  const hasPerson = !!(personImageUrl || personAsset);
  const canSubmit = useMaterialMode
    ? hasPerson && !!poseAsset
    : !!personImageUrl && clothesImageUrls.length > 0;

  const pollTask = useCallback((taskId: string) => {
    // 轮询任务结果
    const pollInterval = 5000;
    const maxPolls = 120;
    let pollCount = 0;

    const poll = async () => {
      try {
        const result = await imageClothesApi.getTaskResult(taskId);

        if (result.status === 'done' && result.imageUrl) {
          setResultImage(result.imageUrl);
          message.success('换装成功');
          setLoading(false);
          setTaskSubmitTime(null);
          startFlash('done');
        } else if (result.status === 'error') {
          message.error(result.msg || '换装失败');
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
  }, [startFlash]);

  const handleSubmit = async () => {
    if (!hasPerson) {
      message.warning('请先上传人物图片或从人物素材库选择');
      return;
    }

    if (useMaterialMode && !poseAsset) {
      message.warning('请从姿态库选择一个姿态');
      return;
    }

    if (!useMaterialMode && clothesImageUrls.length === 0) {
      message.warning('请至少上传一张衣服图片');
      return;
    }

    // 检查登录状态
    if (!isAuthenticated) {
      setShowAuthModal(true);
      return;
    }

    setLoading(true);
    setTaskSubmitTime(Date.now());
    setCurrentElapsed(0);

    try {
      const actualSize = getActualSize(selectedSize, selectedResolution);

      message.info('正在提交任务...');
      let taskId: string;
      if (useMaterialMode) {
        // 素材库模式：图1=人物、图2=服装、图3=姿态
        const res = await imageClothesApi.materialClothesImageAsync({
          personAssetId: personAsset?.id ?? null,
          personImageUrl: personAsset ? null : personImageUrl,
          costumeAssetId: costumeAsset!.id!,
          poseAssetId: poseAsset!.id!,
          styleCode,
          sceneCode,
          prompt: previewPrompt || undefined,
          size: actualSize,
          model: selectedModel,
        });
        taskId = res.taskId;
      } else {
        const prompt = '为人物换上提供的服装，保持人物原有姿势和背景，使服装自然贴合人物身形。';
        const res = await imageClothesApi.clothesImageAsync(
          personImageUrl!,
          clothesImageUrls,
          prompt,
          actualSize,
          selectedModel
        );
        taskId = res.taskId;
      }
      message.info('任务已提交，可稍后在生成历史查看');

      pollTask(taskId);
    } catch (error: any) {
      message.error(error.message || '提交失败');
      setLoading(false);
      setTaskSubmitTime(null);
    }
  };

  // 素材库选择回调
  const handleMaterialSelect = (asset: MaterialAsset) => {
    if (pickerTarget === 'portrait') {
      setPersonAsset(asset);
      setPersonImage(asset.thumbUrl || asset.fullUrl || null);
      setPersonImageUrl(null);
    } else if (pickerTarget === 'costume') {
      setCostumeAsset(asset);
      // 素材库服装与上传服装互斥，避免参考图顺序混乱
      setClothesImages([]);
      setClothesImageUrls([]);
    } else if (pickerTarget === 'pose') {
      setPoseAsset(asset);
    }
  };

  // 按图片地址反查素材库素材（历史记录回写用）
  const lookupAssetByUrl = async (url: string | null | undefined): Promise<MaterialAsset | null> => {
    if (!url) return null;
    try {
      return await materialApi.assetByUrl(url);
    } catch (error) {
      console.error('Failed to lookup material asset by url:', error);
      return null;
    }
  };

  // 查看历史记录：回写宽幅、人物/服装/姿态素材、风格、背景等参数
  const handleUseHistoryRecord = async (record: ImageTaskRecord) => {
    // 宽幅：从记录的实际尺寸反推比例 + 分辨率
    if (record.size) {
      const { baseSize, resolution } = reverseActualSize(record.size);
      setSelectedSize(baseSize);
      setSelectedResolution(resolution);
    }

    // 模型
    if (record.model) {
      setSelectedModel(record.model.toLowerCase().includes('gemini') ? 'gemini-2.5-flash-image' : 'gpt-image-2');
    }

    // 结果图
    setResultImage(ensureHttpsUrl(record.resultImageUrl));

    // 参考图：素材库模式为 [服装, 姿态]，上传模式为 [服装1, 服装2...]
    const refUrls = parseReferenceUrls(record.referenceImageUrls);

    // 并行反查素材库素材（人物 / 服装 / 姿态）
    const [personMaterial, ...refMaterials] = await Promise.all([
      lookupAssetByUrl(record.originalImageUrl),
      ...refUrls.map(url => lookupAssetByUrl(url)),
    ]);

    // 人物图：命中人物素材库时回写为素材，否则按上传图片处理
    const personUrl = ensureHttpsUrl(record.originalImageUrl);
    if (personMaterial && personMaterial.groupType === 'portrait') {
      setPersonAsset(personMaterial);
      setPersonImage(personMaterial.thumbUrl || personMaterial.fullUrl || personUrl);
      setPersonImageUrl(null);
    } else {
      setPersonAsset(null);
      setPersonImage(personUrl);
      setPersonImageUrl(personUrl);
    }

    let restoredCostume: MaterialAsset | null = null;
    let restoredPose: MaterialAsset | null = null;
    const uploadedClothes: string[] = [];
    refMaterials.forEach((asset, index) => {
      if (asset && asset.groupType === 'costume') {
        restoredCostume = asset;
      } else if (asset && asset.groupType === 'pose') {
        restoredPose = asset;
      } else {
        uploadedClothes.push(refUrls[index]);
      }
    });

    // 服装：素材库图片优先，否则回写为上传的服装图片
    if (restoredCostume) {
      setCostumeAsset(restoredCostume);
      setClothesImages([]);
      setClothesImageUrls([]);
    } else {
      setCostumeAsset(null);
      const httpsClothes = uploadedClothes
        .map(url => ensureHttpsUrl(url))
        .filter((url): url is string => !!url);
      setClothesImages(httpsClothes);
      setClothesImageUrls(httpsClothes);
    }

    // 姿态
    setPoseAsset(restoredPose);

    // 风格 / 背景：素材库模式下由后端拼接到提示词中，反向解析回填
    const prompt = record.prompt || '';
    const isMaterialMode = prompt.includes('请根据提供的 3 张参考图') || !!restoredCostume || !!restoredPose;
    if (isMaterialMode) {
      let styleList = styles;
      if (styleList.length === 0) {
        try {
          styleList = await materialApi.styles();
          setStyles(styleList || []);
        } catch {
          styleList = [];
        }
      }
      const styleText = extractPromptSection(prompt, '风格');
      if (styleText === null) {
        // 未追加风格段落 = 选择「无预设（跟随参考图）」
        setStyleCode('none');
      } else {
        const matchedStyle = styleList.find(s => s.stylePrompt && s.stylePrompt.trim() === styleText);
        if (matchedStyle) setStyleCode(matchedStyle.code);
      }

      let sceneList = scenes;
      if (sceneList.length === 0) {
        try {
          sceneList = await materialApi.scenes();
          setScenes(sceneList || []);
        } catch {
          sceneList = [];
        }
      }
      const sceneText = extractPromptSection(prompt, '背景');
      if (sceneText === null) {
        // 未追加背景段落 = 选择「跟随参考图」
        setSceneCode('none');
      } else {
        const matchedScene = sceneList.find(s => s.scenePrompt && s.scenePrompt.trim() === sceneText);
        if (matchedScene) setSceneCode(matchedScene.code);
      }
    }

    setHistoryDetailModalVisible(false);
    setHistoryModalVisible(false);
  };

  // 下载结果
  const handleDownload = async () => {
    if (!resultImage) return;

    const now = new Date();
    const fileName = `clothes_${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}.jpg`;

    try {
      const response = await fetch(resultImage);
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
      a.href = resultImage;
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
      const result = await imageClothesApi.getHistory(page, 12);
      setHistoryRecords(result.records || []);
      setHistoryTotal(result.total || 0);
      setHistoryPage(result.current || 1);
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

  // 打开 Fancybox 灯箱预览（与 AI 图像创作页面一致）
  const openLightbox = (src: string | null | undefined) => {
    if (!src) return;
    Fancybox.show(
      [
        {
          src,
          type: 'image' as const,
        },
      ],
      {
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
      }
    );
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

  return (
    <div className="flex-1 bg-[#F5F7FA]">
      <div className="max-w-[85rem] mx-auto px-4 py-6 md:py-8">
        {/* 标题 */}
        <div className="text-center mb-6">
          <h1 className="text-2xl md:text-4xl font-bold text-gray-900 mb-3 leading-tight">
            AI 智能换装
          </h1>
          <p className="text-gray-500 text-sm md:text-base max-w-2xl mx-auto">
            一键换装，秒变时尚达人
          </p>
        </div>

        <div className="flex flex-col lg:flex-row gap-6 lg:gap-8">
          {/* 左侧展示区域 */}
          <div className="lg:w-[70%]" ref={fancyboxRef}>
            {/* 结果图展示 */}
            <div
              className="relative w-full rounded-2xl overflow-hidden bg-gray-200 shadow-lg select-none"
              style={{
                // 默认 16:9；生成后按实际图片比例展示，竖屏额外限制最大高度
                aspectRatio: resultImage ? getPreviewAspect(selectedSize) : '16/9',
                maxHeight: resultImage && isPortraitSize(selectedSize) ? '60vh' : undefined,
              }}
            >
              {resultImage ? (
                // 显示结果图
                <>
                  <div
                    className="absolute inset-0 cursor-zoom-in group"
                    onClick={() => openLightbox(ensureHttpsUrl(resultImage))}
                  >
                    <img
                      src={resultImage}
                      alt="换装结果"
                      className="w-full h-full object-contain bg-white"
                      draggable={false}
                    />
                    <div className="absolute inset-0 flex items-center justify-center bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none">
                      <span className="bg-white/90 text-gray-800 text-sm px-3 py-1.5 rounded-lg flex items-center gap-1.5">
                        <EyeOutlined />
                        点击预览大图
                      </span>
                    </div>
                  </div>
                  <div className="absolute top-3 right-3 bg-purple-500 text-white text-xs px-2 py-1 rounded z-10">
                    换装结果
                  </div>
                </>
              ) : (
                // 生成成功前统一显示示例图（不预览上传的人物图）
                <>
                  <div
                    className="absolute inset-0 cursor-zoom-in group"
                    onClick={() => openLightbox(demoImage)}
                  >
                    <img
                      src={demoImage}
                      alt="示例"
                      className="w-full h-full object-contain bg-white"
                      draggable={false}
                    />
                    <div className="absolute inset-0 flex items-center justify-center bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none">
                      <span className="bg-white/90 text-gray-800 text-sm px-3 py-1.5 rounded-lg flex items-center gap-1.5">
                        <EyeOutlined />
                        点击预览大图
                      </span>
                    </div>
                  </div>
                  <div className="absolute top-3 right-3 bg-purple-500 text-white text-xs px-2 py-1 rounded z-10">
                    示例
                  </div>
                </>
              )}

              {/* 生成中遮罩 */}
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

            {/* 尺寸选择 */}
            <div className="mt-4">
              <div className="flex flex-wrap items-center gap-2">
                {sizeOptions.map(option => (
                  <button
                    key={option.value}
                    onClick={() => {
                      setSelectedSize(option.value);
                      if (!isHdSupported(option.value)) {
                        setSelectedResolution('1K');
                      }
                    }}
                    className={`flex items-center gap-2 px-2.5 py-2 rounded-lg border-2 transition-all ${
                      selectedSize === option.value
                        ? 'bg-purple-100 border-purple-500 text-purple-600'
                        : 'bg-white border-gray-200 text-gray-700 hover:border-purple-300'
                    }`}
                  >
                    <span
                      className={`rounded-sm ${
                        selectedSize === option.value
                          ? 'bg-purple-500'
                          : 'bg-gray-300'
                      }`}
                      style={{
                        width: option.displayWidth,
                        height: option.displayHeight,
                      }}
                    />
                    <span className="text-sm">{option.label}</span>
                    <span className="text-xs text-gray-500">{option.desc}</span>
                  </button>
                ))}

                {/* 分辨率切换 */}
                <div className="relative flex items-center rounded-lg p-1 ml-1 bg-white border-2 border-gray-200">
                  <div
                    className={`absolute top-1 bottom-1 rounded transition-all duration-200 ${
                      isHdSupported(selectedSize) ? 'bg-purple-500' : 'bg-gray-300'
                    }`}
                    style={{
                      width: 'calc(33.333% - 4px)',
                      left: selectedResolution === '1K' ? '4px' : selectedResolution === '2K' ? 'calc(33.333% + 2px)' : 'calc(66.666% + 0px)',
                    }}
                  />
                  {['1K', '2K', '4K'].map(res => (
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
                            ? 'text-white'
                            : 'text-gray-600 hover:text-gray-900'
                          : 'text-gray-400 cursor-not-allowed'
                      }`}
                    >
                      {res}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* 操作按钮 */}
            {resultImage && (
              <div className="flex justify-center gap-3 mt-4">
                <button
                  onClick={() => {
                    setPersonImage(null);
                    setPersonImageUrl(null);
                    setClothesImages([]);
                    setClothesImageUrls([]);
                    setResultImage(null);
                  }}
                  className="flex items-center gap-2 px-4 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 transition-colors"
                >
                  <CloudUploadOutlined />
                  <span>重新上传</span>
                </button>
                <button
                  onClick={handleDownload}
                  className="flex items-center gap-2 px-4 py-2 bg-gradient-to-r from-purple-500 to-indigo-600 text-white rounded-lg hover:shadow-lg transition-all"
                >
                  <DownloadOutlined />
                  <span>下载图片</span>
                </button>
              </div>
            )}
          </div>

          {/* 右侧控制区域 */}
          <div className="lg:w-[30%] flex flex-col gap-3">
            {/* 人物图片与姿态并排（均只上传一张） */}
            <div className="grid grid-cols-2 gap-3 items-start">
              {/* 上传组件 - 人物图片 */}
              <div className="bg-white rounded-xl p-3 shadow-sm">
                <div className="flex items-center justify-between gap-1 mb-2">
                  <h3 className="font-semibold text-gray-900 text-sm">人物图片</h3>
                  <button
                    type="button"
                    onClick={() => setPickerTarget('portrait')}
                    className="flex items-center gap-1 text-xs text-purple-600 hover:text-purple-700 px-1.5 py-1 rounded-md hover:bg-purple-50 shrink-0"
                  >
                    <DatabaseOutlined />
                    人物库
                  </button>
                </div>
                <div
                  className="relative h-[100px] rounded-xl border-2 border-dashed border-gray-300 hover:border-purple-400 transition-colors cursor-pointer overflow-hidden"
                  onClick={() => personInputRef.current?.click()}
                >
                  <input
                    ref={personInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/jpg"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) handlePersonUpload(file);
                      e.target.value = '';
                    }}
                  />
                  {personImage ? (
                    <img
                      src={personImage}
                      alt="人物图"
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <div className="flex flex-col items-center justify-center h-full">
                      <CloudUploadOutlined className="text-3xl text-purple-400 mb-2" />
                      <span className="text-gray-500 text-sm">上传真人照片</span>
                    </div>
                  )}
                  {personImage && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setPersonImage(null);
                        setPersonImageUrl(null);
                        setPersonAsset(null);
                      }}
                      className="absolute top-1.5 right-1.5 w-5 h-5 bg-black/50 rounded-full flex items-center justify-center text-white hover:bg-black/70"
                    >
                      <CloseOutlined className="text-xs" style={{ fontSize: '9px' }} />
                    </button>
                  )}
                </div>
                {personAsset && (
                  <p className="mt-1.5 text-[11px] text-purple-600 truncate" title={personAsset.title}>
                    <PictureOutlined className="mr-1" />
                    {personAsset.categoryName} · {personAsset.title}
                  </p>
                )}
              </div>

              {/* 姿态素材库 */}
              <div className="bg-white rounded-xl p-3 shadow-sm">
                <div className="flex items-center justify-between gap-1 mb-2">
                  <h3 className="font-semibold text-gray-900 text-sm">姿态</h3>
                  <button
                    type="button"
                    onClick={() => setPickerTarget('pose')}
                    className="flex items-center gap-1 text-xs text-purple-600 hover:text-purple-700 px-1.5 py-1 rounded-md hover:bg-purple-50 shrink-0"
                  >
                    <DatabaseOutlined />
                    姿态库
                  </button>
                </div>
                <div
                  className="relative h-[100px] rounded-xl border-2 border-dashed border-gray-300 hover:border-purple-400 transition-colors cursor-pointer overflow-hidden"
                  onClick={() => setPickerTarget('pose')}
                >
                  {poseAsset ? (
                    <div className="relative w-full h-full flex items-center justify-center p-1.5">
                      <img
                        src={poseAsset.thumbUrl || poseAsset.fullUrl || ''}
                        alt={poseAsset.title}
                        className="max-h-full max-w-full object-contain"
                      />
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setPoseAsset(null);
                        }}
                        className="absolute top-1.5 right-1.5 w-5 h-5 bg-black/50 rounded-full flex items-center justify-center text-white hover:bg-black/70"
                      >
                        <CloseOutlined className="text-xs" style={{ fontSize: '9px' }} />
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center h-full">
                      <ThunderboltOutlined className="text-2xl text-purple-400 mb-1" />
                      <span className="text-gray-500 text-sm">从姿态库选择</span>
                    </div>
                  )}
                </div>
                {poseAsset && (
                  <p className="mt-1.5 text-[11px] text-purple-600 truncate" title={poseAsset.title}>
                    <PictureOutlined className="mr-1" />
                    {poseAsset.categoryName} · {poseAsset.title}
                  </p>
                )}
              </div>
            </div>

            {/* 上传组件 - 衣服图片（多张叠加） */}
            <div className="bg-white rounded-xl p-4 shadow-sm">
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-semibold text-gray-900 text-sm">服装图片</h3>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPickerTarget('costume')}
                    className="flex items-center gap-1 text-xs text-purple-600 hover:text-purple-700 px-2 py-1 rounded-md hover:bg-purple-50"
                  >
                    <DatabaseOutlined />
                    服装库
                  </button>
                  {/*<span className="text-xs text-gray-400">最多5张</span>*/}
                </div>
              </div>
              <div
                className="relative h-[120px] rounded-xl border-2 border-dashed border-gray-300 hover:border-purple-400 transition-colors cursor-pointer overflow-hidden"
                onClick={() => clothesImageUrls.length < 5 && clothesInputRef.current?.click()}
              >
                <input
                  ref={clothesInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/jpg"
                  multiple
                  className="hidden"
                  onChange={(e) => handleClothesUpload(e.target.files)}
                />
                {costumeAsset ? (
                  <div className="relative w-full h-full flex items-center justify-center p-2">
                    <img
                      src={costumeAsset.thumbUrl || costumeAsset.fullUrl || ''}
                      alt={costumeAsset.title}
                      className="max-h-full max-w-full object-contain rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setCostumeAsset(null);
                      }}
                      className="absolute top-1.5 right-1.5 w-5 h-5 bg-black/50 rounded-full flex items-center justify-center text-white hover:bg-black/70"
                    >
                      <CloseOutlined className="text-xs" style={{ fontSize: '9px' }} />
                    </button>
                  </div>
                ) : clothesImages.length > 0 ? (
                  <div className="relative w-full h-full flex items-center justify-center p-2">
                    {/* 叠加显示 */}
                    {clothesImages.map((img, index) => (
                      <div
                        key={index}
                        className="absolute w-20 h-20 rounded-lg overflow-hidden border-2 border-white shadow-md transition-transform hover:scale-110 hover:z-20"
                        style={{
                          left: `${20 + index * 15}%`,
                          top: '50%',
                          transform: 'translateY(-50%)',
                          zIndex: clothesImages.length - index,
                        }}
                      >
                        <img src={img} alt={`服装${index + 1}`} className="w-full h-full object-cover" />
                        {/* 删除按钮 */}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRemoveClothes(index);
                          }}
                          className="absolute top-0.5 right-0.5 w-4 h-4 bg-black/50 rounded-full flex items-center justify-center text-white hover:bg-black/70"
                        >
                          <CloseOutlined className="text-xs" style={{ fontSize: '8px' }} />
                        </button>
                      </div>
                    ))}
                    {/* 上传中提示 */}
                    {uploadingClothesIndex !== null && (
                      <div className="absolute inset-0 bg-black/30 flex items-center justify-center z-30">
                        <LoadingOutlined className="text-white text-2xl" />
                      </div>
                    )}
                    {/* 继续上传按钮 */}
                    {clothesImages.length < 5 && uploadingClothesIndex === null && (
                      <div
                        className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-purple-500 text-white flex items-center justify-center hover:bg-purple-600 z-20"
                        onClick={(e) => {
                          e.stopPropagation();
                          clothesInputRef.current?.click();
                        }}
                      >
                        <PlusOutlined className="text-sm" />
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center h-full">
                    <CloudUploadOutlined className="text-3xl text-purple-400 mb-2" />
                    <span className="text-gray-500 text-sm">上传服装样图</span>
                  </div>
                )}
              </div>
              {costumeAsset && (
                <p className="mt-2 text-[11px] text-purple-600 truncate" title={costumeAsset.title}>
                  <PictureOutlined className="mr-1" />
                  {costumeAsset.categoryName} · {costumeAsset.title}
                </p>
              )}
            </div>

            {/* 提示词预览（默认折叠，点击三角展开） */}
            {(personAsset || costumeAsset || poseAsset) && (
              <div className="bg-white rounded-xl shadow-sm overflow-hidden">
                <button
                  type="button"
                  onClick={() => setPromptExpanded((v) => !v)}
                  className="w-full flex items-center justify-between gap-2 px-4 py-2.5 text-left hover:bg-gray-50 transition-colors"
                >
                  <span className="flex items-center gap-1.5 font-semibold text-gray-900 text-sm">
                    {promptExpanded ? <CaretDownOutlined className="text-[10px]" /> : <CaretRightOutlined className="text-[10px]" />}
                    提示词预览
                  </span>
                  {promptLoading && <LoadingOutlined className="text-purple-500 text-sm" />}
                </button>
                {promptExpanded && (
                  <div className="px-4 pb-3">
                    <div className="max-h-40 overflow-y-auto rounded-lg bg-gray-50 p-3 text-[11px] leading-relaxed text-gray-600 whitespace-pre-wrap">
                      {previewPrompt || '选择素材与风格后自动生成'}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* 一键换装按钮 */}
            <button
              onClick={handleSubmit}
              disabled={loading || !canSubmit}
              className={`w-full py-3 rounded-xl font-medium text-white transition-all flex items-center justify-center gap-2 ${
                loading || !canSubmit
                  ? 'bg-gray-300 cursor-not-allowed'
                  : 'bg-gradient-to-r from-purple-500 to-indigo-600 hover:shadow-lg hover:shadow-purple-500/30'
              }`}
            >
              {loading ? '处理中...' : !canSubmit ? (useMaterialMode ? '请选择人物素材' : '请上传人物和服装图片') : (
                <>
                  <span>一键换装</span>
                  <span className="flex items-center gap-1">
                    {modelPrice.toFixed(2)}
                    <img
                      src={rmbCircle}
                      alt="费用"
                      className={`w-4 h-4 ${loading || !canSubmit ? 'grayscale opacity-50' : ''}`}
                    />
                  </span>
                </>
              )}
            </button>

            {/* 功能介绍 */}
            <div className="bg-white rounded-xl p-4 shadow-sm">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="font-semibold text-gray-900 text-sm">AI 智能换装功能</h3>
                <div className="flex items-center gap-3">
                  <button
                    onClick={handleOpenHistory}
                    className="text-sm text-gray-500 hover:text-purple-600 flex items-center gap-1 whitespace-nowrap"
                  >
                    <HistoryOutlined />
                    生成历史
                  </button>
                  {/* 模型切换 */}
                  <div
                    onClick={() => !loading && setSelectedModel(selectedModel === 'gpt-image-2' ? 'gemini-2.5-flash-image' : 'gpt-image-2')}
                    className={`relative flex items-center w-[68px] h-7 rounded-full transition-colors ${
                      loading ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
                    } ${selectedModel === 'gpt-image-2' ? 'bg-purple-500' : 'bg-indigo-500'}`}
                  >
                    <span className={`absolute text-xs font-medium transition-all select-none ${
                      selectedModel === 'gpt-image-2'
                        ? 'left-2 text-white'
                        : 'left-8 text-white'
                    }`}>
                      {selectedModel === 'gpt-image-2' ? 'GPT' : 'Nano'}
                    </span>
                    <div className={`absolute w-5 h-5 bg-white rounded-full shadow transition-transform duration-300 ease-in-out ${
                      selectedModel === 'gpt-image-2'
                        ? 'translate-x-[2.75rem]'
                        : 'translate-x-1'
                    }`}/>
                  </div>
                </div>
              </div>

              {/* 画面风格 + 地点背景：同一行两个下拉 */}
              <div className="grid grid-cols-2 gap-2 mb-3">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-xs text-gray-500 whitespace-nowrap shrink-0" title="画面风格">
                    风格
                  </span>
                  <Select
                    value={styleCode}
                    onChange={setStyleCode}
                    size="small"
                    style={{ flex: '1 1 0%', minWidth: 0, maxWidth: '100%' }}
                    options={styles.map((s) => ({ value: s.code, label: s.name }))}
                    placeholder="画面风格"
                  />
                </div>
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-xs text-gray-500 whitespace-nowrap shrink-0" title="地点背景">
                    背景
                  </span>
                  <Select
                    value={sceneCode}
                    onChange={setSceneCode}
                    size="small"
                    style={{ flex: '1 1 0%', minWidth: 0, maxWidth: '100%' }}
                    options={scenes.map((s) => ({ value: s.code, label: s.name }))}
                    placeholder="地点背景"
                  />
                </div>
              </div>

              {/*<div className="grid grid-cols-3 gap-3 text-sm">*/}
              {/*  <div className="flex items-center gap-2 text-gray-600 whitespace-nowrap">*/}
              {/*    <span className="w-2 h-2 bg-purple-500 rounded-full shrink-0"></span>*/}
              {/*    多件服装组合*/}
              {/*  </div>*/}
              {/*  <div className="flex items-center gap-2 text-gray-600 whitespace-nowrap">*/}
              {/*    <span className="w-2 h-2 bg-purple-500 rounded-full shrink-0"></span>*/}
              {/*    自然贴合身形*/}
              {/*  </div>*/}
              {/*  <div className="flex items-center gap-2 text-gray-600 whitespace-nowrap">*/}
              {/*    <span className="w-2 h-2 bg-purple-500 rounded-full shrink-0"></span>*/}
              {/*    姿态智能匹配*/}
              {/*  </div>*/}
              {/*</div>*/}
            </div>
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
                  className="bg-gray-50 rounded-lg overflow-hidden cursor-pointer hover:bg-purple-50 hover:ring-2 hover:ring-purple-400 transition-all"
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
                    <p className="text-xs text-gray-600 truncate">{record.prompt || '智能换装'}</p>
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
                <img
                  src={ensureHttpsUrl(selectedHistory.resultImageUrl) || ''}
                  alt="生成结果"
                  className="max-h-[400px] object-contain rounded-lg cursor-zoom-in"
                  onClick={() => openLightbox(ensureHttpsUrl(selectedHistory.resultImageUrl))}
                />
                {selectedHistory.originalImageUrl && (
                  <div
                    className="absolute bottom-4 right-4 w-24 h-24 rounded-lg border-2 border-white shadow-lg overflow-hidden cursor-zoom-in"
                    onClick={() => openLightbox(ensureHttpsUrl(selectedHistory.originalImageUrl))}
                  >
                    <img
                      src={ensureHttpsUrl(selectedHistory.originalImageUrl) || ''}
                      alt="原图"
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}
              </div>
            )}
            <div className="flex items-center gap-4 mb-4 text-xs text-gray-500 flex-wrap">
              <span>提示词: {selectedHistory.prompt || '智能换装'}</span>
              {formatDuration(selectedHistory.duration) && (
                <span>耗时: {formatDuration(selectedHistory.duration)}</span>
              )}
              <span>时间: {formatDate(selectedHistory.createTime)}</span>
            </div>
            <button
              onClick={() => {
                if (selectedHistory) {
                  handleUseHistoryRecord(selectedHistory);
                }
              }}
              className="w-full py-2.5 bg-gradient-to-r from-purple-500 to-indigo-600 text-white rounded-lg font-medium hover:shadow-lg transition-all"
            >
              查看此记录
            </button>
          </div>
        )}
      </Modal>

      {/* 素材库选择器 */}
      <MaterialPickerModal
        open={pickerTarget !== null}
        groupType={pickerTarget ?? 'pose'}
        onClose={() => setPickerTarget(null)}
        onConfirm={handleMaterialSelect}
        title={
          pickerTarget === 'portrait'
            ? '人物素材库'
            : pickerTarget === 'costume'
              ? '服装素材库'
              : '姿态库'
        }
      />

      {/* 登录弹窗 */}
      <AuthModal
        isOpen={showAuthModal}
        onClose={() => setShowAuthModal(false)}
      />
    </div>
  );
}
