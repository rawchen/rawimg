package com.rawchen.controller;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.rawchen.dto.MaterialAiConfirmDTO;
import com.rawchen.dto.MaterialAiGenerateDTO;
import com.rawchen.dto.MaterialAiRegenerateDTO;
import com.rawchen.dto.MaterialAssetDTO;
import com.rawchen.dto.MaterialCategoryDTO;
import com.rawchen.dto.PageResponse;
import com.rawchen.entity.MaterialAsset;
import com.rawchen.entity.MaterialCategory;
import com.rawchen.entity.R;
import com.rawchen.service.MaterialAiGenerateService;
import com.rawchen.service.MaterialAiRecordService;
import com.rawchen.service.MaterialLibraryService;
import com.rawchen.vo.MaterialAiGenerateItemVO;
import com.rawchen.vo.MaterialAiGenerateStatusVO;
import com.rawchen.vo.MaterialAiRecordDetailVO;
import com.rawchen.vo.MaterialAiRecordVO;
import com.rawchen.vo.MaterialCategoryVO;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.*;

import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * 素材库后台管理控制器
 * <p>
 * 用于维护人物素材库（人脸/造型）、服装素材库（写实/动漫）、姿态库的素材与分类。
 */
@Slf4j
@RestController
@RequestMapping("/api/admin/material-library")
@RequiredArgsConstructor
@PreAuthorize("hasAnyRole('ADMIN', 'STAFF')")
public class AdminMaterialLibraryController {

    private final MaterialLibraryService materialLibraryService;

    private final MaterialAiGenerateService materialAiGenerateService;

    private final MaterialAiRecordService materialAiRecordService;

    /**
     * 素材分页列表
     */
    @GetMapping("/assets")
    public R<PageResponse<MaterialAsset>> listAssets(
            @RequestParam(value = "groupType", required = false) String groupType,
            @RequestParam(value = "libraryType", required = false) String libraryType,
            @RequestParam(value = "categoryCode", required = false) String categoryCode,
            @RequestParam(value = "keyword", required = false) String keyword,
            @RequestParam(value = "status", required = false) Integer status,
            @RequestParam(value = "page", defaultValue = "1") Integer page,
            @RequestParam(value = "size", defaultValue = "10") Integer size) {

        int safeSize = size == null || size <= 0 ? 10 : Math.min(size, 200);
        int safePage = page == null || page <= 0 ? 1 : page;

        IPage<MaterialAsset> result = materialLibraryService.pageAssets(
                groupType, libraryType, categoryCode, keyword, status, safePage, safeSize);
        return R.ok(PageResponse.of(result, safePage));
    }

    /**
     * 素材详情
     */
    @GetMapping("/asset/{id}")
    public R<MaterialAsset> getAsset(@PathVariable("id") Long id) {
        MaterialAsset asset = materialLibraryService.getById(id);
        if (asset == null) {
            return R.notFound("素材不存在");
        }
        return R.ok(asset);
    }

    /**
     * 新增素材
     */
    @PostMapping("/asset")
    public R<MaterialAsset> createAsset(@RequestBody MaterialAssetDTO dto) {
        if (dto == null || !StringUtils.hasText(dto.getSourceId()) || !StringUtils.hasText(dto.getLibraryType())) {
            return R.badRequest("libraryType 与 sourceId 不能为空");
        }
        MaterialAsset exist = materialLibraryService.getBySourceId(dto.getLibraryType(), dto.getSourceId());
        if (exist != null) {
            return R.fail("素材已存在：" + dto.getSourceId());
        }
        MaterialAsset asset = toEntity(dto, null);
        asset.setId(null);
        materialLibraryService.saveAsset(asset);
        return R.ok(asset);
    }

    /**
     * 修改素材
     */
    @PutMapping("/asset/{id}")
    public R<MaterialAsset> updateAsset(@PathVariable("id") Long id, @RequestBody MaterialAssetDTO dto) {
        MaterialAsset exist = materialLibraryService.getById(id);
        if (exist == null) {
            return R.notFound("素材不存在");
        }
        MaterialAsset asset = toEntity(dto, id);
        materialLibraryService.updateAsset(asset);
        return R.ok(asset);
    }

    /**
     * 启用/停用素材
     */
    @PutMapping("/asset/{id}/status")
    public R<Void> updateAssetStatus(@PathVariable("id") Long id, @RequestParam Integer status) {
        MaterialAsset exist = materialLibraryService.getById(id);
        if (exist == null) {
            return R.notFound("素材不存在");
        }
        exist.setStatus(status);
        materialLibraryService.updateAsset(exist);
        return R.ok();
    }

