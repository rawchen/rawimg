package com.rawchen.controller;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.rawchen.dto.ImageModelOption;
import com.rawchen.entity.ImageTask;
import com.rawchen.entity.R;
import com.rawchen.entity.SysUser;
import com.rawchen.service.AsyncImageTaskExecutor;
import com.rawchen.service.ConsumeLogService;
import com.rawchen.service.ImageModelResolver;
import com.rawchen.service.ImageTaskRejectHandler;
import com.rawchen.service.ImageTaskService;
import com.rawchen.service.UserBalanceService;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.RejectedExecutionException;

/**
 * 图像局部改图异步控制器
 */
@Slf4j
@RestController
@RequestMapping("/api/image-edit")
@RequiredArgsConstructor
public class ImageEditAsyncController {

    private final ImageTaskService imageTaskService;
    private final AsyncImageTaskExecutor asyncImageTaskExecutor;
    private final UserBalanceService userBalanceService;
    private final ImageModelResolver imageModelResolver;
    private final ConsumeLogService consumeLogService;
    private final ImageTaskRejectHandler imageTaskRejectHandler;

    /**
     * 异步局部改图 - 前端已通过OSS上传原图和遮罩图
     *
     * @param originalImageUrl 原图的OSS URL
     * @param maskImageUrl      遮罩图的OSS URL（纯橘色选区+透明背景）
     * @param prompt            编辑提示词
     * @param model             使用的模型（默认 gpt-image-2）
     * @param user              当前登录用户
     * @return 任务ID
     */
    @PostMapping("/edit_async")
    public R<EditAsyncResponse> editImageAsync(
            @RequestParam("originalImageUrl") String originalImageUrl,
            @RequestParam("maskImageUrl") String maskImageUrl,
            @RequestParam("prompt") String prompt,
            @RequestParam(value = "model", defaultValue = "gpt-image-2") String model,
            @AuthenticationPrincipal SysUser user) {

        if (originalImageUrl == null || originalImageUrl.trim().isEmpty()) {
            return R.badRequest("请上传图片");
        }

        if (maskImageUrl == null || maskImageUrl.trim().isEmpty()) {
            return R.badRequest("请绘制选区");
        }

        if (prompt == null || prompt.trim().isEmpty()) {
            return R.badRequest("请输入提示词");
        }

        // 解析该模型的价格点（价格模型代码 / 上游模型 / 密钥通道均由数据库配置驱动）
        // 局部改图不指定尺寸，统一按 1K 档位计费
        ImageModelOption modelOption = imageModelResolver.resolve(model, null);

        // 获取模型价格并检查余额
        BigDecimal cost = modelOption.getPrice();
        if (cost == null || cost.compareTo(BigDecimal.ZERO) == 0) {
            return R.badRequest("未配置该模型的价格: " + model);
        }

        if (!userBalanceService.checkBalance(user.getId(), cost)) {
            return R.forbidden("余额不足，当前需要 ¥" + cost + "，请先充值");
        }

        // 扣费
        boolean deducted = userBalanceService.deduct(user.getId(), cost);
        if (!deducted) {
            return R.forbidden("扣费失败，请稍后重试");
        }

        // 生成任务ID
        String taskId = UUID.randomUUID().toString();

        // 创建任务记录
        ImageTask task = new ImageTask();
        task.setTaskId(taskId);
        task.setUserId(user.getId());
        task.setTaskType("edit");
        task.setStatus("pending");
        task.setPrompt(prompt);
        task.setModel(model);
        task.setOriginalImageUrl(originalImageUrl);
        task.setMaskImageUrl(maskImageUrl);
        task.setReferenceImageUrls("[\"" + originalImageUrl + "\"]");
        imageTaskService.save(task);

        // 创建消费日志
        consumeLogService.createLog(user.getId(), taskId, "edit", modelOption.getPriceModelCode(),
                modelOption.getModelName() != null ? modelOption.getModelName() : model, null, cost);

        // 异步执行任务（队列满时立即拒绝并退还费用，绝不让 HTTP 线程代跑）
        try {
            asyncImageTaskExecutor.executeEditInpaintTask(taskId, originalImageUrl, maskImageUrl, prompt, model);
        } catch (RejectedExecutionException e) {
            return imageTaskRejectHandler.reject(taskId, user.getId(), cost);
        }

        log.info("Edit inpaint task {} created for user {} with model {}, cost {}", taskId, user.getId(), model, cost);

        EditAsyncResponse response = new EditAsyncResponse();
        response.setTaskId(taskId);
        response.setModel(model);
        response.setCost(cost);
        return R.ok(response);
    }

