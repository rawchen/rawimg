package com.rawchen.controller;

import com.rawchen.dto.MaterialCombinationAnalyzeDTO;
import com.rawchen.dto.MaterialCombinationGenerateDTO;
import com.rawchen.dto.PageResponse;
import com.rawchen.entity.R;
import com.rawchen.service.MaterialCombinationService;
import com.rawchen.vo.MaterialCombinationAnalyzeVO;
import com.rawchen.vo.MaterialCombinationStatusVO;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.HashMap;
import java.util.Map;

/**
 * 组合服装后台管理控制器。
 * <p>
 * 「上传多张素材图 → 逐张解析服装单品 → 自由搭配 → 生成组合服装素材（2:3 · 1024x1536）」
 * 的完整链路，生成结果需用户手动确认入库。
 *
 * @author RawChen
 * @date 2026-12-20
 */
@Slf4j
@RestController
@RequestMapping("/api/admin/material-library/combinations")
@RequiredArgsConstructor
@PreAuthorize("hasAnyRole('ADMIN', 'STAFF')")
public class AdminMaterialCombinationController {

    private final MaterialCombinationService materialCombinationService;

    /**
     * 解析服装单品
     * <p>
     * 上传多张素材图，每张图单独用 DeepSeek 解析出一组服装单品（衬衫 / 吊带 / 外套 / 短裙 / 裤子 / 袜子 / 丝袜…），
     * 前端把每组渲染成多选列表，供用户跨图自由搭配。
     */
    @PostMapping("/analyze")
    public R<MaterialCombinationAnalyzeVO> analyze(@RequestBody MaterialCombinationAnalyzeDTO dto) {
        try {
            return R.ok(materialCombinationService.analyze(dto));
        } catch (IllegalArgumentException e) {
            return R.badRequest(e.getMessage());
        } catch (Exception e) {
            log.error("组合服装素材解析失败", e);
            return R.fail("素材解析失败: " + e.getMessage());
        }
    }

    /**
     * 生成组合服装
     * <p>
     * 提交用户勾选的搭配单品，后端拼装提示词后调用 gpt-image 生成「模特隐身悬浮服装」素材
     * （2:3 · 1024x1536）。接口立即返回批次ID，由前端轮询批次状态获取结果。
     */
    @PostMapping("/generate")
    public R<Map<String, Object>> generate(@RequestBody MaterialCombinationGenerateDTO dto) {
        try {
            String batchId = materialCombinationService.start(dto);
            Map<String, Object> data = new HashMap<>();
            data.put("batchId", batchId);
            return R.ok(data);
        } catch (IllegalArgumentException e) {
            return R.badRequest(e.getMessage());
        } catch (Exception e) {
            log.error("组合服装生成提交失败", e);
            return R.fail("组合服装生成提交失败: " + e.getMessage());
        }
    }

    /**
     * 批次状态查询
     */
    @GetMapping("/{batchId}")
    public R<MaterialCombinationStatusVO> status(@PathVariable("batchId") String batchId) {
        MaterialCombinationStatusVO status = materialCombinationService.getStatus(batchId);
        if (status == null) {
            return R.notFound("生成任务不存在或已过期");
        }
        return R.ok(status);
    }

    /**
     * 确认入库
     * <p>
     * 生成结果默认不会落库，需前端在用户点击「确认入库」后调用本接口；
     * 重复确认是幂等的（不会重复入库）。
     */
    @PostMapping("/{batchId}/confirm")
    public R<MaterialCombinationStatusVO> confirm(@PathVariable("batchId") String batchId) {
        try {
            return R.ok(materialCombinationService.confirm(batchId));
        } catch (IllegalArgumentException e) {
            return R.badRequest(e.getMessage());
        } catch (Exception e) {
            log.error("组合服装确认入库失败", e);
            return R.fail("确认入库失败: " + e.getMessage());
        }
    }

    /**
     * 重新生成
     * <p>
     * 复用原记录的参考图与搭配单品，只重跑图像生成。
     */
    @PostMapping("/{batchId}/regenerate")
    public R<Map<String, Object>> regenerate(@PathVariable("batchId") String batchId) {
        try {
            String newBatchId = materialCombinationService.regenerate(batchId);
            Map<String, Object> data = new HashMap<>();
            data.put("batchId", newBatchId);
            return R.ok(data);
        } catch (IllegalArgumentException e) {
            return R.badRequest(e.getMessage());
        } catch (Exception e) {
            log.error("组合服装重新生成失败", e);
            return R.fail("重新生成失败: " + e.getMessage());
        }
    }

    /**
     * 组合服装生成记录 - 分页列表
     */
    @GetMapping
    public R<PageResponse<MaterialCombinationStatusVO>> page(
            @RequestParam(value = "page", defaultValue = "1") Integer page,
            @RequestParam(value = "size", defaultValue = "10") Integer size) {
        int safePage = page == null || page <= 0 ? 1 : page;
        int safeSize = size == null || size <= 0 ? 10 : Math.min(size, 100);
        return R.ok(materialCombinationService.page(safePage, safeSize));
    }

    /**
     * 组合服装生成记录 - 删除
     * <p>
     * 逻辑删除该条记录；已确认入库的素材不受影响。
     */
    @DeleteMapping("/{id}")
    public R<Void> remove(@PathVariable("id") Long id) {
        materialCombinationService.remove(id);
        return R.ok();
    }
}