    /**
     * 删除素材
     */
    @DeleteMapping("/asset/{id}")
    public R<Void> deleteAsset(@PathVariable("id") Long id) {
        materialLibraryService.removeAsset(id);
        return R.ok();
    }

    /**
     * 批量删除素材
     */
    @DeleteMapping("/asset/batch")
    public R<Void> deleteAssets(@RequestBody Long[] ids) {
        if (ids == null) {
            return R.ok();
        }
        for (Long id : ids) {
            materialLibraryService.removeAsset(id);
        }
        return R.ok();
    }

    /**
     * 分类列表（含停用）
     */
    @GetMapping("/categories")
    public R<List<MaterialCategoryVO>> categories(
            @RequestParam(value = "groupType", required = false) String groupType,
            @RequestParam(value = "libraryType", required = false) String libraryType) {
        return R.ok(materialLibraryService.listCategories(groupType, libraryType, true));
    }

    /**
     * 新增/更新分类
     */
    @PostMapping("/category")
    public R<MaterialCategory> saveCategory(@RequestBody MaterialCategoryDTO dto) {
        if (dto == null || !StringUtils.hasText(dto.getLibraryType()) || !StringUtils.hasText(dto.getCategoryCode())) {
            return R.badRequest("libraryType 与 categoryCode 不能为空");
        }
        if (!StringUtils.hasText(dto.getCategoryName())) {
            return R.badRequest("分类名称不能为空");
        }
        MaterialCategory category = new MaterialCategory();
        category.setId(dto.getId());
        category.setGroupType(dto.getGroupType());
        category.setLibraryType(dto.getLibraryType());
        category.setCategoryCode(dto.getCategoryCode());
        category.setCategoryName(dto.getCategoryName());
        category.setCategoryNameOrigin(dto.getCategoryNameOrigin());
        category.setSortOrder(dto.getSortOrder());
        category.setStatus(dto.getStatus());
        materialLibraryService.saveCategory(category);
        return R.ok(category);
    }

    /**
     * 删除分类
     */
    @DeleteMapping("/category/{id}")
    public R<Void> deleteCategory(@PathVariable("id") Long id) {
        materialLibraryService.removeCategory(id);
        return R.ok();
    }

    /**
     * AI 生成素材（人物素材库 / 服装素材库 / 姿态库）
     * <p>
     * 上传 1~5 张系列实拍图后调用，按「人物 / 服装 / 姿态」分别请求 gpt-image-2 生成一张素材图，
     * 再由 DeepSeek 解析发型 / 服装 / 姿态标签作为标题。
     * <p>
     * 生成结果<b>不会自动入库</b>，需用户确认后调用 {@code /ai-generate/{batchId}/confirm} 落入「自定义」小类。
     * <p>
     * 生成耗时较长，接口立即返回批次ID，由前端轮询 {@code /ai-generate/{batchId}} 获取进度。
     */
    @PostMapping("/ai-generate")
    public R<Map<String, Object>> aiGenerate(@RequestBody MaterialAiGenerateDTO dto) {
        try {
            String batchId = materialAiGenerateService.start(dto);
            Map<String, Object> data = new HashMap<>();
            data.put("batchId", batchId);
            return R.ok(data);
        } catch (IllegalArgumentException e) {
            return R.badRequest(e.getMessage());
        } catch (Exception e) {
            log.error("素材 AI 生成提交失败", e);
            return R.fail("素材 AI 生成提交失败: " + e.getMessage());
        }
    }

    /**
     * AI 生成素材 - 批次状态查询
     */
    @GetMapping("/ai-generate/{batchId}")
    public R<MaterialAiGenerateStatusVO> aiGenerateStatus(@PathVariable("batchId") String batchId) {
        MaterialAiGenerateStatusVO status = materialAiGenerateService.getStatus(batchId);
        if (status == null) {
            return R.notFound("生成任务不存在或已过期");
        }
        return R.ok(status);
    }

    /**
     * AI 生成素材 - 确认入库
     * <p>
     * 生成结果默认不会落库，需前端在用户点击「确认新增」后调用本接口。
     * 不传 targets 时确认本批次全部生成成功的素材；重复确认是幂等的。
     */
    @PostMapping("/ai-generate/{batchId}/confirm")
    public R<Map<String, Object>> aiGenerateConfirm(@PathVariable("batchId") String batchId,
                                                    @RequestBody(required = false) MaterialAiConfirmDTO dto) {
        try {
            List<String> targets = dto == null ? null : dto.getTargets();
            List<MaterialAiGenerateItemVO> confirmed = materialAiGenerateService.confirm(batchId, targets);
            Map<String, Object> data = new HashMap<>();
            data.put("count", confirmed.size());
            data.put("items", confirmed);
            return R.ok(data);
        } catch (IllegalArgumentException e) {
            return R.badRequest(e.getMessage());
        } catch (Exception e) {
            log.error("素材 AI 确认入库失败", e);
            return R.fail("确认入库失败: " + e.getMessage());
        }
    }

