import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { IcpNumber } from '@/components/layout/Footer';
import { usePublicConfig } from '@/hooks/usePublicConfig';
import { rechargeApi, type RechargePackage } from '@/api';
import enhanceBf from '@/assets/media/enhance-bf.webp';
import eraserBf from '@/assets/media/eraser-bf.webp';
import retouchBf from '@/assets/media/retouch-bf.webp';
import tunerBf from '@/assets/media/tuner-bf.webp';
import outfitBf from '@/assets/media/outfit-bf.webp';
import demoBefore from '@/assets/image-enhance/before.jpg';
import demoAfter from '@/assets/image-enhance/after.jpg';
// 导入移除对比图
import peopleBefore from '@/assets/image-remove/obr-people-before.jpg';
import peopleAfter from '@/assets/image-remove/obr-people-after.jpg';
import textBefore from '@/assets/image-remove/obr-text-before.jpg';
import textAfter from '@/assets/image-remove/obr-text-after.jpg';
import watermarkBefore from '@/assets/image-remove/obr-watermark-before.jpg';
import watermarkAfter from '@/assets/image-remove/obr-watermark-after.jpg';
// 导入图像创作对比图
import createBefore from '@/assets/media/1.jpg';
import createAfter from '@/assets/media/2.jpg';
// 导入图像扩展对比图
import expandBefore from '@/assets/media/3.jpg';
import expandAfter from '@/assets/media/4.jpg';
// 导入背景移除对比图
import removeBefore from '@/assets/media/5.jpg';
import removeAfter from '@/assets/media/6.jpg';
// 导入智能美颜对比图
import beautyBefore from '@/assets/media/7.jpg';
import beautyAfter from '@/assets/media/8.jpg';
// 导入图像扩展对比图
import expand2Before from '@/assets/media/9.jpg';
import expand2After from '@/assets/media/10.jpg';
import logoImg from '@/assets/logo.png';
// 导入模型矩阵示例图
import modelImg1 from '@/assets/models/1.webp';
import modelImg2 from '@/assets/models/2.webp';
import modelImg3 from '@/assets/models/3.webp';
import modelImg4 from '@/assets/models/4.webp';
import modelImg5 from '@/assets/models/5.webp';
import modelImg6 from '@/assets/models/6.webp';
import modelImg7 from '@/assets/models/7.webp';
import {
  Wand2,
  Palette,
  Image,
  Scissors,
  Sparkles,
  Check,
  Expand,
  Smile,
  PenTool,
  Shirt,
  Music,
  Zap,
  ShieldCheck,
  Globe,
  Headphones,
  Rocket,
  ArrowRight,
  Plus,
  Minus,
  Camera,
  ChevronRight,
  ArrowUp,
} from 'lucide-react';

const featureCards = [
  {
    title: '图像创作',
    description: '发挥你的想象力尽情创作',
    icon: <Palette className="w-6 h-6" />,
    // gradient: 'from-blue-500 to-cyan-600',
    href: '/create',
    rotation: '-2deg',
    image: createBefore,
    hoverImage: createAfter,
  },
  {
    title: '图像扩展',
    description: '一键提升照片质量',
    icon: <Wand2 className="w-6 h-6" />,
    // gradient: 'from-amber-500 to-orange-600',
    href: '/expand',
    rotation: '-5deg',
    image: expandBefore,
    hoverImage: expandAfter,
  },
  {
    title: 'AI 背景移除',
    description: '智能识别主体，一键去除背景',
    icon: <Scissors className="w-6 h-6" />,
    // gradient: 'from-pink-500 to-rose-600',
    href: '/remove',
    rotation: '3deg',
    image: removeBefore,
    hoverImage: removeAfter,
  },
  {
    title: '智能美颜',
    description: 'AI 驱动的人像美容',
    icon: <Sparkles className="w-6 h-6" />,
    // gradient: 'from-violet-500 to-purple-600',
    href: '/beauty',
    rotation: '-3deg',
    image: beautyBefore,
    hoverImage: beautyAfter,
  },
  {
    title: '智能换装',
    description: '一键换装，秒变时尚达人',
    icon: <Expand className="w-6 h-6" />,
    // gradient: 'from-emerald-500 to-teal-600',
    href: '/clothes',
    rotation: '5deg',
    image: expand2Before,
    hoverImage: expand2After,
  },
];

const userPersonas = [
  {
    title: '摄影爱好者',
    description: '强大的 RAW 解码能力，一键处理 CR3、NEF 等格式文件，让每一张照片都呈现出专业级的画质效果。',
    color: 'bg-gradient-to-r from-am' +
      'ber-500 to-orange-500',
    icon: <Camera className="w-6 h-6" />,
  },
  {
    title: '内容创作者',
    description: '从智能背景移除到 AI 美颜，一站式解决图片处理需求，让你的内容更快更好地发布到各大平台。',
    color: 'bg-gradient-to-r from-pink-500 to-rose-500',
    icon: <Smile className="w-6 h-6" />,
  },
  {
    title: '电商卖家',
    description: '批量处理商品图片，智能抠图换背景，让你的产品展示更加专业，提升转化率。',
    color: 'bg-gradient-to-r from-violet-500 to-purple-500',
    icon: <Rocket className="w-6 h-6" />,
  },
];

const toolTabs = [
  { key: 'all', label: '全部工具' },
  { key: 'image', label: '图像工具' },
  { key: 'portrait', label: '人像工具' },
  { key: 'creative', label: '创作工具' },
];

// 仅展示已实现的功能，href 对应 App.tsx 中已注册的路由
const tools = [
  { key: 'enhance', name: '图像增强器', desc: '一键提升照片质量', icon: <Wand2 className="w-5 h-5" />, category: 'image', href: '/enhance', hot: true },
  { key: 'expand', name: 'AI 图像扩展器', desc: '智能扩展图片边界', icon: <Expand className="w-5 h-5" />, category: 'image', href: '/expand', new: true },
  { key: 'restore', name: '照片修复', desc: '修复老照片损伤', icon: <Image className="w-5 h-5" />, category: 'image', href: '/restore' },
  { key: 'remove', name: 'AI 物体移除器', desc: '智能移除不需要的元素', icon: <Scissors className="w-5 h-5" />, category: 'image', href: '/remove' },
  { key: 'matting', name: '背景移除器', desc: '一键抠图换背景', icon: <Palette className="w-5 h-5" />, category: 'image', href: '/matting', hot: true },
  { key: 'edit', name: '局部改图', desc: '涂抹区域智能重绘', icon: <PenTool className="w-5 h-5" />, category: 'image', href: '/edit', new: true },
  { key: 'beauty', name: 'AI 美颜', desc: '自然美颜效果', icon: <Sparkles className="w-5 h-5" />, category: 'portrait', href: '/beauty' },
  { key: 'clothes', name: '智能换装', desc: '一键换装秒变达人', icon: <Shirt className="w-5 h-5" />, category: 'portrait', href: '/clothes', new: true },
  { key: 'create', name: 'AI 生成创作', desc: '文字描述生成图片', icon: <Sparkles className="w-5 h-5" />, category: 'creative', href: '/create', hot: true },
  { key: 'music', name: '音乐封面', desc: '一键生成歌曲封面', icon: <Music className="w-5 h-5" />, category: 'creative', href: '/music', new: true },
];

