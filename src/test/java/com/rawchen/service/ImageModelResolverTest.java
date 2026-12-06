package com.rawchen.service;

import com.rawchen.dto.ImageModelCatalogItem;
import com.rawchen.dto.ImageModelOption;
import com.rawchen.entity.ModelPrice;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 图像模型解析器单元测试（不依赖数据库，使用模拟的价格表）
 */
class ImageModelResolverTest {

    private ModelPriceService modelPriceService;
    private ImageModelResolver resolver;

    private static ModelPrice row(String code, String name, String provider, String price) {
        ModelPrice modelPrice = new ModelPrice();
        modelPrice.setModelCode(code);
        modelPrice.setModelName(name);
        modelPrice.setProvider(provider);
        modelPrice.setPrice(new BigDecimal(price));
        modelPrice.setEnabled(true);
        modelPrice.setSortOrder(1);
        return modelPrice;
    }

    @BeforeEach
    void setUp() {
        modelPriceService = Mockito.mock(ModelPriceService.class);
        List<ModelPrice> rows = new ArrayList<>(Arrays.asList(
                row("gpt-image-2", "GPT Image 2", "OpenAI", "0.04"),
                row("gpt-image-2-2k", "GPT Image 2 (2K)", "OpenAI", "0.20"),
                row("gpt-image-2-4k", "GPT Image 2 (4K)", "OpenAI", "0.52"),
                row("gpt-image-2.6-flare", "GPT Image 2.6 Flare", "OpenAI", "0.05"),
                row("gpt-image-2.6-flare-2k", "GPT Image 2.6 Flare (2K)", "OpenAI", "0.25"),
                row("gemini-2.5-flash-image", "Gemini 2.5 Flash Image", "Google", "0.06"),
                row("gemini-3.1-flash-image-preview", "Gemini 3.1 Flash Image Preview", "Google", "0.60"),
                row("gemini-3.1-flash-image-preview-2k", "Gemini 3.1 Flash Image Preview 2K", "Google", "0.60"),
                row("gemini-3.1-flash-image-preview-4k", "Gemini 3.1 Flash Image Preview 4K", "Google", "0.80"),
                row("gemini-3.8-flash", "Gemini 3.8 Flash", "Google", "0.07"),
                row("gemini-3.8-flash-2k", "Gemini 3.8 Flash (2K)", "Google", "0.66"),
                row("gemini-3.8-flash-4k", "Gemini 3.8 Flash (4K)", "Google", "0.88")
        ));
        Mockito.when(modelPriceService.getAllEnabled()).thenReturn(rows);
        resolver = new ImageModelResolver(modelPriceService);
    }

    @Test
    void gptModelKeepsUpstreamModelAndSwitchesKeyByResolution() {
        ImageModelOption option = resolver.resolve("gpt-image-2", "1536x864");
        assertEquals("gpt-image-2", option.getPriceModelCode());
        assertEquals("gpt-image-2", option.getApiModel());
        assertEquals("api-key", option.getKeyType());
        assertEquals(0, new BigDecimal("0.04").compareTo(option.getPrice()));

        ImageModelOption option2k = resolver.resolve("gpt-image-2", "2560x1440");
        assertEquals("gpt-image-2-2k", option2k.getPriceModelCode());
        assertEquals("gpt-image-2", option2k.getApiModel());
        assertEquals("api-key-hr", option2k.getKeyType());

        ImageModelOption option4k = resolver.resolve("gpt-image-2", "3840x2160");
        assertEquals("gpt-image-2-4k", option4k.getPriceModelCode());
        assertEquals("api-key-hr", option4k.getKeyType());
    }

    @Test
    void newGptModelIsResolvedFromDatabase() {
        ImageModelOption option = resolver.resolve("gpt-image-2.6-flare", "2560x1440");
        assertEquals("gpt-image-2.6-flare-2k", option.getPriceModelCode());
        assertEquals("gpt-image-2.6-flare", option.getApiModel());
        assertEquals("api-key-hr", option.getKeyType());
        assertEquals(0, new BigDecimal("0.25").compareTo(option.getPrice()));
    }

    @Test
    void nanoModelFallsBackToPreviewFamilyForHighResolution() {
        ImageModelOption option1k = resolver.resolve("gemini-2.5-flash-image", "1536x864");
        assertEquals("gemini-2.5-flash-image", option1k.getPriceModelCode());
        assertEquals("gemini-2.5-flash-image", option1k.getApiModel());
        assertEquals("api-key", option1k.getKeyType());

        ImageModelOption option2k = resolver.resolve("gemini-2.5-flash-image", "2560x1440");
        assertEquals("gemini-3.1-flash-image-preview-2k", option2k.getPriceModelCode());
        assertEquals("gemini-3.1-flash-image-preview-2k", option2k.getApiModel());
        assertEquals("api-key", option2k.getKeyType());
        assertEquals(0, new BigDecimal("0.60").compareTo(option2k.getPrice()));

        ImageModelOption option4k = resolver.resolve("gemini-2.5-flash-image", "2160x3840");
        assertEquals("gemini-3.1-flash-image-preview-4k", option4k.getPriceModelCode());
        assertEquals("gemini-3.1-flash-image-preview-4k", option4k.getApiModel());
    }

    @Test
    void nanoModelUsesOwnPricePointWhenConfigured() {
        ImageModelOption option = resolver.resolve("gemini-3.8-flash", "2560x1440");
        assertEquals("gemini-3.8-flash-2k", option.getPriceModelCode());
        assertEquals("gemini-3.8-flash-2k", option.getApiModel());
        assertEquals("api-key", option.getKeyType());
    }

    @Test
    void catalogGroupsModelsByBaseCode() {
        List<ImageModelCatalogItem> catalog = resolver.buildCatalog();

        List<String> gptModels = catalog.stream()
                .filter(item -> "gpt".equals(item.getFamily()))
                .map(ImageModelCatalogItem::getModelCode)
                .collect(Collectors.toList());
        assertTrue(gptModels.contains("gpt-image-2"));
        assertTrue(gptModels.contains("gpt-image-2.6-flare"));

        List<String> nanoModels = catalog.stream()
                .filter(item -> "nano".equals(item.getFamily()))
                .map(ImageModelCatalogItem::getModelCode)
                .collect(Collectors.toList());
        assertTrue(nanoModels.contains("gemini-2.5-flash-image"));
        assertTrue(nanoModels.contains("gemini-3.8-flash"));
        // 带后缀的价格点不会单独成为模型
        assertFalse(nanoModels.contains("gemini-3.8-flash-2k"));

        ImageModelCatalogItem gemini25 = catalog.stream()
                .filter(item -> "gemini-2.5-flash-image".equals(item.getModelCode()))
                .findFirst()
                .orElseThrow(() -> new AssertionError("未找到 gemini-2.5-flash-image"));
        assertEquals(3, gemini25.getOptions().size());
        assertEquals("nano", gemini25.getFamily());
    }
}
