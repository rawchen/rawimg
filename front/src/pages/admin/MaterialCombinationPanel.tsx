import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Empty,
  Image,
  Input,
  Modal,
  Popconfirm,
  Popover,
  Space,
  Spin,
  Table,
  Tag,
  Tooltip,
  Upload,
  message,
} from 'antd';
import {
  CheckCircleOutlined,
  CloseOutlined,
  DeleteOutlined,
  EditOutlined,
  InboxOutlined,
  LoadingOutlined,
  PictureOutlined,
  PlusOutlined,
  ReloadOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import {
  materialAdminApi,
  userApi,
  type MaterialCombination,
  type MaterialCombinationImage,
  type MaterialCombinationItem,
} from '@/api';
import { addOssThumbnailStyle } from '@/lib/utils';
import type { UploadFile, UploadProps } from 'antd';

/** 最多可上传的素材图数量（同时也是图像接口的参考图上限） */
const MAX_REFERENCE = 5;

/** 生成尺寸：服装 2:3 · 1024×1536 */
const GENERATION_SIZE = '1024x1536';
const GENERATION_RATIO = '2:3';

const STATUS_COLOR: Record<string, string> = {
  pending: 'default',
  running: 'processing',
  success: 'success',
  failed: 'error',
};

const STATUS_TEXT: Record<string, string> = {
  pending: '排队中',
  running: '生成中',
  success: '生成成功',
  failed: '生成失败',
};

/** 单品唯一键（同一张图内同名同色视为同一件） */
const itemKey = (sourceUrl: string | undefined, item: MaterialCombinationItem) =>
  `${sourceUrl || ''}||${item.name}||${item.color || ''}`;

/** 单品身份键（不含颜色，用于颜色编辑时定位，编辑颜色不会导致匹配失败） */
const itemIdentity = (sourceUrl: string | undefined, item: MaterialCombinationItem) =>
  `${sourceUrl || ''}||${item.name}`;

/** 单品展示文案：颜色（图案） · 名称（材质、款式） */
const itemLabel = (item: MaterialCombinationItem) => {
  const parts: string[] = [];
  if (item.color) {
    parts.push(item.pattern ? `${item.color}（${item.pattern}）` : item.color);
  } else if (item.pattern) {
    parts.push(item.pattern);
  }
  parts.push(item.name);
  let label = parts.join(' · ');
  const extra: string[] = [];
  if (item.material) extra.push(item.material);
  if (item.style) extra.push(item.style);
  if (extra.length > 0) label += `（${extra.join('、')}）`;
  return label;
};

/** 提取批次ID：兼容后端返回 { batchId } 或裸字符串两种形态 */
const pickBatchId = (res: unknown): string => {
  if (!res) return '';
  if (typeof res === 'string') return res;
  return (res as { batchId?: string }).batchId || '';
};

export default function MaterialCombinationPanel() {
  // ---------- 记录列表 ----------
  const [records, setRecords] = useState<MaterialCombination[]>([]);
  const [recordLoading, setRecordLoading] = useState(false);
  const [pagination, setPagination] = useState({ current: 1, pageSize: 10, total: 0 });

  // ---------- 搭配弹窗 ----------
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  /** 正在编辑的记录（新建时为 null） */
  const [editingRecord, setEditingRecord] = useState<MaterialCombination | null>(null);

  // ---------- 上传 ----------
  const [files, setFiles] = useState<UploadFile[]>([]);
  /** 上传名额计数（含上传中），多选时严格限制最多 MAX_REFERENCE 张 */
  const slotRef = useRef(0);
  /** 已被移除、但上传请求仍在进行中的文件 uid */
  const cancelledRef = useRef<Set<string>>(new Set());

  // ---------- 解析 ----------
  const [analyzing, setAnalyzing] = useState(false);
  /** 每张图解析出的一组服装单品 */
  const [images, setImages] = useState<MaterialCombinationImage[]>([]);
  /** 用户跨图自由搭配后勾选的服装单品 */
  const [selected, setSelected] = useState<MaterialCombinationItem[]>([]);
  /** 正在修正颜色/图案的单品（解析结果不准确时手动改） */
  const [editing, setEditing] = useState<{
    identity: string;
    sourceUrl: string;
    item: MaterialCombinationItem;
  } | null>(null);
  const [editDraft, setEditDraft] = useState<{ color: string; pattern: string }>({
    color: '',
    pattern: '',
  });

  // ---------- 生成 ----------
  const [generating, setGenerating] = useState(false);
  const [current, setCurrent] = useState<MaterialCombination | null>(null);
  const [confirming, setConfirming] = useState(false);
  const pollTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (pollTimerRef.current) window.clearTimeout(pollTimerRef.current);
    };
  }, []);

  /** 已上传完成的参考图地址 */
  const referenceUrls = useMemo(
    () => files.filter((f) => f.status === 'done' && !!f.url).map((f) => f.url as string),
    [files],
  );

  /** 是否还有图片在上传中 */
  const uploading = useMemo(() => files.some((f) => f.status !== 'done'), [files]);

  /** 已勾选单品的 key 集合 */
  const selectedKeys = useMemo(
    () => new Set(selected.map((item) => itemKey(item.sourceUrl, item))),
    [selected],
  );

  const clearPoll = useCallback(() => {
    if (pollTimerRef.current) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  // ==================================================================
  // 记录列表
  // ==================================================================

  const loadRecords = useCallback(async (page = 1, size = 10) => {
    setRecordLoading(true);
    try {
      const result = (await materialAdminApi.combinationRecords({ page, size })) as any;
      if (!mountedRef.current) return;
      // 后端返回 { content, totalElements, currentPage }，同时兼容 records/total/current 旧格式
      setRecords(result?.content || result?.records || []);
      setPagination({
        current: result?.currentPage || result?.current || page,
        pageSize: result?.size || size,
        total: result?.totalElements ?? result?.total ?? 0,
      });
    } catch (error: any) {
      message.error(error?.msg || '加载生成记录失败');
    } finally {
      setRecordLoading(false);
    }
  }, []);

  useEffect(() => {
    loadRecords(1, pagination.pageSize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ==================================================================
  // 上传
  // ==================================================================

  const handleBeforeUpload = async (file: File) => {
    if (slotRef.current >= MAX_REFERENCE) {
      message.warning(`素材图最多上传 ${MAX_REFERENCE} 张`);
      return Upload.LIST_IGNORE;
    }
    slotRef.current += 1;
    const uid = `${file.name}-${file.size}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setFiles((prev) => [...prev, { uid, name: file.name, status: 'uploading', url: '' }]);
    try {
      const url = await userApi.uploadImageToOss(file, 'material-ref/');
      // 上传期间被移除：丢弃结果，不占用名额
      if (cancelledRef.current.delete(uid)) {
        return Upload.LIST_IGNORE;
      }
      setFiles((prev) =>
        prev.map((f) =>
          f.uid === uid ? { ...f, status: 'done', url, thumbUrl: addOssThumbnailStyle(url) } : f,
        ),
      );
    } catch (error: any) {
      if (cancelledRef.current.delete(uid)) {
        return Upload.LIST_IGNORE;
      }
      slotRef.current = Math.max(0, slotRef.current - 1);
      setFiles((prev) => prev.filter((f) => f.uid !== uid));
      message.error(error?.msg || '素材图上传失败');
    }
    return Upload.LIST_IGNORE;
  };

  const handleRemove = (file: UploadFile) => {
    cancelledRef.current.add(file.uid);
    slotRef.current = Math.max(0, slotRef.current - 1);
    setFiles((prev) => prev.filter((f) => f.uid !== file.uid));
    // 该图已移除时，同时清掉它的解析结果与勾选
    setImages((prev) => prev.filter((img) => img.url !== file.url));
    setSelected((prev) => prev.filter((item) => item.sourceUrl !== file.url));
    return true;
  };

  const uploadProps: UploadProps = {
    multiple: true,
    accept: 'image/*',
    showUploadList: false,
    beforeUpload: handleBeforeUpload,
  };

  // ==================================================================
  // 解析
  // ==================================================================

  const handleAnalyze = async () => {
    if (referenceUrls.length === 0) {
      message.warning('请先上传素材图');
      return;
    }
    setAnalyzing(true);
    setCurrent(null);
    setSelected([]);
    try {
      const result = await materialAdminApi.combinationAnalyze(referenceUrls);
      const list = result?.images || [];
      // 把来源图补齐，便于后续按图分组渲染与拼接提示词
      setImages(
        list.map((img) => ({
          ...img,
          items: (img.items || []).map((item) => ({ ...item, sourceUrl: item.sourceUrl || img.url })),
        })),
      );
      const failed = list.filter((img) => img.error).length;
      if (failed > 0) {
        message.warning(`解析完成，其中 ${failed} 张图解析失败`);
      } else {
        message.success(`解析完成，共 ${list.length} 张图`);
      }
    } catch (error: any) {
      message.error(error?.msg || '素材解析失败');
    } finally {
      setAnalyzing(false);
    }
  };

  /** 勾选 / 取消勾选某张图里的某件单品 */
  const toggleItem = (sourceUrl: string, item: MaterialCombinationItem) => {
    const key = itemKey(sourceUrl, item);
    setSelected((prev) => {
      if (prev.some((one) => itemKey(one.sourceUrl, one) === key)) {
        return prev.filter((one) => itemKey(one.sourceUrl, one) !== key);
      }
      return [...prev, { ...item, sourceUrl }];
    });
  };

  /** 打开颜色/图案修正弹层 */
  const openItemEdit = (sourceUrl: string, item: MaterialCombinationItem) => {
    setEditing({ identity: itemIdentity(sourceUrl, item), sourceUrl, item });
    setEditDraft({ color: item.color || '', pattern: item.pattern || '' });
  };

  /** 保存颜色/图案修正：同时更新解析结果与已勾选列表 */
  const saveEdit = () => {
    if (!editing) return;
    const { identity, sourceUrl } = editing;
    const color = editDraft.color.trim();
    const pattern = editDraft.pattern.trim();
    setImages((prev) =>
      prev.map((img) => ({
        ...img,
        items: (img.items || []).map((one) =>
          itemIdentity(one.sourceUrl || img.url, one) === identity
            ? { ...one, color, pattern, sourceUrl }
            : one,
        ),
      })),
    );
    setSelected((prev) =>
      prev.map((one) =>
        itemIdentity(one.sourceUrl, one) === identity ? { ...one, color, pattern, sourceUrl } : one,
      ),
    );
    setEditing(null);
  };

  // ==================================================================
  // 生成
  // ==================================================================

  /** 轮询批次状态，直到生成结束 */
  const pollStatus = useCallback(
    async (batchId: string) => {
      clearPoll();
      const tick = async () => {
        try {
          const status = await materialAdminApi.combinationStatus(batchId);
          if (!mountedRef.current) return;
          setCurrent(status);
          if (status.status === 'pending' || status.status === 'running') {
            pollTimerRef.current = window.setTimeout(tick, 3000);
            return;
          }
          setGenerating(false);
          if (status.status === 'success') {
            message.success('组合服装生成完成，可手动确认入库');
          } else {
            message.error(status.error || '组合服装生成失败');
          }
          loadRecords(1, pagination.pageSize);
        } catch (error: any) {
          if (!mountedRef.current) return;
          setGenerating(false);
          message.error(error?.msg || '查询生成状态失败');
        }
      };
      await tick();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [clearPoll, pagination.pageSize],
  );

  const handleGenerate = async () => {
    if (selected.length === 0) {
      message.warning('请至少勾选一件服装单品');
      return;
    }
    setGenerating(true);
    try {
      const res = await materialAdminApi.combinationGenerate({
        referenceUrls,
        images,
        selectedItems: selected,
      });
      const batchId = pickBatchId(res);
      if (!batchId) {
        throw new Error('生成批次ID为空');
      }
      setCurrent({
        id: 0,
        batchId,
        status: 'running',
        size: GENERATION_SIZE,
        ratio: GENERATION_RATIO,
        selectedItems: selected,
      });
      pollStatus(batchId);
    } catch (error: any) {
      setGenerating(false);
      message.error(error?.msg || '组合服装生成提交失败');
    }
  };

  const handleConfirm = async (record: MaterialCombination) => {
    setConfirming(true);
    try {
      const updated = await materialAdminApi.combinationConfirm(record.batchId);
      setCurrent((prev) => (prev && prev.batchId === record.batchId ? updated : prev));
      message.success('已入库到「服装素材库 · 自定义」');
      loadRecords(pagination.current, pagination.pageSize);
    } catch (error: any) {
      message.error(error?.msg || '确认入库失败');
    } finally {
      setConfirming(false);
    }
  };

  const handleRegenerate = async (record: MaterialCombination) => {
    setGenerating(true);
    try {
      const res = await materialAdminApi.combinationRegenerate(record.batchId);
      const batchId = pickBatchId(res);
      if (!batchId) {
        throw new Error('生成批次ID为空');
      }
      setCurrent({ ...record, batchId, status: 'running', error: undefined, imageUrl: undefined });
      pollStatus(batchId);
    } catch (error: any) {
      setGenerating(false);
      message.error(error?.msg || '重新生成失败');
    }
  };

  const handleRemoveRecord = async (record: MaterialCombination) => {
    try {
      await materialAdminApi.removeCombination(record.id);
      message.success('记录已删除');
      loadRecords(pagination.current, pagination.pageSize);
    } catch (error: any) {
      message.error(error?.msg || '删除记录失败');
    }
  };

  // ==================================================================
  // 弹窗开关
  // ==================================================================

  /** 新建搭配：清空所有状态 */
  const openCreate = () => {
    clearPoll();
    setEditingRecord(null);
    setFiles([]);
    setImages([]);
    setSelected([]);
    setCurrent(null);
    setAnalyzing(false);
    setGenerating(false);
    slotRef.current = 0;
    cancelledRef.current = new Set();
    setWorkspaceOpen(true);
  };

  /** 编辑已有搭配：回填参考图、解析结果与已选单品 */
  const openEdit = (record: MaterialCombination) => {
    clearPoll();
    setEditingRecord(record);
    const urls = record.referenceUrls || [];
    setFiles(
      urls.map((url, index) => ({
        uid: `exist-${record.id}-${index}`,
        name: `参考图${index + 1}`,
        status: 'done',
        url,
        thumbUrl: addOssThumbnailStyle(url),
      })),
    );
    setImages(
      (record.images || []).map((img) => ({
        ...img,
        items: (img.items || []).map((item) => ({ ...item, sourceUrl: item.sourceUrl || img.url })),
      })),
    );
    setSelected((record.selectedItems || []).map((item) => ({ ...item })));
    setCurrent(record);
    setAnalyzing(false);
    setGenerating(false);
    slotRef.current = urls.length;
    cancelledRef.current = new Set();
    setWorkspaceOpen(true);
  };

  // ==================================================================
  // 渲染
  // ==================================================================

  const renderItemTags = (items?: MaterialCombinationItem[]) => {
    if (!items || items.length === 0) {
      return <span className="text-xs text-gray-400">-</span>;
    }
    return (
      <div className="flex flex-wrap gap-1">
        {items.map((item) => (
          <Tag key={itemKey(item.sourceUrl, item)} className="!m-0">
            {itemLabel(item)}
          </Tag>
        ))}
      </div>
    );
  };

  const recordColumns = [
    {
      title: '参考图',
      key: 'reference',
      width: 130,
      render: (_: unknown, record: MaterialCombination) => (
        <Image.PreviewGroup>
          <div className="flex flex-wrap gap-1">
            {(record.referenceUrls || []).slice(0, 4).map((url, index) => (
              <Image
                key={`${url}-${index}`}
                src={addOssThumbnailStyle(url)}
                width={44}
                height={44}
                style={{ objectFit: 'cover', borderRadius: 4 }}
                preview={{ mask: `图${index + 1}` }}
              />
            ))}
          </div>
        </Image.PreviewGroup>
      ),
    },
    {
      title: '搭配单品',
      key: 'items',
      render: (_: unknown, record: MaterialCombination) => renderItemTags(record.selectedItems),
    },
    {
      title: '结果',
      key: 'result',
      width: 90,
      render: (_: unknown, record: MaterialCombination) =>
        record.imageUrl ? (
          <Image
            src={record.imageUrl}
            width={56}
            height={84}
            style={{ objectFit: 'contain', borderRadius: 4 }}
            preview={{ mask: '查看' }}
          />
        ) : record.status === 'failed' ? (
          <Tooltip title={record.error || '生成失败'}>
            <PictureOutlined className="text-gray-300 text-xl" />
          </Tooltip>
        ) : (
          <Spin size="small" />
        ),
    },
    {
      title: '状态',
      key: 'status',
      width: 130,
      render: (_: unknown, record: MaterialCombination) => (
        <div className="flex flex-col gap-1 items-start">
          <Tag color={STATUS_COLOR[record.status] || 'default'}>
            {STATUS_TEXT[record.status] || record.status}
          </Tag>
          {record.confirmed && <Tag color="cyan">已入库</Tag>}
          {record.size && (
            <span className="text-xs text-gray-400">
              {record.ratio ? `${record.ratio} · ` : ''}
              {record.size.replace('x', '×')}
            </span>
          )}
        </div>
      ),
    },
    {
      title: '操作',
      key: 'action',
      width: 260,
      render: (_: unknown, record: MaterialCombination) => {
        const isBusy = record.status === 'pending' || record.status === 'running';
        return (
          <Space size={4} wrap>
            <Button size="small" type="link" icon={<EditOutlined />} onClick={() => openEdit(record)}>
              搭配
            </Button>
            <Button
              size="small"
              type="primary"
              icon={<CheckCircleOutlined />}
              disabled={record.status !== 'success' || record.confirmed || isBusy}
              loading={confirming && current?.batchId === record.batchId}
              onClick={() => handleConfirm(record)}
            >
              {record.confirmed ? '已入库' : '确认入库'}
            </Button>
            <Button
              size="small"
              icon={<ReloadOutlined />}
              disabled={isBusy}
              onClick={() => handleRegenerate(record)}
            >
              重新生成
            </Button>
            <Popconfirm
              title="确定要删除该生成记录吗？"
              description="仅删除生成记录，已入库的素材会保留。"
              onConfirm={() => handleRemoveRecord(record)}
              okText="确定"
              cancelText="取消"
            >
              <Button size="small" type="link" danger icon={<DeleteOutlined />} />
            </Popconfirm>
          </Space>
        );
      },
    },
  ];

  const workspace = (
    <div className="space-y-3">
      <Alert
        type="info"
        showIcon
        message={`上传素材图 → DeepSeek 逐张解析服装单品 → 自由搭配 → 生成「模特隐身悬浮服装」素材（服装 ${GENERATION_RATIO} · ${GENERATION_SIZE.replace('x', '×')}）；生成结果不会自动入库，需手动确认。`}
      />

      {/* ---------------- 1. 上传素材图 ---------------- */}
      <Card size="small" title="1. 上传素材图">
        <div className="flex flex-wrap gap-3">
          {files
            .filter((f) => f.status === 'done' && !!f.url)
            .map((file, index) => (
              <div
                key={file.uid}
                className="relative w-20 h-20 rounded-lg overflow-hidden border-2 border-gray-200"
              >
                <img
                  src={file.thumbUrl || file.url}
                  alt={`参考图${index + 1}`}
                  draggable={false}
                  className="w-full h-full object-cover pointer-events-none"
                />
                <div className="absolute left-0 top-0 bg-black/55 text-white text-[10px] px-1 rounded-br">
                  图{index + 1}
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    handleRemove(file);
                  }}
                  onMouseDown={(e) => e.stopPropagation()}
                  className="absolute top-1 right-1 w-5 h-5 bg-black/50 rounded-full flex items-center justify-center text-white hover:bg-black/70 z-10"
                  title="删除"
                >
                  <CloseOutlined className="text-xs" />
                </button>
              </div>
            ))}

          {files
            .filter((f) => f.status !== 'done')
            .map((file) => (
              <div
                key={file.uid}
                className="relative w-20 h-20 rounded-lg overflow-hidden border-2 border-gray-200 bg-gray-50 flex items-center justify-center"
              >
                <LoadingOutlined className="text-gray-400 text-lg" />
              </div>
            ))}

          <Upload {...uploadProps}>
            <div className="w-20 h-20 rounded-lg border-2 border-dashed border-gray-300 flex items-center justify-center cursor-pointer hover:border-orange-400 transition-colors">
              <PlusOutlined className="text-2xl text-gray-400" />
            </div>
          </Upload>
        </div>
        <p className="mt-1 text-xs text-gray-400">
          最多 {MAX_REFERENCE} 张，每张图会被单独解析成一组服装单品（衬衫 / 吊带 / 外套 / 短裙 / 裤子 / 袜子 / 丝袜…）。
          图上的序号即上传顺序，生成提示词会按「取自第N张图」的方式指定每一件单品的出处。
        </p>
        <Space className="mt-2">
          <Button
            type="primary"
            icon={<ThunderboltOutlined />}
            loading={analyzing}
            disabled={referenceUrls.length === 0 || analyzing || uploading}
            onClick={handleAnalyze}
          >
            {analyzing ? '解析中，请稍候…' : '解析服装素材'}
          </Button>
          {images.length > 0 && (
            <Button
              onClick={() => {
                setImages([]);
                setSelected([]);
                setCurrent(null);
              }}
            >
              清空解析结果
            </Button>
          )}
        </Space>
      </Card>

      {/* ---------------- 2. 自由搭配 ---------------- */}
      {images.length > 0 && (
        <Card size="small" title="2. 自由搭配（每张图单独解析一组单品，可跨图勾选）">
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {images.map((img) => {
              const imageIndex = referenceUrls.indexOf(img.url) + 1;
              return (
                <div key={img.url} className="border border-gray-100 rounded-lg p-2">
                  <div className="flex items-center gap-2 mb-2">
                    <Image
                      src={addOssThumbnailStyle(img.url)}
                      width={48}
                      height={48}
                      style={{ objectFit: 'cover', borderRadius: 4 }}
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-gray-700">
                        图{imageIndex > 0 ? imageIndex : '-'}
                      </div>
                      <div className="text-xs text-gray-400">
                        解析出 {img.items?.length || 0} 件单品
                      </div>
                    </div>
                  </div>
                  {img.error ? (
                    <div className="text-xs text-red-500">{img.error}</div>
                  ) : (img.items?.length || 0) === 0 ? (
                    <div className="text-xs text-gray-400">未识别到服装单品</div>
                  ) : (
                    <div className="flex flex-col gap-1">
                      {img.items!.map((item) => {
                        const key = itemKey(img.url, item);
                        const identity = itemIdentity(img.url, item);
                        return (
                          <div key={key} className="flex items-center justify-between gap-1">
                            <Checkbox
                              checked={selectedKeys.has(key)}
                              onChange={() => toggleItem(img.url, item)}
                            >
                              <span className="text-xs">{itemLabel(item)}</span>
                            </Checkbox>
                            <Popover
                              open={editing?.identity === identity}
                              onOpenChange={(open) => {
                                if (open) {
                                  openItemEdit(img.url, item);
                                } else {
                                  setEditing(null);
                                }
                              }}
                              trigger="click"
                              placement="leftTop"
                              content={
                                <div className="w-60 space-y-2">
                                  <div>
                                    <div className="text-xs text-gray-500 mb-1">
                                      颜色（多色请写全，如「白底红花」）
                                    </div>
                                    <Input
                                      size="small"
                                      value={editDraft.color}
                                      placeholder="白底红花"
                                      onChange={(e) =>
                                        setEditDraft((draft) => ({ ...draft, color: e.target.value }))
                                      }
                                    />
                                  </div>
                                  <div>
                                    <div className="text-xs text-gray-500 mb-1">
                                      图案（没有印花/条纹则留空）
                                    </div>
                                    <Input
                                      size="small"
                                      value={editDraft.pattern}
                                      placeholder="红色小碎花"
                                      onChange={(e) =>
                                        setEditDraft((draft) => ({ ...draft, pattern: e.target.value }))
                                      }
                                    />
                                  </div>
                                  <Space>
                                    <Button size="small" type="primary" onClick={saveEdit}>
                                      确定
                                    </Button>
                                    <Button size="small" onClick={() => setEditing(null)}>
                                      取消
                                    </Button>
                                  </Space>
                                </div>
                              }
                            >
                              <Tooltip title="修正颜色 / 图案">
                                <Button size="small" type="text" icon={<EditOutlined />} className="!px-1" />
                              </Tooltip>
                            </Popover>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="mt-3 border-t border-gray-100 pt-3">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-medium text-gray-700">已选 {selected.length} 件单品</span>
              {selected.map((item) => (
                <Tag
                  key={itemKey(item.sourceUrl, item)}
                  closable
                  onClose={() => toggleItem(item.sourceUrl || '', item)}
                >
                  {itemLabel(item)}
                </Tag>
              ))}
              {selected.length > 0 && (
                <Button size="small" type="link" onClick={() => setSelected([])}>
                  清空
                </Button>
              )}
            </div>
            <Button
              className="mt-2"
              type="primary"
              icon={<ThunderboltOutlined />}
              loading={generating}
              disabled={selected.length === 0 || generating}
              onClick={handleGenerate}
            >
              {generating ? '生成中，请稍候…' : '生成组合服装'}
            </Button>
            <span className="ml-2 text-xs text-gray-400">
              输出尺寸：服装 {GENERATION_RATIO} · {GENERATION_SIZE.replace('x', '×')}
            </span>
          </div>
        </Card>
      )}

      {/* ---------------- 3. 生成结果 ---------------- */}
      {current && (
        <Card size="small" title="3. 生成结果">
          <div className="flex gap-4">
            <div className="w-40 shrink-0">
              <div className="w-full aspect-[2/3] bg-gray-50 rounded overflow-hidden flex items-center justify-center border border-gray-100">
                {current.imageUrl ? (
                  <Image
                    src={current.imageUrl}
                    alt={current.title || '组合服装'}
                    width="100%"
                    height="100%"
                    style={{ objectFit: 'contain' }}
                    preview={false}
                  />
                ) : current.status === 'failed' ? (
                  <PictureOutlined className="text-gray-300 text-2xl" />
                ) : (
                  <Spin />
                )}
              </div>
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <Tag color={STATUS_COLOR[current.status] || 'default'}>
                  {STATUS_TEXT[current.status] || current.status}
                </Tag>
                {current.confirmed && <Tag color="cyan">已入库</Tag>}
                {current.size && (
                  <Tag>
                    {current.ratio ? `${current.ratio} · ` : ''}
                    {current.size.replace('x', '×')}
                  </Tag>
                )}
              </div>
              {current.title && (
                <div className="mt-2 text-sm font-medium text-gray-800">{current.title}</div>
              )}
              <div className="mt-2">{renderItemTags(current.selectedItems)}</div>
              {current.error && <div className="mt-2 text-xs text-red-500">{current.error}</div>}
              {current.prompt && (
                <details className="mt-2">
                  <summary className="text-xs text-gray-500 cursor-pointer">查看本次提示词</summary>
                  <pre className="mt-1 p-2 bg-gray-50 rounded text-xs text-gray-600 whitespace-pre-wrap break-all max-h-40 overflow-auto">
                    {current.prompt}
                  </pre>
                </details>
              )}
              <Space className="mt-3">
                <Button
                  type="primary"
                  icon={<CheckCircleOutlined />}
                  disabled={current.status !== 'success' || current.confirmed}
                  loading={confirming}
                  onClick={() => handleConfirm(current)}
                >
                  {current.confirmed ? '已入库' : '确认入库'}
                </Button>
                <Button
                  icon={<ReloadOutlined />}
                  disabled={generating || current.status === 'running'}
                  onClick={() => handleRegenerate(current)}
                >
                  重新生成
                </Button>
              </Space>
            </div>
          </div>
        </Card>
      )}
    </div>
  );

  return (
    <div className="space-y-3 pt-1">
      <Card
        size="small"
        title={
          <span className="flex items-center gap-2">
            <ThunderboltOutlined className="text-orange-500" />
            组合服装
          </span>
        }
        extra={
          <Space>
            <Button icon={<ReloadOutlined />} onClick={() => loadRecords(pagination.current, pagination.pageSize)}>
              刷新
            </Button>
            <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
              新建搭配
            </Button>
          </Space>
        }
      >
        <Table
          rowKey="id"
          size="small"
          columns={recordColumns as any}
          dataSource={records}
          loading={recordLoading}
          pagination={{
            current: pagination.current,
            pageSize: pagination.pageSize,
            total: pagination.total,
            showSizeChanger: false,
            showTotal: (total) => `共 ${total} 条`,
            onChange: (page) => loadRecords(page, pagination.pageSize),
          }}
          locale={{
            emptyText: (
              <Empty
                image={<InboxOutlined className="text-gray-300 text-3xl" />}
                description="暂无组合服装生成记录，点击右上角「新建搭配」开始"
              />
            ),
          }}
        />
      </Card>

      {/* ---------------- 搭配弹窗 ---------------- */}
      <Modal
        title={editingRecord ? '编辑搭配' : '新建搭配'}
        open={workspaceOpen}
        onCancel={() => setWorkspaceOpen(false)}
        width={1040}
        footer={null}
        destroyOnClose
        /* 点击遮罩 / 按 ESC 都不关闭，只能点右上角关闭，避免误触丢失已上传素材 */
        maskClosable={false}
        keyboard={false}
        closable
        styles={{ body: { maxHeight: '72vh', overflowY: 'auto' } }}
      >
        {workspace}
      </Modal>
    </div>
  );
}
