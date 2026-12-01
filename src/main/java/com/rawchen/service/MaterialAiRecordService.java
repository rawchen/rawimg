package com.rawchen.service;

import com.alibaba.fastjson.JSON;
import com.alibaba.fastjson.JSONArray;
import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.rawchen.dto.PageResponse;
import com.rawchen.entity.MaterialAiRecord;
import com.rawchen.entity.MaterialAiRecordItem;
import com.rawchen.mapper.MaterialAiRecordItemMapper;
import com.rawchen.mapper.MaterialAiRecordMapper;
import com.rawchen.vo.MaterialAiRecordDetailVO;
import com.rawchen.vo.MaterialAiRecordItemVO;
import com.rawchen.vo.MaterialAiRecordVO;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.stream.Collectors;

/**
 * 素材库 AI 生成记录服务。
 * <p>
 * 一次 AI 生成（一组参考图）= 一条记录 {@link MaterialAiRecord}；
 * 每条记录下按素材类型保存每次生成的结果 {@link MaterialAiRecordItem}，
 * 重新生成会追加新行，旧行作为历史保留。
 *
 * @author RawChen
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class MaterialAiRecordService {

    private final MaterialAiRecordMapper recordMapper;

    private final MaterialAiRecordItemMapper itemMapper;

    /**
     * 素材类型中文名
     */
    private static final List<String[]> TARGET_LABELS = Arrays.asList(
            new String[]{"portrait", "人物素材库（人脸）"},
            new String[]{"costume", "服装素材库（写实）"},
            new String[]{"pose", "姿态库"}
    );

    // ------------------------------------------------------------------
    // 写入
    // ------------------------------------------------------------------

    /**
     * 创建一条生成记录（批次头）。
     *
     * @param batchId       批次ID
     * @param referenceUrls 原始参考图URL列表
     * @param model         图像模型
     * @param targets       生成类型
     * @return 记录ID
     */
    public Long createRecord(String batchId, List<String> referenceUrls, String model, List<String> targets) {
        MaterialAiRecord record = new MaterialAiRecord();
        record.setBatchId(batchId);
        record.setReferenceUrls(toJson(referenceUrls));
        record.setReferenceCount(referenceUrls == null ? 0 : referenceUrls.size());
        record.setModel(model);
        record.setTargets(toJson(targets));
        record.setStatus("running");
        record.setTotal(targets == null ? 0 : targets.size());
        record.setCompleted(0);
        record.setConfirmedCount(0);
        recordMapper.insert(record);
        return record.getId();
    }

    /**
     * 追加一条生成明细。
     * <p>
     * 首次生成与每次重新生成各追加一行，形成该素材类型的历史记录。
     *
     * @param recordId 记录ID
     * @param batchId  批次ID
     * @param target   素材类型
     * @param genRound 第几次生成（1=首次）
     * @return 明细ID
     */
    public Long createItem(Long recordId, String batchId, String target, int genRound) {
        MaterialAiRecordItem item = new MaterialAiRecordItem();
        item.setRecordId(recordId);
        item.setBatchId(batchId);
        item.setTarget(target);
        item.setGenRound(genRound);
        item.setStatus("running");
        item.setConfirmed(0);
        itemMapper.insert(item);
        return item.getId();
    }

    /**
     * 更新生成明细结果。
     *
     * @param itemId    明细ID
     * @param status    状态: success/failed
     * @param title     标题
     * @param imageUrl  预览图URL
     * @param originUrl 原图URL
     * @param extra     标签JSON
     * @param error     失败原因
     * @param costMs    耗时（毫秒）
     */
    public void updateItemResult(Long itemId, String status, String title, String imageUrl, String originUrl,
                                 String extra, String error, Long costMs) {
        if (itemId == null) {
            return;
        }
        MaterialAiRecordItem item = new MaterialAiRecordItem();
        item.setId(itemId);
        item.setStatus(status);
        item.setTitle(title);
        item.setImageUrl(imageUrl);
        item.setOriginUrl(originUrl);
        item.setExtra(extra);
        item.setErrorMsg(error);
        item.setCostMs(costMs);
        itemMapper.updateById(item);
    }

    /**
     * 标记明细已确认入库。
     *
     * @param itemId  明细ID
     * @param assetId 入库后的素材ID
     */
    public void markItemConfirmed(Long itemId, Long assetId) {
        if (itemId == null) {
            return;
        }
        MaterialAiRecordItem item = new MaterialAiRecordItem();
        item.setId(itemId);
        item.setConfirmed(1);
        item.setAssetId(assetId);
        itemMapper.updateById(item);
    }

    /**
     * 更新批次进度。
     *
     * @param recordId      记录ID
     * @param status        批次状态
     * @param completed     已完成数
     * @param confirmedCount 已确认入库数
     */
    public void updateRecordProgress(Long recordId, String status, int completed, int confirmedCount) {
        if (recordId == null) {
            return;
        }
        MaterialAiRecord record = new MaterialAiRecord();
        record.setId(recordId);
        record.setStatus(status);
        record.setCompleted(completed);
        record.setConfirmedCount(confirmedCount);
        recordMapper.updateById(record);
    }

    // ------------------------------------------------------------------
    // 删除
    // ------------------------------------------------------------------

    /**
     * 删除一条生成记录（逻辑删除，同时删除其下所有生成明细）。
     * <p>
     * 仅删除记录本身，已确认入库的素材不受影响，仍可在素材库中管理。
     *
     * @param id 记录ID
     */
    public void remove(Long id) {
        if (id == null) {
            return;
        }
        recordMapper.deleteById(id);
        itemMapper.delete(Wrappers.<MaterialAiRecordItem>lambdaQuery()
                .eq(MaterialAiRecordItem::getRecordId, id));
    }

    /**
     * 批量删除生成记录（逻辑删除，同时删除其下所有生成明细）。
     *
     * @param ids 记录ID列表
     */
    public void removeBatch(List<Long> ids) {
        if (ids == null || ids.isEmpty()) {
            return;
        }
        for (Long id : ids) {
            remove(id);
        }
    }

    // ------------------------------------------------------------------
    // 查询
    // ------------------------------------------------------------------

    /**
     * 分页查询生成记录。
     *
     * @param page 页码（从1开始）
     * @param size 每页条数
     * @return 分页结果
     */
    public PageResponse<MaterialAiRecordVO> page(int page, int size) {
        int current = Math.max(page, 1);
        int pageSize = Math.min(Math.max(size, 1), 100);
        IPage<MaterialAiRecord> result = recordMapper.selectPage(new Page<>(current, pageSize),
                Wrappers.<MaterialAiRecord>lambdaQuery().orderByDesc(MaterialAiRecord::getId));
        return PageResponse.of(result, (int) result.getCurrent(), this::toVO);
    }

    /**
     * 查询生成记录明细（含各素材类型的历史生成结果）。
     *
     * @param id 记录ID
     * @return 明细，不存在时返回 null
     */
    public MaterialAiRecordDetailVO detail(Long id) {
        MaterialAiRecord record = recordMapper.selectById(id);
        if (record == null) {
            return null;
        }
        MaterialAiRecordDetailVO vo = new MaterialAiRecordDetailVO();
        fillRecord(vo, record);
        List<MaterialAiRecordItem> items = itemMapper.selectList(Wrappers.<MaterialAiRecordItem>lambdaQuery()
                .eq(MaterialAiRecordItem::getRecordId, id)
                .orderByAsc(MaterialAiRecordItem::getTarget)
                .orderByDesc(MaterialAiRecordItem::getGenRound)
                .orderByDesc(MaterialAiRecordItem::getId));
        vo.setItems(items.stream().map(this::toItemVO).collect(Collectors.toList()));
        return vo;
    }

    // ------------------------------------------------------------------
    // 转换
    // ------------------------------------------------------------------

    private MaterialAiRecordVO toVO(MaterialAiRecord record) {
        MaterialAiRecordVO vo = new MaterialAiRecordVO();
        fillRecord(vo, record);
        return vo;
    }

    private void fillRecord(MaterialAiRecordVO vo, MaterialAiRecord record) {
        vo.setId(record.getId());
        vo.setBatchId(record.getBatchId());
        vo.setReferenceUrls(parseStringList(record.getReferenceUrls()));
        vo.setReferenceCount(record.getReferenceCount());
        vo.setModel(record.getModel());
        vo.setTargets(parseStringList(record.getTargets()));
        vo.setStatus(record.getStatus());
        vo.setTotal(record.getTotal());
        vo.setCompleted(record.getCompleted());
        vo.setConfirmedCount(record.getConfirmedCount());
        vo.setError(record.getErrorMsg());
        vo.setCreateTime(record.getCreateTime());
    }

    private MaterialAiRecordItemVO toItemVO(MaterialAiRecordItem item) {
        MaterialAiRecordItemVO vo = new MaterialAiRecordItemVO();
        vo.setId(item.getId());
        vo.setTarget(item.getTarget());
        vo.setTargetLabel(targetLabel(item.getTarget()));
        vo.setGenRound(item.getGenRound());
        vo.setStatus(item.getStatus());
        vo.setTitle(item.getTitle());
        vo.setImageUrl(item.getImageUrl());
        vo.setOriginUrl(item.getOriginUrl());
        vo.setExtra(item.getExtra());
        vo.setError(item.getErrorMsg());
        vo.setAssetId(item.getAssetId());
        vo.setConfirmed(item.getConfirmed() != null && item.getConfirmed() == 1);
        vo.setCostMs(item.getCostMs());
        vo.setCreateTime(item.getCreateTime());
        return vo;
    }

    /**
     * 素材类型中文名
     */
    private String targetLabel(String target) {
        for (String[] pair : TARGET_LABELS) {
            if (pair[0].equals(target)) {
                return pair[1];
            }
        }
        return target;
    }

    private String toJson(List<String> list) {
        if (list == null || list.isEmpty()) {
            return "[]";
        }
        return JSON.toJSONString(list);
    }

    private List<String> parseStringList(String json) {
        List<String> result = new ArrayList<>();
        if (!StringUtils.hasText(json)) {
            return result;
        }
        try {
            JSONArray array = JSON.parseArray(json);
            for (int i = 0; i < array.size(); i++) {
                String value = array.getString(i);
                if (value != null) {
                    result.add(value);
                }
            }
        } catch (Exception e) {
            log.warn("解析 AI 生成记录 JSON 失败: {}", json);
        }
        return result;
    }
}
