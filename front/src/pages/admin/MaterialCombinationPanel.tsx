import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Empty,
  Image,
  Popconfirm,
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

/** 最多可上传的素材图数量 */
const MAX_REFERENCE = 10;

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

/** 单品展示文案：颜色 · 名称（材质、款式） */
const itemLabel = (item: MaterialCombinationItem) => {
  const parts: string[] = [];
  if (item.color) parts.push(item.color);
  parts.push(item.name);
  let label = parts.join(' · ');
  const extra: string[] = [];
  if (item.material) extra.push(item.material);
  if (item.style) extra.push(item.style);
  if (extra.length > 0) label += `（${extra.join('、')}）`;
  return label;
};

export default function MaterialCombinationPanel() {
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

  // ---------- 生成 ----------
  const [generating, setGenerating] = useState(false);
  const [current, setCurrent] = useState<MaterialCombination | null>(null);
  const [confirming, setConfirming] = useState(false);
  const pollTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  // ---------- 历史记录 ----------
  const [records, setRecords] = useState<MaterialCombination[]>([]);
  const [recordLoading, setRecordLoading] = useState(false);
  const [pagination, setPagination] = useState({ current: 1, pageSize: 8, total: 0 });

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
      const { batchId } = await materialAdminApi.combinationGenerate({
        referenceUrls,
        images,
        selectedItems: selected,
      });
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
      const { batchId } = await materialAdminApi.combinationRegenerate(record.batchId);
      setCurrent({ ...record, batchId, status: 'running', error: undefined, imageUrl: undefined });
      pollStatus(batchId);
    } catch (error: any) {
      setGenerating(false);
      message.error(error?.msg || '重新生成失败');
    }
  };

  // ==================================================================
  // 历史记录
  // ==================================================================

  const loadRecords = useCallback(async (page = 1, size = 8) => {
    setRecordLoading(true);
    try {
      const result = await materialAdminApi.combinationRecords({ page, size });
      if (!mountedRef.current) return;
      setRecords(result?.records || []);
      setPagination({
        current: result?.current || page,
        pageSize: result?.size || size,
        total: result?.total || 0,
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
            {(record.referenceUrls || []).slice(0, 4).map((url) => (
              <Image
                key={url}
                src={addOssThumbnailStyle(url)}
                width={44}
                height={44}
                style={{ objectFit: 'cover', borderRadius: 4 }}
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
      width: 190,
      render: (_: unknown, record: MaterialCombination) => {
        const isBusy = record.status === 'pending' || record.status === 'running';
        return (
          <Space size={4} wrap>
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

  return (
    <div className="space-y-3 pt-1">
      <Alert
        type="info"
        showIcon
        banner
        message={`上传多张素材图 → DeepSeek 逐张解析服装单品 → 自由搭配 → 生成「模特隐身悬浮服装」素材（服装 ${GENERATION_RATIO} · ${GENERATION_SIZE.replace('x', '×')}）；生成结果不会自动入库，需手动确认。`}
      />

      {/* ---------------- 1. 上传素材图 ---------------- */}
      <Card size="small" title="1. 上传素材图">
        <div className="flex flex-wrap gap-3">
          {files
            .filter((f) => f.status === 'done' && !!f.url)
            .map((file) => (
              <div
                key={file.uid}
                className="relative w-20 h-20 rounded-lg overflow-hidden border-2 border-gray-200"
              >
                <img
                  src={file.thumbUrl || file.url}
                  alt={file.name}
                  draggable={false}
                  className="w-full h-full object-cover pointer-events-none"
                />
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
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
            {images.map((img) => (
              <div key={img.url} className="border border-gray-100 rounded-lg p-2">
                <div className="flex items-center gap-2 mb-2">
                  <Image
                    src={addOssThumbnailStyle(img.url)}
                    width={48}
                    height={48}
                    style={{ objectFit: 'cover', borderRadius: 4 }}
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-gray-700">素材图</div>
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
                      return (
                        <Checkbox
                          key={key}
                          checked={selectedKeys.has(key)}
                          onChange={() => toggleItem(img.url, item)}
                        >
                          <span className="text-xs">{itemLabel(item)}</span>
                        </Checkbox>
                      );
                    })}
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="mt-3 border-t border-gray-100 pt-3">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-medium text-gray-700">
                已选 {selected.length} 件单品
              </span>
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

      {/* ---------------- 生成记录 ---------------- */}
      <Card size="small" title="组合服装生成记录">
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
                description="暂无组合服装生成记录"
              />
            ),
          }}
        />
      </Card>
    </div>
  );
}