const faqs = [
  {
    question: 'RAWIMG 是什么？',
    answer: 'RAWIMG 是一个 AI 驱动的在线图像处理平台，支持 RAW 格式解码、智能背景移除、AI 美颜、图像放大等专业功能，无需安装软件，打开浏览器即可使用。',
  },
  {
    question: '支持哪些 RAW 格式？',
    answer: '我们支持主流相机的 RAW 格式，包括 Canon (CR3/CR2)、Nikon (NEF)、Sony (ARW)、Fuji (RAF)、Panasonic (RW2) 等，覆盖 90% 以上的相机型号。',
  },
  {
    question: '如何计费？',
    answer: 'RAWIMG 采用余额计费：充值多少，到账多少余额，每次 AI 处理按实际消耗扣除对应金额，用多少扣多少，不做订阅捆绑。',
  },
  {
    question: '数据安全有保障吗？',
    answer: '我们采用端到端加密技术，所有上传的图片会在处理完成后自动删除，不会被保存或用于其他用途。您可以放心使用。',
  },
  {
    question: '如何充值余额？',
    answer: '登录后在充值页面选择充值套餐或使用卡密兑换，支付成功后余额即时到账，可在个人中心的钱包管理中查看余额与消费明细。',
  },
  {
    question: '余额会过期吗？',
    answer: '不会。充值得到的余额长期有效，未使用的余额不会被清零；您可以随时在消费记录中查看每一笔扣费明细。',
  },
];

const trustBadges = [
  { icon: <ShieldCheck className="w-8 h-8" />, label: '数据安全', desc: '端到端加密' },
  { icon: <Globe className="w-8 h-8" />, label: '全球加速', desc: 'CDN 分发' },
  { icon: <Zap className="w-8 h-8" />, label: '极速处理', desc: 'GPU 加速' },
  { icon: <Headphones className="w-8 h-8" />, label: '专业支持', desc: '7x24 小时' },
];

// 首页对比图配置
const heroDemoSlides = [
  { key: 'people', before: peopleBefore, after: peopleAfter, label: '人物移除' },
  { key: 'text', before: textBefore, after: textAfter, label: '文字移除' },
  { key: 'watermark', before: watermarkBefore, after: watermarkAfter, label: '水印移除' },
  { key: 'enhance', before: demoBefore, after: demoAfter, label: '图像增强' },
];

// 首页模型矩阵（模型名与 assets/models 下的示例图一一对应）
const landingModels = [
  { key: 'gpt-image-2', name: 'GPT Image 2', vendor: 'OpenAI', desc: '旗舰通用图像生成，构图与细节表现均衡', image: modelImg1 },
  { key: 'nano-banana-3', name: 'Nano Banana 3', vendor: 'Google', desc: '极速一致性编辑，秒级出图不等待', image: modelImg4 },
  { key: 'hunyuan-image-3', name: 'Hunyuan Image 3.0', vendor: 'Tencent', desc: '中文语义精准，图意表达自然流畅', image: modelImg5 },
  { key: 'gpt-image-25', name: 'GPT Image 2.5', vendor: 'OpenAI', desc: '文字渲染与多轮编辑能力全面升级', image: modelImg2 },
  { key: 'flux-31', name: 'FLUX 3.1', vendor: 'Black Forest Labs', desc: '写实质感与光影层次表现拉满', image: modelImg6 },
  { key: 'gpt-image-26', name: 'GPT Image 2.6', vendor: 'OpenAI', desc: '指令理解更强，复杂场景描述更精确', image: modelImg3 },
  { key: 'minimax-h3-image', name: 'MiniMax H3 Image', vendor: 'MiniMax', desc: '创意灵感无限，风格化表现惊艳', image: modelImg7 },
];

// 模型矩阵滚动参数（纵向自动滚动步长 = 卡片高度 + 间距）
const MODEL_CARD_HEIGHT = 64;
const MODEL_CARD_GAP = 8;
const MODEL_STEP = MODEL_CARD_HEIGHT + MODEL_CARD_GAP;
const MODEL_LIST_HEIGHT = 280;
// 自动滚动速度（px/s）
const MODEL_SCROLL_SPEED = 40;
// 大图相对「该行滚到视口中心」的提前量（秒）：整体切换比行到中心稍早
const MODEL_IMAGE_LEAD_SECONDS = 0.4;
// 名称列相对大图的滞后量（秒）：0 = 名称列与大图完全同步；正值 = 名称列更晚切换
const MODEL_NAME_LAG_SECONDS = 0;
// 以上两项换算成像素（= 秒 × 速度）
const MODEL_IMAGE_LEAD_PX = MODEL_IMAGE_LEAD_SECONDS * MODEL_SCROLL_SPEED;
const MODEL_NAME_LAG_PX = MODEL_NAME_LAG_SECONDS * MODEL_SCROLL_SPEED;

// CSS animations styles
const animationStyles = `
  @keyframes fade-in-up {
    from {
      opacity: 0;
      transform: translateY(20px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  @keyframes fade-in {
    from { opacity: 0; }
    to { opacity: 1; }
  }

  @keyframes scale-in {
    from {
      opacity: 0;
      transform: scale(0.9);
    }
    to {
      opacity: 1;
      transform: scale(1);
    }
  }

  @keyframes slide-in-left {
    from {
      opacity: 0;
      transform: translateX(-30px);
    }
    to {
      opacity: 1;
      transform: translateX(0);
    }
  }

  @keyframes slide-in-right {
    from {
      opacity: 0;
      transform: translateX(30px);
    }
    to {
      opacity: 1;
      transform: translateX(0);
    }
  }

  .animate-fade-in-up {
    animation: fade-in-up 0.6s ease-out forwards;
  }

  .animate-fade-in {
    animation: fade-in 0.5s ease-out forwards;
  }

  .animate-scale-in {
    animation: scale-in 0.4s ease-out forwards;
  }

  .animate-slide-in-left {
    animation: slide-in-left 0.5s ease-out forwards;
  }

  .animate-slide-in-right {
    animation: slide-in-right 0.5s ease-out forwards;
  }

  .animate-delay-100 { animation-delay: 0.1s; }
  .animate-delay-200 { animation-delay: 0.2s; }
  .animate-delay-300 { animation-delay: 0.3s; }
  .animate-delay-400 { animation-delay: 0.4s; }
  .animate-delay-500 { animation-delay: 0.5s; }
  .animate-delay-600 { animation-delay: 0.6s; }

  .opacity-0-initial { opacity: 0; }

  .scroll-animate {
    opacity: 0;
    transform: translateY(30px);
    transition: opacity 0.6s ease-out, transform 0.6s ease-out;
  }

  .scroll-animate.visible {
    opacity: 1;
    transform: translateY(0);
  }

  /* Feature Card hover animation */
  .feature-card-wrapper {
    position: relative;
    z-index: var(--z-index, 10);
    display: block;
    flex-shrink: 0;
  }

  .feature-card {
    display: block;
    transform: rotate(var(--rotation, 0deg)) scale(var(--scale, 1)) translateX(var(--translate-x, 0px));
    transition: transform 0.5s cubic-bezier(0.4, 0, 0.2, 1),
    box-shadow 0.5s cubic-bezier(0.4, 0, 0.2, 1);
    clip-path: inset(0 round 1rem);
  }

  /* ============ 模型矩阵动画 ============ */
  @keyframes model-fade-slide {
    from {
      opacity: 0;
      transform: translateY(12px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  @keyframes model-scan {
    0% {
      transform: translateY(-120px);
      opacity: 0;
    }
    12% {
      opacity: 1;
    }
    88% {
      opacity: 1;
    }
    100% {
      transform: translateY(120%);
      opacity: 0;
    }
  }

  @keyframes model-float {
    0%, 100% {
      transform: translate3d(0, 0, 0) scale(1);
    }
    50% {
      transform: translate3d(0, -18px, 0) scale(1.06);
    }
  }

  /* ---------- 模型矩阵：亮/暗主题自适应变量 ---------- */
  .model-matrix-section {
    /* 品牌色光晕强度 */
    --mm-glow: 0.20;
    /* 网格线颜色 */
    --mm-grid: rgba(15, 23, 42, 0.07);
    /* 高亮模型名渐变 */
    --mm-name-from: #ea5807;
    --mm-name-to: #d97706;
  }

  [data-theme='dark'] .model-matrix-section {
    --mm-glow: 0.07;
    --mm-grid: rgba(255, 255, 255, 0.05);
    --mm-name-from: #fde68a;
    --mm-name-to: #fb923c;
  }

  /* 模型列表上下渐隐（mask 方式，与底色无关，亮暗通用） */
  .model-matrix-list-fade {
    -webkit-mask-image: linear-gradient(to bottom, transparent, #000 24%, #000 76%, transparent);
    mask-image: linear-gradient(to bottom, transparent, #000 24%, #000 76%, transparent);
  }

  .model-scan-line {
    position: absolute;
    left: 0;
    right: 0;
    height: 140px;
    background: linear-gradient(to bottom, transparent, rgba(249, 115, 22, 0.22), transparent);
    animation: model-scan 6s linear infinite;
  }

  .model-float {
    animation: model-float 9s ease-in-out infinite;
  }
`;