    /**
     * 查询任务结果
     *
     * @param id 任务ID
     * @return 任务状态
     */
    @GetMapping("/result")
    public R<TaskResultResponse> getResult(@RequestParam("id") String id) {
        ImageTask task = imageTaskService.getByTaskId(id);
        if (task == null) {
            TaskResultResponse response = new TaskResultResponse();
            response.setStatus("not_found");
            return R.ok(response);
        }

        TaskResultResponse response = new TaskResultResponse();
        response.setStatus(task.getStatus());
        if ("done".equals(task.getStatus())) {
            response.setImageUrl(task.getResultImageUrl());
            response.setOriginalImageUrl(task.getOriginalImageUrl());
            response.setMaskImageUrl(task.getMaskImageUrl());
        } else if ("error".equals(task.getStatus())) {
            response.setMsg(task.getErrorMsg());
        }
        return R.ok(response);
    }

    /**
     * 获取用户的局部改图任务历史列表
     *
     * @param page   页码
     * @param size   每页大小
     * @param status 任务状态（可选）
     * @param user   当前登录用户
     * @return 任务列表
     */
    @GetMapping("/history")
    public R<TaskHistoryPageResponse> getHistory(
            @RequestParam(value = "page", defaultValue = "1") Integer page,
            @RequestParam(value = "size", defaultValue = "12") Integer size,
            @RequestParam(value = "status", required = false) String status,
            @AuthenticationPrincipal SysUser user) {

        IPage<ImageTask> taskPage = imageTaskService.getUserTaskPage(user.getId(), page, size, "edit", status);

        TaskHistoryPageResponse response = new TaskHistoryPageResponse();
        response.setRecords(taskPage.getRecords());
        response.setTotal(taskPage.getTotal());
        response.setPages(taskPage.getPages());
        response.setCurrent(taskPage.getCurrent());
        response.setSize(taskPage.getSize());
        return R.ok(response);
    }

    /**
     * 获取任务详情
     *
     * @param id   任务ID
     * @param user 当前登录用户
     * @return 任务详情
     */
    @GetMapping("/task/{id}")
    public R<TaskDetailResponse> getTaskDetail(
            @PathVariable("id") String id,
            @AuthenticationPrincipal SysUser user) {
        ImageTask task = imageTaskService.getByTaskId(id);
        if (task == null) {
            return R.notFound("任务不存在");
        }
        // 验证任务属于当前用户
        if (!task.getUserId().equals(user.getId())) {
            return R.forbidden("无权访问此任务");
        }

        TaskDetailResponse response = new TaskDetailResponse();
        response.setTaskId(task.getTaskId());
        response.setTaskType(task.getTaskType());
        response.setStatus(task.getStatus());
        response.setPrompt(task.getPrompt());
        response.setModel(task.getModel());
        response.setOriginalImageUrl(task.getOriginalImageUrl());
        response.setMaskImageUrl(task.getMaskImageUrl());
        response.setResultImageUrl(task.getResultImageUrl());
        response.setErrorMsg(task.getErrorMsg());
        response.setDuration(task.getDuration());
        response.setCreateTime(task.getCreateTime());
        return R.ok(response);
    }

    /**
     * 编辑异步任务响应
     */
    @Data
    public static class EditAsyncResponse {
        private String taskId;
        private String model;
        private BigDecimal cost;
    }

    /**
     * 任务结果响应
     */
    @Data
    public static class TaskResultResponse {
        private String status;
        private String imageUrl;
        private String originalImageUrl;
        private String maskImageUrl;
        private String msg;
    }

    /**
     * 任务历史分页响应
     */
    @Data
    public static class TaskHistoryPageResponse {
        private List<ImageTask> records;
        private Long total;
        private Long pages;
        private Long current;
        private Long size;
    }

    /**
     * 任务详情响应
     */
    @Data
    public static class TaskDetailResponse {
        private String taskId;
        private String taskType;
        private String status;
        private String prompt;
        private String model;
        private String originalImageUrl;
        private String maskImageUrl;
        private String resultImageUrl;
        private String errorMsg;
        private Long duration;
        private java.time.LocalDateTime createTime;
    }
}