    /**
     * AI 生成素材 - 重新生成（只重跑单个素材类型）
     * <p>
     * 例如只有人物素材不满意时，可只重新生成人物素材，复用原批次的参考图与模型。
     */
    @PostMapping("/ai-generate/{batchId}/regenerate")
    public R<Map<String, Object>> aiGenerateRegenerate(@PathVariable("batchId") String batchId,
                                                       @RequestBody MaterialAiRegenerateDTO dto) {
        try {
            String target = dto == null ? null : dto.getTarget();
            materialAiGenerateService.regenerate(batchId, target);
            Map<String, Object> data = new HashMap<>();
            data.put("batchId", batchId);
            data.put("target", target);
            return R.ok(data);
        } catch (IllegalArgumentException e) {
            return R.badRequest(e.getMessage());
        } catch (Exception e) {
            log.error("素材 AI 重新生成失败", e);
            return R.fail("重新生成失败: " + e.getMessage());
        }
    }

    /**
     * AI 生成记录 - 分页列表
     * <p>
     * 一次 AI 生成（一组参考图）= 一条记录。
     */
    @GetMapping("/ai-records")
    public R<PageResponse<MaterialAiRecordVO>> aiRecords(
            @RequestParam(value = "page", defaultValue = "1") Integer page,
            @RequestParam(value = "size", defaultValue = "10") Integer size) {
        int safePage = page == null || page <= 0 ? 1 : page;
        int safeSize = size == null || size <= 0 ? 10 : Math.min(size, 100);
        return R.ok(materialAiRecordService.page(safePage, safeSize));
    }

    /**
     * AI 生成记录 - 明细
     * <p>
     * 返回该次生成的原始参考图，以及人物 / 服装 / 姿态各类型的生成历史（含重新生成记录）。
     */
    @GetMapping("/ai-records/{id}")
    public R<MaterialAiRecordDetailVO> aiRecordDetail(@PathVariable("id") Long id) {
        MaterialAiRecordDetailVO detail = materialAiRecordService.detail(id);
        if (detail == null) {
            return R.notFound("生成记录不存在");
        }
        return R.ok(detail);
    }

    /**
     * AI 生成记录 - 删除
     * <p>
     * 逻辑删除该条生成记录及其生成明细；已确认入库的素材不受影响。
     */
    @DeleteMapping("/ai-records/{id}")
    public R<Void> deleteAiRecord(@PathVariable("id") Long id) {
        materialAiRecordService.remove(id);
        return R.ok();
    }

    /**
     * AI 生成记录 - 批量删除
     * <p>
     * 逻辑删除选中的生成记录及其生成明细；已确认入库的素材不受影响。
     */
    @DeleteMapping("/ai-records/batch")
    public R<Void> deleteAiRecords(@RequestBody Long[] ids) {
        if (ids == null || ids.length == 0) {
            return R.ok();
        }
        materialAiRecordService.removeBatch(Arrays.asList(ids));
        return R.ok();
    }

    /**
     * DTO -> Entity
     */
    private MaterialAsset toEntity(MaterialAssetDTO dto, Long id) {
        MaterialAsset asset = new MaterialAsset();
        if (id != null) {
            asset.setId(id);
        }
        asset.setGroupType(dto.getGroupType());
        asset.setLibraryType(dto.getLibraryType());
        asset.setCategoryCode(dto.getCategoryCode());
        asset.setCategoryName(dto.getCategoryName());
        asset.setSourceId(dto.getSourceId());
        asset.setTitle(dto.getTitle());
        asset.setTitleOrigin(dto.getTitleOrigin());
        asset.setThumbUrl(dto.getThumbUrl());
        asset.setPreviewUrl(dto.getPreviewUrl());
        asset.setFullUrl(dto.getFullUrl());
        asset.setWidth(dto.getWidth());
        asset.setHeight(dto.getHeight());
        asset.setExtra(dto.getExtra());
        asset.setSortOrder(dto.getSortOrder() == null ? 0 : dto.getSortOrder());
        asset.setStatus(dto.getStatus() == null ? 1 : dto.getStatus());
        return asset;
    }
}