// Inject styles
if (typeof document !== 'undefined') {
  const styleSheet = document.createElement('style');
  styleSheet.innerText = animationStyles;
  document.head.appendChild(styleSheet);
}

/**
 * 模型矩阵展示：左侧大图随模型自动切换，右侧模型名纵向自动滚动（可悬停暂停 / 点击跳转）
 */
function ModelMatrixShowcase() {
  const models = landingModels;
  const count = models.length;
  const cycle = count * MODEL_STEP;
  // 索引归一化到 [0, count)，防止越界取到 undefined 模型
  const wrapIndex = (i: number) => {
    if (!count || !Number.isFinite(i)) return 0;
    return ((i % count) + count) % count;
  };
  const trackRef = useRef<HTMLDivElement>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [imageIndex, setImageIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const scrollPosRef = useRef(0);
  const activeIndexRef = useRef(0);
  const imageIndexRef = useRef(0);
  const pausedRef = useRef(false);
  const tweenRef = useRef<{ from: number; to: number; start: number; dur: number } | null>(null);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  // 自动滚动主循环（requestAnimationFrame 驱动，保证动画与高亮完全同步）
  useEffect(() => {
    if (!count) return;
    let raf = 0;
    let last = performance.now();
    const speed = MODEL_SCROLL_SPEED; // px/s
    const reduceMotion = typeof window !== 'undefined'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion) pausedRef.current = true;

    const tick = (ts: number) => {
      const dt = Math.min(64, ts - last) / 1000;
      last = ts;

      const tween = tweenRef.current;
      if (tween) {
        const p = Math.min(1, (ts - tween.start) / tween.dur);
        const eased = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
        scrollPosRef.current = tween.from + (tween.to - tween.from) * eased;
        if (p >= 1) tweenRef.current = null;
      } else if (!pausedRef.current) {
        scrollPosRef.current += speed * dt;
      }

      // 无限循环：超过一个完整列表长度后回绕（列表渲染两份，视觉上无缝）
      if (scrollPosRef.current >= cycle) scrollPosRef.current -= cycle;
      else if (scrollPosRef.current < 0) scrollPosRef.current += cycle;

      // 渲染偏移 = 滚动位置 + 大图提前量 − 名称列滞后量（高亮卡始终居中于它所高亮的那一行）
      let offsetPos = scrollPosRef.current + MODEL_IMAGE_LEAD_PX - MODEL_NAME_LAG_PX;
      if (offsetPos < 0) offsetPos += cycle;
      else if (offsetPos >= cycle) offsetPos -= cycle;

      if (trackRef.current) {
        trackRef.current.style.transform = `translate3d(0, ${(-offsetPos).toFixed(2)}px, 0)`;
      }

      // 右侧名称列（当前高亮行）
      const centered = wrapIndex(Math.floor(offsetPos / MODEL_STEP));
      if (centered !== activeIndexRef.current) {
        activeIndexRef.current = centered;
        setActiveIndex(centered);
      }

      // 左侧大图（独立时序：相对名称列早 MODEL_IMAGE_LEAD_PX − MODEL_NAME_LAG_PX）
      const img = wrapIndex(Math.floor((scrollPosRef.current + MODEL_IMAGE_LEAD_PX) / MODEL_STEP));
      if (img !== imageIndexRef.current) {
        imageIndexRef.current = img;
        setImageIndex(img);
      }

      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [count, cycle]);

  // 点击模型名：平滑跳转到对应模型
  const handleSelectModel = (index: number) => {
    const cur = scrollPosRef.current;
    // 目标位置按同一套偏移换算，保证跳转后该行正好落在视口中心
    const target = index * MODEL_STEP - MODEL_IMAGE_LEAD_PX + MODEL_NAME_LAG_PX;
    let best = target;
    for (const k of [-1, 0, 1]) {
      const candidate = target + k * cycle;
      if (Math.abs(candidate - cur) < Math.abs(best - cur)) best = candidate;
    }
    if (best < 0) best += cycle;
    tweenRef.current = { from: cur, to: best, start: performance.now(), dur: 900 };
  };

  const currentModel = models[wrapIndex(imageIndex)] ?? models[0];
  const centeredModel = models[wrapIndex(activeIndex)] ?? models[0];

  return (
    <section
      className="model-matrix-section theme-halo relative pt-10 pb-16 px-4 overflow-hidden bg-white dot-pattern scroll-animate"
    >
      {/* 背景装饰：透明渐变，亮色 / 暗色主题均与上方区块自然衔接 */}
      <div
        className="pointer-events-none absolute -top-32 left-1/4 w-[520px] h-[520px] rounded-full blur-[130px] model-float"
        style={{ backgroundColor: 'rgba(249,115,22,var(--halo-glow))' }}
      />
      <div
        className="pointer-events-none absolute -bottom-40 right-0 w-[460px] h-[460px] rounded-full blur-[130px] model-float"
        style={{ backgroundColor: 'rgba(249,115,22,var(--halo-glow))', animationDelay: '-4s' }}
      />

      <div className="relative max-w-7xl mx-auto">
        {/* 标题 */}
        <div className="text-center mb-12">
          <h2 className="mt-5 text-2xl md:text-4xl font-bold text-gray-900">
            一套系统 ·{' '}
            <span
              className="bg-clip-text text-transparent"
              style={{ backgroundImage: 'linear-gradient(to right, var(--mm-name-from), var(--mm-name-to))' }}
            >
              支持多模型
            </span>
          </h2>
        </div>

        <div className="grid lg:grid-cols-[1.35fr_1fr] gap-8 lg:gap-10 items-center">
          {/* ======== 左侧：大图舞台 ======== */}
          <div className="relative">
            <div className="relative rounded-[32px] p-[2px] overflow-hidden bg-gray-200">
              {/* 旋转能量环 */}
              <div
                className="absolute opacity-90 animate-[spin_14s_linear_infinite]"
                style={{
                  inset: '-120%',
                  background:
                    'conic-gradient(from 0deg, rgba(249,115,22,0) 0deg, rgba(249,115,22,0.95) 55deg, rgba(253,224,71,0) 150deg, rgba(56,189,248,0) 360deg)',
                }}
              />

              {/* 模型示例图均为 16:9（1280x720），容器同比例以避免 object-cover 裁切 */}
              <div className="relative rounded-[30px] overflow-hidden bg-black aspect-[16/9] w-full">
                {/* 模型图片层 */}
                {models.map((model, index) => (
                  <img
                    key={model.key}
                    src={model.image}
                    alt={model.name}
                    loading="lazy"
                    draggable={false}
                    className={`absolute inset-0 w-full h-full object-cover transition-[opacity,transform,filter] duration-[900ms] ease-out ${
                      index === imageIndex
                        ? 'opacity-100 scale-100 blur-0'
                        : 'opacity-0 scale-[1.14] blur-[8px]'
                    }`}
                  />
                ))}

                {/* 扫描线 + 暗角 + 网格 */}
                <div className="pointer-events-none absolute inset-0 model-scan-line" />
                <div
                  className="pointer-events-none absolute inset-0 opacity-[0.16] mix-blend-overlay"
                  style={{
                    backgroundImage:
                      'repeating-linear-gradient(0deg, rgba(255,255,255,0.4) 0px, rgba(255,255,255,0.4) 1px, transparent 1px, transparent 4px)',
                  }}
                />
                <div
                  className="pointer-events-none absolute inset-0"
                  style={{
                    background: 'radial-gradient(120% 100% at 50% 45%, transparent 40%, rgba(0,0,0,0.82) 100%)',
                  }}
                />

                {/* 序号水印 */}
                <div className="pointer-events-none absolute right-4 top-2 text-[5rem] md:text-[7.5rem] font-black leading-none text-white/[0.07] select-none">
                  {String(imageIndex + 1).padStart(2, '0')}
                </div>

                {/* LIVE 徽标 */}
                <div className="absolute top-4 left-4 flex items-center gap-2 px-3 py-1.5 rounded-full bg-black/55 backdrop-blur-md border border-white/15">
                  <span className="relative flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-orange-400 opacity-75" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-orange-500" />
                  </span>
                  <span className="text-[10px] tracking-[0.25em] text-orange-200 font-medium">LIVE</span>
                </div>

                {/* 底部信息条 */}
                <div className="absolute inset-x-0 bottom-0 p-5 md:p-6 bg-gradient-to-t from-black/90 via-black/45 to-transparent">
                  <div className="flex items-end justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-[10px] uppercase tracking-[0.3em] text-orange-300/90">
                        {currentModel.vendor}
                      </div>
                      <div
                        key={currentModel.key}
                        className="mt-1 text-xl md:text-3xl font-display font-bold tracking-[0.02em] text-white truncate animate-[model-fade-slide_600ms_ease-out]"
                      >
                        {currentModel.name}
                      </div>
                      <div className="mt-1 text-xs md:text-sm text-white/60 truncate">
                        {currentModel.desc}
                      </div>
                    </div>
                    <div className="hidden sm:flex items-center gap-1.5 shrink-0">
                      {models.map((model, index) => (
                        <span
                          key={model.key}
                          className={`h-1.5 rounded-full transition-all duration-500 ${
                            index === imageIndex ? 'w-8 bg-gradient-to-r from-amber-300 to-orange-500' : 'w-1.5 bg-white/25'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* ======== 右侧：纵向自动滚动模型列表 ======== */}
          <div className="relative">
            <div className="flex items-center justify-between mb-4 px-1">
              <div className="flex items-center gap-2">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-orange-400 opacity-75" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-orange-500" />
                </span>
                <span className="text-xs tracking-[0.35em] uppercase text-gray-500">模型</span>
                <span className="text-[10px] text-gray-400">MODELS</span>
              </div>
              <span className="text-[11px] font-mono tabular-nums text-gray-500">
                {String(activeIndex + 1).padStart(2, '0')} / {String(count).padStart(2, '0')}
              </span>
            </div>

            {/* 仅在该列表框内悬停时暂停自动切换 */}
            <div
              className="relative rounded-2xl border border-gray-200 bg-gray-50 overflow-hidden"
              style={{ height: MODEL_LIST_HEIGHT }}
              onMouseEnter={() => setPaused(true)}
              onMouseLeave={() => setPaused(false)}
            >
              {/* 上下渐隐（mask 方案，与底色无关） */}
              <div className="absolute inset-0 overflow-hidden model-matrix-list-fade">
                <div
                  ref={trackRef}
                  className="absolute left-0 right-0 will-change-transform"
                  style={{ top: (MODEL_LIST_HEIGHT - MODEL_CARD_HEIGHT) / 2 }}
                >
                {[0, 1].map((copy) => (
                  <div key={copy} className="flex flex-col gap-2 pb-2">
                    {models.map((model, index) => {
                      const isActive = index === activeIndex;
                      return (
                        <button
                          key={`${copy}-${model.key}`}
                          type="button"
                          onClick={() => handleSelectModel(index)}
                          className={`flex items-center gap-3 w-full rounded-xl border px-3.5 text-left transition-all duration-500 cursor-pointer ${
                            isActive
                              ? 'h-16 border-orange-400/70 bg-gradient-to-r from-orange-500/25 via-orange-500/10 to-orange-500/0 shadow-[0_12px_40px_-14px_rgba(249,115,22,0.95)]'
                              : 'h-16 border-gray-100 bg-white opacity-60 hover:opacity-100 hover:border-gray-200'
                          }`}
                        >
                          <span
                            className={`text-[11px] font-mono tabular-nums shrink-0 ${
                              isActive ? 'text-orange-600' : 'text-gray-400'
                            }`}
                          >
                            {String(index + 1).padStart(2, '0')}
                          </span>
                          <span
                            className={`min-w-0 flex-1 truncate text-sm md:text-base font-semibold tracking-wide ${
                              isActive ? 'bg-clip-text text-transparent' : 'text-gray-700'
                            }`}
                            style={
                              isActive
                                ? { backgroundImage: 'linear-gradient(to right, var(--mm-name-from), var(--mm-name-to))' }
                                : undefined
                            }
                          >
                            {model.name}
                          </span>
                          <span
                            className={`shrink-0 text-[10px] uppercase tracking-wider ${
                              isActive ? 'text-orange-600' : 'text-gray-400'
                            }`}
                          >
                            {model.vendor}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ))}
                </div>
              </div>
            </div>

            {/* 进度条 + 当前模型 */}
            <div className="mt-5 h-1 w-full rounded-full bg-gray-200 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-orange-400 to-orange-600 transition-[width] duration-500"
                style={{ width: `${((activeIndex + 1) / count) * 100}%` }}
              />
            </div>
            <div className="mt-3 flex items-center justify-between px-1">
              <span className="text-[11px] text-gray-500">
                当前：<span className="text-orange-600">{centeredModel.name}</span>
              </span>
              <span className="text-[11px] text-gray-400">{paused ? '已暂停' : '自动滚动中'}</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export function LandingPage() {
  const navigate = useNavigate();
  const publicConfig = usePublicConfig();
  const [activeToolTab, setActiveToolTab] = useState('all');
  const [activePersona, setActivePersona] = useState(0);
  const [activeFaq, setActiveFaq] = useState<number | null>(null);
  const [heroLoaded, setHeroLoaded] = useState(false);
  const [hoveredFeatureIndex, setHoveredFeatureIndex] = useState<number | null>(null);
  const sectionsRef = useRef<(HTMLElement | null)[]>([]);
  const [sliderPosition, setSliderPosition] = useState(50);
  const [isDragging, setIsDragging] = useState(false);
  const sliderRef = useRef<HTMLDivElement>(null);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const [currentSlideIndex, setCurrentSlideIndex] = useState(0);
  const [rechargePackages, setRechargePackages] = useState<RechargePackage[]>([]);
  const [packagesLoading, setPackagesLoading] = useState(false);

  // 是否显示首页定价（充值）模块，由系统配置 show_pricing 控制
  const showPricing = (publicConfig?.showPricing ?? '').trim().toLowerCase() === 'true';

  useEffect(() => {
    // Hero loaded animation
    setTimeout(() => setHeroLoaded(true), 100);
  }, []);

  // 加载充值套餐（充值多少，到账多少余额）
  useEffect(() => {
    if (!showPricing) return;
    let mounted = true;
    setPackagesLoading(true);
    rechargeApi
      .getPackages()
      .then((packages) => {
        if (mounted) setRechargePackages(packages || []);
      })
      .catch(() => {
        if (mounted) setRechargePackages([]);
      })
      .finally(() => {
        if (mounted) setPackagesLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [showPricing]);

  // 幻灯片自动切换
  useEffect(() => {
    const interval = setInterval(() => {
      setCurrentSlideIndex((prev) => (prev + 1) % heroDemoSlides.length);
    }, 3000);
    return () => clearInterval(interval);
  }, []);

  // Scroll to top listener
  useEffect(() => {
    const scrollContainer = document.getElementById('scroll-container');
    if (!scrollContainer) return;

    const handleScroll = () => {
      setShowScrollTop(scrollContainer.scrollTop > 300);
    };

    scrollContainer.addEventListener('scroll', handleScroll);
    return () => scrollContainer.removeEventListener('scroll', handleScroll);
  }, []);

  const scrollToTop = () => {
    const scrollContainer = document.getElementById('scroll-container');
    if (scrollContainer) {
      scrollContainer.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  // Slider drag handlers
  const handleSliderMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleSliderTouchStart = () => {
    setIsDragging(true);
  };

  const handleMouseMove = useCallback((e: MouseEvent) => {
    if (!isDragging || !sliderRef.current) return;

    const rect = sliderRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const percentage = Math.max(0, Math.min(100, (x / rect.width) * 100));
    setSliderPosition(percentage);
  }, [isDragging]);

  const handleTouchMove = useCallback((e: TouchEvent) => {
    if (!isDragging || !sliderRef.current) return;

    const touch = e.touches[0];
    const rect = sliderRef.current.getBoundingClientRect();
    const x = touch.clientX - rect.left;
    const percentage = Math.max(0, Math.min(100, (x / rect.width) * 100));
    setSliderPosition(percentage);
  }, [isDragging]);

  const handleMouseUp = useCallback(() => {
    setIsDragging(false);
  }, []);

  // 监听鼠标事件
  useEffect(() => {
    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
    document.addEventListener('touchmove', handleTouchMove);
    document.addEventListener('touchend', handleMouseUp);
    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
      document.removeEventListener('touchmove', handleTouchMove);
      document.removeEventListener('touchend', handleMouseUp);
    };
  }, [handleMouseMove, handleMouseUp, handleTouchMove]);

  // Scroll animation observer（定价模块为异步渲染，需随 showPricing 变化重新监听）
  useEffect(() => {
    const scrollContainer = document.getElementById('scroll-container');
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('visible');
          }
        });
      },
      { threshold: 0.1, rootMargin: '0px 0px -50px 0px', root: scrollContainer }
    );

    const elements = document.querySelectorAll('.scroll-animate');
    elements.forEach((el) => observer.observe(el));

    return () => observer.disconnect();
  }, [showPricing]);

  const handleStartEdit = () => navigate('/create');
  const handleGoToGalleries = () => navigate('/galleries');
  const handleGoToRecharge = () => navigate('/profile/wallet');

  const filteredTools = activeToolTab === 'all'
    ? tools
    : tools.filter(t => t.category === activeToolTab);

  return (
    <div className="min-h-screen bg-[#F5F7FA] dot-pattern">
      {/* Hero Section */}
      <section className="pt-8 pb-16 px-4">
        <div className="max-w-7xl mx-auto">
          <div className="text-center max-w-4xl mx-auto mb-12">
            {/* Badge */}
            {/*<div className={`inline-flex items-center space-x-2 bg-amber-100 text-amber-700 px-4 py-2 rounded-full text-sm font-medium mb-6 transition-all duration-500 ${heroLoaded ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4'}`}>*/}
            {/*  <RocketOutlined className="transition-transform hover:rotate-12 duration-300" />*/}
            {/*  <span>AI 驱动的图像处理平台</span>*/}
            {/*</div>*/}

            {/* Headline */}
            <h1 className={`text-3xl md:text-5xl lg:text-6xl font-bold text-gray-900 mb-1.5 leading-tight transition-all duration-700 delay-200 ${heroLoaded ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-6'}`}>
              懂你的照片编辑器
            </h1>
            <h1 className={`text-3xl md:text-5xl lg:text-6xl font-bold text-gray-900 mb-6 leading-tight transition-all duration-700 delay-200 ${heroLoaded ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-6'}`}>
              <span className="bg-gradient-to-r from-amber-500 to-orange-600 bg-clip-text text-transparent">
                AI 让创作更简单
              </span>
            </h1>

            {/* Subheadline */}
            {/*<p className={`text-lg md:text-xl text-gray-600 mb-8 max-w-2xl mx-auto transition-all duration-700 delay-300 ${heroLoaded ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-6'}`}>*/}
            {/*  在线编辑 RAW 格式照片，智能背景移除、AI 修图、无损放大，专业级效果触手可及。*/}
            {/*</p>*/}
          </div>

          {/* Feature Cards - Rotated Layout */}
          <div className={`hidden md:flex justify-center gap-4 lg:gap-6 mb-20 transition-all duration-700 delay-400 ${heroLoaded ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-8'}`}>
            {featureCards.map((feature, index) => {
              const isHovered = hoveredFeatureIndex === index;
              const isLeft = hoveredFeatureIndex !== null && index < hoveredFeatureIndex;
              const isRight = hoveredFeatureIndex !== null && index > hoveredFeatureIndex;
              const distance = hoveredFeatureIndex !== null ? Math.abs(index - hoveredFeatureIndex) : 0;

              // 计算位移：距离越远位移越小
              let translateX = 0;
              if (isLeft) {
                translateX = -(50 / distance);
              } else if (isRight) {
                translateX = 50 / distance;
              }

              // 计算 transform
              const rotation = isHovered ? '0deg' : feature.rotation;
              const scale = isHovered ? 1.5 : 1;

              return (
                <div
                  key={feature.title}
                  className="feature-card-wrapper w-40 lg:w-48"
                  style={{
                    zIndex: isHovered ? 50 : 10 - index,
                  }}
                  onMouseEnter={() => setHoveredFeatureIndex(index)}
                  onMouseLeave={() => setHoveredFeatureIndex(null)}
                >
                  <Link
                    to={feature.href}
                    className="feature-card group relative w-full aspect-[3/4] bg-white cursor-pointer"
                    style={{
                      '--rotation': isHovered ? '0deg' : feature.rotation,
                      '--scale': isHovered ? 1.5 : 1,
                      '--translate-x': `${translateX}px`,
                    } as React.CSSProperties}
                  >
                    {/* Background Image Container */}
                    <div className="relative h-full w-full overflow-hidden rounded-2xl border-2 border-white bg-white shadow-[0_4px_32px_rgba(205,211,238,0.50)]">
                      {/* 默认图片（之前） */}
                      <img
                        src={feature.image}
                        alt={feature.title}
                        className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                      />
                      {/* Hover图片（之后） - 透明度渐变 */}
                      {feature.hoverImage && (
                        <img
                          src={feature.hoverImage}
                          alt={feature.title}
                          className="absolute inset-0 w-full h-full object-cover transition-opacity duration-500"
                          style={{ opacity: isHovered ? 1 : 0 }}
                        />
                      )}
                      {/* Content - 底部半透明背景 */}
                      <div className="absolute bottom-0 left-0 right-0 flex items-center justify-center h-8 w-full bg-[rgba(0,0,0,0.30)] backdrop-blur-md">
                        <h3 className="text-sm leading-none text-white lg:text-base">{feature.title}</h3>
                      </div>
                    </div>
                  </Link>
                </div>
              );
            })}
          </div>

          {/* Mobile Feature Cards */}
          <div className="md:hidden grid grid-cols-2 gap-4 mb-8">
            {featureCards.slice(0, 4).map((feature) => (
              <Link
                key={feature.title}
                to={feature.href}
                className="group relative aspect-[3/4] rounded-xl overflow-hidden shadow-md hover:shadow-lg transition-all cursor-pointer"
              >
                {/* Background Image */}
                <img
                  src={feature.image}
                  alt={feature.title}
                  className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                />
                {/* Content - 底部半透明背景 */}
                <div className="absolute bottom-0 left-0 right-0 flex items-center justify-center h-8 w-full bg-[rgba(0,0,0,0.30)] backdrop-blur-md transition-opacity duration-200">
                  <h3 className="text-sm leading-none text-white">{feature.title}</h3>
                </div>
              </Link>
            ))}
          </div>

          {/* CTA Buttons */}
          <div
            className={`relative flex flex-col sm:flex-row items-center justify-center gap-4 transition-all duration-700 delay-500 ${heroLoaded ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-6'}`}
            style={{ zIndex: 10 }}
          >
            <button
              onClick={handleStartEdit}
              className="w-full sm:w-auto px-8 py-4 bg-gradient-to-r from-amber-500 to-orange-600 text-white text-lg font-semibold rounded-full hover:shadow-xl hover:shadow-orange-500/30 hover:-translate-y-1 hover:scale-105 active:scale-95 transition-all duration-300 cursor-pointer"
            >
              开始创作
            </button>
            <button
              onClick={handleGoToGalleries}
              className="w-full sm:w-auto px-8 py-4 bg-white text-gray-700 text-lg font-semibold rounded-full border-2 border-gray-200 hover:border-orange-500 hover:text-orange-600 hover:-translate-y-1 hover:scale-105 active:scale-95 transition-all duration-300 cursor-pointer"
            >
              图集画廊
            </button>
          </div>

          {/* Trust Indicators */}
          <div className={`relative mt-10 flex flex-wrap items-center justify-center gap-6 text-gray-500 text-sm transition-all duration-700 delay-600 ${heroLoaded ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4'}`}>
            <div className="flex items-center space-x-2 hover:text-green-600 transition-colors duration-300">
              <Check className="w-4 h-4 text-green-500 transition-transform hover:scale-125 duration-300" />
              <span>AI 辅助</span>
            </div>
            <div className="flex items-center space-x-2 hover:text-green-600 transition-colors duration-300">
              <Check className="w-4 h-4 text-green-500 transition-transform hover:scale-125 duration-300" />
              <span>在线编辑</span>
            </div>
            <div className="flex items-center space-x-2 hover:text-green-600 transition-colors duration-300">
              <Check className="w-4 h-4 text-green-500 transition-transform hover:scale-125 duration-300" />
              <span>云端处理</span>
            </div>
          </div>
        </div>
      </section>

      {/* Model Matrix Showcase - 模型矩阵自动切换（位于「适合你的 AI 图像编辑器」区块之后） */}
      <ModelMatrixShowcase />

      {/* User Personas Section */}
      <section className="py-16 px-4 scroll-animate">
        <div className="max-w-7xl mx-auto">
          <h2 className="text-2xl md:text-4xl font-bold text-center text-gray-900 mb-12">
            适合你的 AI 图像编辑器
          </h2>

          <div className="flex flex-col lg:flex-row gap-8">
            {/* Image Preview - Before/After Comparison */}
            <div className="lg:w-2/3">
              <div
                ref={sliderRef}
                className="relative w-full rounded-2xl overflow-hidden bg-gray-200 shadow-lg select-none"
                style={{ aspectRatio: '16/10' }}
              >
                {/* 前图（处理后） */}
                <img
                  src={heroDemoSlides[currentSlideIndex].after}
                  alt="处理后"
                  className="absolute inset-0 w-full h-full object-cover transition-opacity duration-500"
                  draggable={false}
                />

                {/* 后图（原图）- 使用clip-path裁剪 */}
                <div
                  className="absolute inset-0 transition-opacity duration-500"
                  style={{ clipPath: `polygon(0 0, ${sliderPosition}% 0, ${sliderPosition}% 100%, 0 100%)` }}
                >
                  <img
                    src={heroDemoSlides[currentSlideIndex].before}
                    alt="原图"
                    className="w-full h-full object-cover"
                    draggable={false}
                  />
                </div>

                {/* 分割线 - 整个区域可拖动 */}
                <div
                  className="absolute top-0 bottom-0 w-8 -ml-4 cursor-ew-resize group"
                  style={{ left: `${sliderPosition}%` }}
                  onMouseDown={handleSliderMouseDown}
                  onTouchStart={handleSliderTouchStart}
                >
                  {/* 视觉分割线 */}
                  <div className="absolute top-0 bottom-0 left-1/2 w-0.5 bg-white shadow-lg -translate-x-1/2">
                    <div
                      className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-6 h-6 md:w-6 md:h-6 bg-white rounded-full shadow-lg flex items-center justify-center">
                      <svg viewBox="0 0 24 24" fill="currentColor"
                           className="w-3 h-3 md:w-5 md:h-5 rotate-90 text-gray-800">
                        <path fillRule="evenodd"
                              d="M11.47 4.72a.75.75 0 0 1 1.06 0l3.75 3.75a.75.75 0 0 1-1.06 1.06L12 6.31 8.78 9.53a.75.75 0 0 1-1.06-1.06l3.75-3.75Zm-3.75 9.75a.75.75 0 0 1 1.06 0L12 17.69l3.22-3.22a.75.75 0 1 1 1.06 1.06l-3.75 3.75a.75.75 0 0 1-1.06 0l-3.75-3.75a.75.75 0 0 1 0-1.06Z"
                              clipRule="evenodd"/>
                      </svg>
                    </div>
                  </div>
                </div>

                {/* 标签 */}
                <div className="absolute top-3 left-3 bg-black/50 text-white text-xs px-2 py-1 rounded">
                  原图
                </div>
                <div className="absolute top-3 right-3 bg-orange-500 text-white text-xs px-2 py-1 rounded transition-all duration-300">
                  {heroDemoSlides[currentSlideIndex].label}
                </div>

                {/* 幻灯片指示器 */}
                <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex gap-2">
                  {heroDemoSlides.map((slide, index) => (
                    <button
                      key={slide.key}
                      onClick={() => setCurrentSlideIndex(index)}
                      className={`w-2 h-2 rounded-full transition-all duration-300 cursor-pointer ${
                        index === currentSlideIndex
                          ? 'bg-orange-500 w-4'
                          : 'bg-white/60 hover:bg-white'
                      }`}
                    />
                  ))}
                </div>
              </div>
            </div>

            {/* Accordion Cards */}
            <div className="lg:w-1/3 flex flex-col gap-3">
              {userPersonas.map((persona, index) => (
                <div
                  key={persona.title}
                  className={`rounded-xl overflow-hidden transition-all duration-400 cursor-pointer ${
                    activePersona === index ? persona.color + ' text-white scale-[1.02] shadow-lg' : 'bg-gray-50 hover:bg-gray-100 hover:translate-x-1'
                  }`}
                  onClick={() => setActivePersona(index)}
                  style={{ transitionDelay: `${index * 100}ms` }}
                >
                  <div className="p-4 flex items-center justify-between">
                    <div className="flex items-center space-x-3">
                      <div className={`w-10 h-10 rounded-lg flex items-center justify-center transition-all duration-300 ${
                        activePersona === index ? 'bg-white/20 scale-110' : 'bg-white'
                      }`}>
                        <span className={activePersona === index ? 'text-white' : 'text-gray-600'}>{persona.icon}</span>
                      </div>
                      <h3 className="font-semibold">{persona.title}</h3>
                    </div>
                    <div className={`transition-transform duration-300 ${activePersona === index ? 'rotate-180' : ''}`}>
                      {activePersona === index ? <Minus className="w-4 h-4" /> : <Plus className="w-4 h-4 text-gray-400" />}
                    </div>
                  </div>
                  <div className={`overflow-hidden transition-all duration-500 ease-out ${
                    activePersona === index ? 'max-h-40 px-4 pb-4 opacity-100' : 'max-h-0 opacity-0'
                  }`}>
                    <p className={`text-sm ${activePersona === index ? 'text-white/90' : 'text-gray-600'}`}>
                      {persona.description}
                    </p>
                  </div>
                </div>
              ))}

              <button
                onClick={handleStartEdit}
                className="mt-4 w-full py-3 bg-gradient-to-r from-amber-500 to-orange-600 text-white rounded-full font-semibold hover:shadow-lg hover:shadow-orange-500/30 hover:-translate-y-1 hover:scale-105 active:scale-95 transition-all duration-300 cursor-pointer"
              >
                立即开始
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Tools Section */}
      <section className="py-16 px-4 bg-white dot-pattern scroll-animate">
        <div className="max-w-7xl mx-auto">
          <h2 className="text-2xl md:text-4xl font-bold text-center text-gray-900 mb-3">
            AI 驱动的创意工具
          </h2>
          <p className="text-center text-gray-500 mb-8">激发无限创意可能</p>

          {/* Tab Filters */}
          <div className="flex justify-center gap-2 mb-8 overflow-x-auto pb-2">
            {toolTabs.map((tab) => (
              <button
                key={tab.key}
                onClick={() => setActiveToolTab(tab.key)}
                className={`px-4 py-2 rounded-full text-sm font-medium whitespace-nowrap transition-all cursor-pointer ${
                  activeToolTab === tab.key
                    ? 'bg-white text-gray-900 shadow-md'
                    : 'bg-gray-100 text-gray-500 hover:bg-gray-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Tools Grid */}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
            {filteredTools.map((tool, index) => (
              <Link
                key={tool.key}
                to={tool.href}
                className="group bg-gray-100 hover:bg-orange-100 rounded-xl p-4 hover:-translate-y-1 hover:scale-[1.02] transition-all duration-300 cursor-pointer overflow-hidden"
                style={{ animationDelay: `${index * 50}ms` }}
              >
                <div className="flex justify-between items-start mb-3">
                  <div className="w-10 h-10 rounded-lg bg-gray-100 flex items-center justify-center text-gray-600 group-hover:bg-gradient-to-br group-hover:from-amber-500 group-hover:to-orange-600 group-hover:text-white group-hover:scale-110 transition-all duration-300">
                    {tool.icon}
                  </div>
                  <ArrowRight className="w-4 h-4 text-gray-300 group-hover:text-orange-500 group-hover:translate-x-1 transition-all duration-300" />
                </div>
                <h3 className="font-semibold text-gray-900 text-sm mb-1 group-hover:text-orange-600 transition-colors duration-300">{tool.name}</h3>
                <p className="text-xs text-gray-500">{tool.desc}</p>
                <div className="flex gap-1 mt-2">
                  {tool.hot && (
                    <span className="px-2 py-0.5 bg-red-100 text-red-600 text-xs rounded animate-pulse">热门</span>
                  )}
                  {tool.new && (
                    <span className="px-2 py-0.5 bg-green-100 text-green-600 text-xs rounded">新</span>
                  )}
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* Trust Badges */}
      <section className="py-12 px-4 bg-gray-50 dot-pattern scroll-animate">
        <div className="max-w-7xl mx-auto">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-8">
            {trustBadges.map((badge, index) => (
              <div
                key={badge.label}
                className="text-center group hover:-translate-y-1 transition-all duration-300"
                style={{ transitionDelay: `${index * 100}ms` }}
              >
                <div className="text-orange-500 mb-3 flex justify-center group-hover:scale-110 transition-transform duration-300">{badge.icon}</div>
                <h4 className="font-semibold text-gray-900 mb-1 group-hover:text-orange-600 transition-colors duration-300">{badge.label}</h4>
                <p className="text-sm text-gray-500">{badge.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Pricing Section - 充值多少，到账多少余额 */}
      {showPricing && (
        <section id="pricing" className="py-16 px-4 bg-white dot-pattern scroll-animate">
          <div className="max-w-7xl mx-auto">
            <div className="text-center mb-12">
              <h2 className="text-2xl md:text-4xl font-bold text-gray-900 mb-4">简单透明的定价</h2>
              <p className="text-gray-600">充值多少，到账多少余额，按实际使用扣除</p>
            </div>

            {rechargePackages.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 max-w-5xl mx-auto">
                {rechargePackages.map((pkg) => (
                  <div
                    key={pkg.id}
                    className={`relative rounded-2xl p-6 text-center transition-all duration-400 ${
                      pkg.recommended
                        ? 'bg-gradient-to-br from-amber-500 to-orange-600 text-white shadow-xl shadow-orange-500/20 hover:-translate-y-2 hover:scale-[1.02]'
                        : 'bg-gray-50 text-gray-900 hover:shadow-lg hover:-translate-y-2 hover:scale-[1.02]'
                    }`}
                  >
                    {pkg.recommended && (
                      <div className="absolute -top-3 left-1/2 -translate-x-1/2 bg-white text-orange-600 px-3 py-1 rounded-full text-xs font-semibold">
                        推荐
                      </div>
                    )}
                    <p className={`text-sm mb-2 ${pkg.recommended ? 'text-white/80' : 'text-gray-500'}`}>充值</p>
                    <div className="mb-4">
                      <span className="text-4xl font-bold">¥{Number(pkg.amount).toFixed(0)}</span>
                    </div>
                    <div className={`rounded-xl py-3 px-4 mb-4 ${pkg.recommended ? 'bg-white/15' : 'bg-white'}`}>
                      <p className={`text-xs mb-1 ${pkg.recommended ? 'text-white/80' : 'text-gray-500'}`}>到账余额</p>
                      <p className="text-xl font-bold">¥{Number(pkg.creditAmount).toFixed(2)}</p>
                      {Number(pkg.bonusAmount) > 0 && (
                        <p className={`text-xs mt-1 ${pkg.recommended ? 'text-white/90' : 'text-orange-500'}`}>
                          含赠送 ¥{Number(pkg.bonusAmount).toFixed(2)}
                        </p>
                      )}
                    </div>
                    <ul className={`space-y-2 mb-6 text-sm text-left ${pkg.recommended ? 'text-white/90' : 'text-gray-600'}`}>
                      <li className="flex items-center gap-2">
                        <Check className="w-4 h-4 flex-shrink-0" />
                        余额长期有效
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-4 h-4 flex-shrink-0" />
                        按次扣除，用多少扣多少
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-4 h-4 flex-shrink-0" />
                        消费明细随时可查
                      </li>
                    </ul>
                    <button
                      onClick={handleGoToRecharge}
                      className={`w-full py-3 rounded-full font-semibold transition-all duration-300 cursor-pointer ${
                        pkg.recommended
                          ? 'bg-white text-orange-600 hover:shadow-lg hover:bg-gray-100'
                          : 'border border-gray-200 hover:bg-orange-500 hover:text-white hover:border-orange-500'
                      }`}
                    >
                      立即充值
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="max-w-2xl mx-auto bg-gray-50 rounded-2xl p-8 text-center">
                <h3 className="text-xl font-semibold text-gray-900 mb-2">按需充值，余额永不过期</h3>
                <p className="text-gray-500 text-sm mb-6">
                  {packagesLoading ? '正在加载充值套餐…' : '充值多少，到账多少余额，每次处理按实际消耗扣除。'}
                </p>
                <button
                  onClick={handleGoToRecharge}
                  className="px-8 py-3 bg-gradient-to-r from-amber-500 to-orange-600 text-white rounded-full font-semibold hover:shadow-xl hover:shadow-orange-500/30 hover:-translate-y-1 transition-all duration-300 cursor-pointer"
                >
                  立即充值
                </button>
              </div>
            )}

            <p className="text-center text-sm text-gray-500 mt-8">
              充值余额可用于全部 AI 功能，支付成功后即时到账，可在个人中心查看消费明细。
            </p>
          </div>
        </section>
      )}

      {/* FAQ Section */}
      <section className="py-16 px-4 bg-white dot-pattern scroll-animate">
        <div className="max-w-3xl mx-auto">
          <h2 className="text-2xl md:text-4xl font-bold text-center text-gray-900 mb-10">常见问题</h2>

          <div className="space-y-3">
            {faqs.map((faq, index) => (
              <div
                key={index}
                className="bg-gray-100 rounded-xl overflow-hidden shadow-sm hover:shadow-md transition-all duration-300"
                style={{ transitionDelay: `${index * 50}ms` }}
              >
                <button
                  className="w-full flex items-center justify-between p-4 text-left cursor-pointer group"
                  onClick={() => setActiveFaq(activeFaq === index ? null : index)}
                >
                  <span className="font-medium text-gray-900 group-hover:text-orange-600 transition-colors duration-300">{faq.question}</span>
                  {activeFaq === index ? (
                    <Minus className="w-4 h-4 text-orange-500 transition-transform duration-300 rotate-0" />
                  ) : (
                    <Plus className="w-4 h-4 text-gray-400 group-hover:text-orange-500 group-hover:rotate-90 transition-all duration-300" />
                  )}
                </button>
                <div
                  className={`overflow-hidden transition-all duration-500 ease-out ${
                    activeFaq === index ? 'max-h-40 opacity-100' : 'max-h-0 opacity-0'
                  }`}
                >
                  <p className="px-4 pb-4 text-gray-600 text-sm">{faq.answer}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="py-16 px-4 bg-gradient-to-br from-amber-500 to-orange-600 scroll-animate">
        <div className="max-w-4xl mx-auto text-center">
          <h2 className="text-2xl md:text-4xl font-bold text-white mb-4">
            准备好开始创作了吗？
          </h2>
          <p className="text-white/90 mb-8 text-lg">
            立即免费体验，无需信用卡
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
            <button
              onClick={handleStartEdit}
              className="w-full sm:w-auto px-8 py-4 bg-white text-orange-600 text-lg font-semibold rounded-full hover:shadow-xl hover:-translate-y-1 hover:scale-105 active:scale-95 transition-all duration-300 cursor-pointer"
            >
              开始编辑
            </button>
            <button
              onClick={handleGoToGalleries}
              className="w-full sm:w-auto px-8 py-4 bg-transparent text-white text-lg font-semibold rounded-full border-2 border-white/30 hover:bg-white/10 hover:-translate-y-1 hover:scale-105 active:scale-95 transition-all duration-300 cursor-pointer"
            >
              浏览图集
            </button>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="bg-gray-900 text-gray-400 py-9 px-4">
        <div className="max-w-7xl mx-auto">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-8 mb-8">
            <div>
              <div className="flex items-center space-x-2 mb-4">
                <img
                  src={logoImg}
                  alt="RAWIMG"
                  className="w-8 h-8 rounded-lg object-cover"
                />
                <span className="text-xl font-bold text-white">RAWIMG</span>
              </div>
              <p className="text-sm text-gray-500">AI 驱动的图像处理平台</p>
            </div>
            <div>
              <h4 className="text-white font-semibold mb-4">产品</h4>
              <ul className="space-y-2 text-sm">
                <li><Link to="/editor" className="hover:text-white transition-colors cursor-pointer">编辑器</Link></li>
                <li><Link to="/galleries" className="hover:text-white transition-colors cursor-pointer">图集</Link></li>
                {showPricing && (
                  <li><a onClick={() => {
                    const container = document.getElementById('scroll-container');
                    const pricing = document.getElementById('pricing');
                    if (container && pricing) {
                      container.scrollTo({ top: pricing.offsetTop - 80, behavior: 'smooth' });
                    }
                  }} className="hover:text-white transition-colors cursor-pointer">定价</a></li>
                )}
              </ul>
            </div>
            <div>
              <h4 className="text-white font-semibold mb-4">工具</h4>
              <ul className="space-y-2 text-sm">
                <li><Link to="/editor" className="hover:text-white transition-colors cursor-pointer">RAW 解码</Link></li>
                <li><Link to="/matting" className="hover:text-white transition-colors cursor-pointer">背景移除</Link></li>
                <li><Link to="/editor" className="hover:text-white transition-colors cursor-pointer">AI 滤镜</Link></li>
              </ul>
            </div>
            <div>
              <h4 className="text-white font-semibold mb-4">支持</h4>
              <ul className="space-y-2 text-sm">
                <li><a href="#" className="hover:text-white transition-colors cursor-pointer">帮助中心</a></li>
                <li><a href="#" className="hover:text-white transition-colors cursor-pointer">联系我们</a></li>
                <li><a href="#" className="hover:text-white transition-colors cursor-pointer">隐私政策</a></li>
              </ul>
            </div>
          </div>
          <div className="border-t border-gray-800 pt-8 text-center text-sm">
            <p>&copy; 2026 RAWIMG. All rights reserved.</p>
            <IcpNumber className="mt-2 text-gray-500" />
          </div>
        </div>
      </footer>

      {/* Floating CTA Banner - Desktop Only */}
      {/*<div className="hidden lg:block fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-lg border-t border-gray-100 shadow-lg">*/}
      {/*  <div className="max-w-7xl mx-auto px-4 py-3 flex items-center justify-between">*/}
      {/*    <div className="flex items-center gap-4">*/}
      {/*      <div className="w-10 h-10 bg-gradient-to-br from-amber-500 to-orange-600 rounded-lg flex items-center justify-center hover:scale-110 transition-transform duration-300">*/}
      {/*        <span className="text-white font-bold text-lg">R</span>*/}
      {/*      </div>*/}
      {/*      <div>*/}
      {/*        <p className="font-semibold text-gray-900 text-sm">专业级图像处理，无需安装软件</p>*/}
      {/*        <p className="text-gray-500 text-xs">免费试用，无需信用卡</p>*/}
      {/*      </div>*/}
      {/*    </div>*/}
      {/*    <button*/}
      {/*      onClick={handleStartEdit}*/}
      {/*      className="px-6 py-2 bg-gradient-to-r from-amber-500 to-orange-600 text-white rounded-full font-medium hover:shadow-lg hover:shadow-orange-500/30 hover:-translate-y-0.5 hover:scale-105 active:scale-95 transition-all duration-300 cursor-pointer"*/}
      {/*    >*/}
      {/*      立即开始*/}
      {/*    </button>*/}
      {/*  </div>*/}
      {/*</div>*/}

      {/* Scroll to Top Button */}
      <button
        onClick={scrollToTop}
        className={`fixed right-16 z-50 w-12 h-12 rounded-full bg-gradient-to-br from-amber-500 to-orange-600 text-white shadow-lg hover:shadow-xl hover:shadow-orange-500/30 hover:-translate-y-1 hover:scale-110 active:scale-95 transition-all duration-300 cursor-pointer flex items-center justify-center ${
          showScrollTop
            ? 'opacity-100 translate-y-0 lg:bottom-16 bottom-6'
            : 'opacity-0 translate-y-4 pointer-events-none'
        }`}
      >
        <ArrowUp className="w-5 h-5" />
      </button>
    </div>
  );
}
