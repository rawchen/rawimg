import { useEffect, useState } from "react";
import { Modal, Input, Checkbox, message } from "antd";
import { galleryApi, GalleryPublishResult } from "@/api";
import { addOssThumbnailStyle } from "@/lib/utils";

interface PublishGalleryModalProps {
  open: boolean;
  onClose: () => void;
  /** 来源任务ID（生成后 / 生成历史），服务端据此取提示词、比例、模型 */
  taskId?: string | null;
  /** 提示词默认值 */
  prompt?: string | null;
  /** 图片URL列表 */
  imageUrls?: string[];
}

/**
 * 发布图集弹窗
 * 将 AI 图像创作的结果发布到公共图集列表
 */
export function PublishGalleryModal({
  open,
  onClose,
  taskId,
  prompt,
  imageUrls,
}: PublishGalleryModalProps) {
  const [title, setTitle] = useState("");
  const [editPrompt, setEditPrompt] = useState("");
  /** 是否一并存储参考图（默认勾选） */
  const [storeReferenceImages, setStoreReferenceImages] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<GalleryPublishResult | null>(null);

  useEffect(() => {
    if (open) {
      setTitle("");
      setEditPrompt(prompt ?? "");
      setStoreReferenceImages(true);
      setResult(null);
    }
  }, [open, prompt]);

  const handlePublish = async () => {
    setSubmitting(true);
    try {
      const res = await galleryApi.publishGallery({
        taskId: taskId || undefined,
        imageUrls: imageUrls && imageUrls.length > 0 ? imageUrls : undefined,
        title: title.trim() || undefined,
        prompt: editPrompt.trim() || undefined,
        storeReferenceImages,
      });
      setResult(res);
      message.success(
        res.duplicated ? "该作品此前已发布，已为你打开原图集" : "发布成功，已同步到公共图集列表",
      );
    } catch (error: any) {
      message.error(error.message || "发布失败");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title="发布图集"
      open={open}
      onCancel={onClose}
      width={520}
      footer={null}
      destroyOnClose
    >
      {result ? (
        <div className="py-2">
          <div className="flex items-center gap-3 bg-green-50 border border-green-200 rounded-lg p-3 mb-4">
            <img
              src={addOssThumbnailStyle(result.coverUrl)}
              alt="图集封面"
              className="w-16 h-16 rounded-lg object-cover"
            />
            <div className="text-sm text-green-700">
              {result.duplicated
                ? "该作品已发布过，未重复创建图集"
                : "发布成功，已出现在公共图集列表中"}
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-gray-300 text-sm text-gray-700 hover:bg-gray-50"
            >
              关闭
            </button>
            <a
              href={`/id/${result.galleryId}`}
              target="_blank"
              rel="noreferrer"
              className="px-4 py-2 rounded-lg bg-black text-white text-sm font-medium hover:bg-gray-800 transition-colors"
            >
              查看图集
            </a>
          </div>
        </div>
      ) : (
        <div className="py-2">
          <div className="mb-4">
            <label className="block text-sm font-medium text-gray-700 mb-1">
              标题
              <span className="text-gray-400 font-normal ml-1">（选填，留空自动生成）</span>
            </label>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="给这张图集起个名字"
              maxLength={100}
              showCount
            />
          </div>

          <div className="mb-4">
            <label className="block text-sm font-medium text-gray-700 mb-1">
              提示词
              <span className="text-gray-400 font-normal ml-1">
                （将展示在图集列表中，可编辑）
              </span>
            </label>
            <Input.TextArea
              value={editPrompt}
              onChange={(e) => setEditPrompt(e.target.value)}
              placeholder="描述这张图的创作提示词"
              autoSize={{ minRows: 3, maxRows: 8 }}
              maxLength={2000}
            />
          </div>

          <div className="mb-4">
            <Checkbox
              checked={storeReferenceImages}
              onChange={(e) => setStoreReferenceImages(e.target.checked)}
            >
              <span className="text-sm text-gray-700">存储参考图</span>
              <span className="text-xs text-gray-400 ml-1">
                （勾选后确认发布时参考图将一并发布到图集）
              </span>
            </Checkbox>
          </div>

          <p className="text-xs text-gray-400 mb-4">
            发布后作品将出现在公共图集列表中，所有人都可以看到并浏览。
          </p>

          <div className="flex justify-end gap-2">
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-gray-300 text-sm text-gray-700 hover:bg-gray-50"
            >
              取消
            </button>
            <button
              onClick={handlePublish}
              disabled={submitting}
              className="px-4 py-2 rounded-lg bg-black text-white text-sm font-medium hover:bg-gray-800 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {submitting ? "发布中..." : "确认发布"}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
