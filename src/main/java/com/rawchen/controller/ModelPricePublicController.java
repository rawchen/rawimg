package com.rawchen.controller;

import com.rawchen.dto.ImageModelCatalogItem;
import com.rawchen.entity.ModelPrice;
import com.rawchen.entity.R;
import com.rawchen.service.ImageModelResolver;
import com.rawchen.service.ModelPriceService;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * 公开的模型价格查询接口（简化版）
 */
@RestController
@RequestMapping("/api/public/model-prices")
@RequiredArgsConstructor
public class ModelPricePublicController {

    private final ModelPriceService modelPriceService;

    private final ImageModelResolver imageModelResolver;

    /**
     * 获取所有启用的模型价格（前端显示用）
     */
    @GetMapping
    public R<List<Map<String, Object>>> getEnabledPrices() {
        List<ModelPrice> prices = modelPriceService.getAllEnabled();

        List<Map<String, Object>> result = prices.stream().map(price -> {
            Map<String, Object> map = new HashMap<>();
            map.put("modelCode", price.getModelCode());
            map.put("modelName", price.getModelName());
            map.put("provider", price.getProvider());
            map.put("price", price.getPrice());
            return map;
        }).collect(Collectors.toList());

        return R.ok(result);
    }

    /**
     * 获取可切换的图像模型目录（前台下拉使用，数据实时来自 model_price 表）
     * <p>
     * 返回每个可选模型在各分辨率档位（1K/2K/4K）下的价格、计费模型代码、上游模型与密钥通道。
     */
    @GetMapping("/catalog")
    public R<List<ImageModelCatalogItem>> getCatalog() {
        return R.ok(imageModelResolver.buildCatalog());
    }

    /**
     * 获取指定模型的价格
     */
    @GetMapping("/price")
    public R<Map<String, Object>> getPrice(@RequestParam String modelCode) {
        BigDecimal price = modelPriceService.getPrice(modelCode);

        Map<String, Object> result = new HashMap<>();
        result.put("modelCode", modelCode);
        result.put("price", price);

        return R.ok(result);
    }
}
