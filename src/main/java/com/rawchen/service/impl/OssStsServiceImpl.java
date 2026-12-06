package com.rawchen.service.impl;

import com.aliyuncs.DefaultAcsClient;
import com.aliyuncs.auth.sts.AssumeRoleRequest;
import com.aliyuncs.auth.sts.AssumeRoleResponse;
import com.aliyuncs.http.MethodType;
import com.aliyuncs.profile.DefaultProfile;
import com.rawchen.config.OssConfig;
import com.rawchen.service.OssStsService;
import com.rawchen.vo.OssCredential;
import com.rawchen.vo.StsTokenVO;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.concurrent.atomic.AtomicReference;

/**
 * 阿里云OSS STS服务实现
 * <p>
 * <b>为什么服务端上传也必须走 STS：</b>
 * 配置里的 AK/SK 是「带策略模式」的 RAM 密钥，本身可能只被授予了 sts:AssumeRole 等有限权限，
 * 直接用它调 PutObject 会被 OSS 拒绝：
 * <pre>
 * You have no right to access this object because of bucket acl.
 * [ErrorCode]: AccessDenied
 * </pre>
 * 因此这里统一用 AK/SK 去 AssumeRole，换取带 SecurityToken 的临时凭证（权限由角色策略决定），
 * 再交给 OSS SDK 上传；凭证本地缓存，临近过期自动续期。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class OssStsServiceImpl implements OssStsService {

    /**
     * 凭证提前刷新阈值：剩余有效期不足 5 分钟即视为即将过期
     */
    private static final long REFRESH_MARGIN_MILLIS = 5 * 60 * 1000L;

    /**
     * STS 有效期下限（秒），AssumeRole 不允许小于 15 分钟
     */
    private static final long MIN_DURATION_SECONDS = 900L;

    /**
     * STS 有效期上限（秒）
     */
    private static final long MAX_DURATION_SECONDS = 3600L;

    /**
     * STS 过期时间格式（UTC）
     */
    private static final DateTimeFormatter STS_TIME_FORMATTER =
            DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss'Z'");

    private final OssConfig ossConfig;

    /**
     * 缓存的当前凭证（STS 临时凭证或永久凭证）
     */
    private final AtomicReference<OssCredential> credentialRef = new AtomicReference<>();

    @Override
    public OssCredential getValidCredential() {
        OssCredential cached = credentialRef.get();
        if (cached != null && !cached.isExpiring(REFRESH_MARGIN_MILLIS)) {
            return cached;
        }
        synchronized (this) {
            cached = credentialRef.get();
            if (cached != null && !cached.isExpiring(REFRESH_MARGIN_MILLIS)) {
                return cached;
            }
            OssCredential fresh = isStsEnabled() ? assumeRoleCredential() : permanentCredential();
            credentialRef.set(fresh);
            return fresh;
        }
    }

    @Override
    public StsTokenVO getStsToken() {
        if (!isStsEnabled()) {
            throw new RuntimeException("未配置 STS 角色（aliyun.oss.role-arn），无法获取临时凭证");
        }
        OssCredential credential = getValidCredential();
        // 前端 oss-js-sdk 使用的 region 形如 oss-cn-hangzhou（沿用原有取值方式）
        String region = ossConfig.getEndpoint();
        if (region.contains(".aliyuncs.com")) {
            region = region.substring(0, region.indexOf(".aliyuncs.com"));
        }
        return StsTokenVO.builder()
                .accessKeyId(credential.getAccessKeyId())
                .accessKeySecret(credential.getAccessKeySecret())
                .securityToken(credential.getSecurityToken())
                .expiration(formatExpiration(credential.getExpireTimeMillis()))
                .endpoint(ossConfig.getEndpoint())
                .bucketName(ossConfig.getBucketName())
                .customDomain(ossConfig.getCustomDomain())
                .uploadFolder(ossConfig.getUploadFolder())
                .region(region)
                .build();
    }

    /**
     * 是否启用 STS（配置了 role-arn 且未被显式关闭）
     */
    private boolean isStsEnabled() {
        String roleArn = ossConfig.getRoleArn();
        return roleArn != null && !roleArn.trim().isEmpty()
                && !Boolean.FALSE.equals(ossConfig.getStsEnabled());
    }

    /**
     * AssumeRole 换取 STS 临时凭证
     */
    private OssCredential assumeRoleCredential() {
        String regionId = parseRegionId(ossConfig.getEndpoint());
        String stsEndpoint = regionId.isEmpty() ? "sts.aliyuncs.com" : "sts." + regionId + ".aliyuncs.com";
        DefaultProfile.addEndpoint(regionId, "Sts", stsEndpoint);
        DefaultProfile profile = DefaultProfile.getProfile(
                regionId,
                ossConfig.getAccessKeyId(),
                ossConfig.getAccessKeySecret()
        );
        DefaultAcsClient client = new DefaultAcsClient(profile);
        try {
            AssumeRoleRequest request = new AssumeRoleRequest();
            request.setSysMethod(MethodType.POST);
            request.setRoleArn(ossConfig.getRoleArn());
            request.setRoleSessionName("rawimg-upload-session");
            request.setPolicy(buildPolicy());
            request.setDurationSeconds(durationSeconds());

            AssumeRoleResponse response = client.getAcsResponse(request);
            AssumeRoleResponse.Credentials credentials = response.getCredentials();
            if (credentials == null || credentials.getAccessKeyId() == null) {
                throw new RuntimeException("STS 返回的临时凭证为空");
            }
            long expireTimeMillis = parseExpireTime(credentials.getExpiration());
            log.info("获取STS临时凭证成功, Expiration: {}", credentials.getExpiration());
            return OssCredential.builder()
                    .accessKeyId(credentials.getAccessKeyId())
                    .accessKeySecret(credentials.getAccessKeySecret())
                    .securityToken(credentials.getSecurityToken())
                    .expireTimeMillis(expireTimeMillis)
                    .build();
        } catch (Exception e) {
            log.error("获取STS临时凭证失败: {}", e.getMessage(), e);
            throw new RuntimeException("获取STS临时凭证失败: " + e.getMessage());
        } finally {
            // DefaultAcsClient 内部持有线程池，必须关闭，否则会泄漏线程
            try {
                client.shutdown();
            } catch (Exception e) {
                log.warn("关闭 STS client 失败: {}", e.getMessage());
            }
        }
    }

    /**
     * 永久凭证兜底（未配置 role-arn 时使用）
     */
    private OssCredential permanentCredential() {
        log.warn("未启用 STS（role-arn 为空），服务端将使用配置的永久 AK/SK 上传 OSS");
        return OssCredential.builder()
                .accessKeyId(ossConfig.getAccessKeyId())
                .accessKeySecret(ossConfig.getAccessKeySecret())
                .securityToken(null)
                .expireTimeMillis(Long.MAX_VALUE)
                .build();
    }

    /**
     * 凭证有效期（秒），限制在 STS 允许的区间内
     */
    private long durationSeconds() {
        Long configured = ossConfig.getStsExpiration();
        long duration = configured == null ? MAX_DURATION_SECONDS : configured;
        return Math.min(Math.max(duration, MIN_DURATION_SECONDS), MAX_DURATION_SECONDS);
    }

    /**
     * 从 OSS endpoint 解析 regionId：oss-cn-hangzhou.aliyuncs.com -&gt; cn-hangzhou
     */
    private String parseRegionId(String endpoint) {
        if (endpoint == null || endpoint.isEmpty()) {
            return "";
        }
        String host = endpoint.trim();
        int schemeIdx = host.indexOf("://");
        if (schemeIdx >= 0) {
            host = host.substring(schemeIdx + 3);
        }
        int slashIdx = host.indexOf('/');
        if (slashIdx > 0) {
            host = host.substring(0, slashIdx);
        }
        if (host.endsWith(".aliyuncs.com")) {
            host = host.substring(0, host.indexOf(".aliyuncs.com"));
        }
        if (host.startsWith("oss-")) {
            host = host.substring(4);
        }
        return host;
    }

    /**
     * 解析 STS 返回的过期时间（ISO8601，如 2026-12-07T13:00:00Z）
     */
    private long parseExpireTime(String expiration) {
        if (expiration != null && !expiration.trim().isEmpty()) {
            String value = expiration.trim();
            try {
                return Instant.parse(value).toEpochMilli();
            } catch (Exception ignored) {
                // 落到下一种格式继续解析
            }
            try {
                return LocalDateTime.parse(value, STS_TIME_FORMATTER).toInstant(ZoneOffset.UTC).toEpochMilli();
            } catch (Exception ignored) {
                // 落到兜底逻辑
            }
        }
        log.warn("无法解析 STS 过期时间: {}，按配置的 sts-expiration 估算", expiration);
        return System.currentTimeMillis() + durationSeconds() * 1000L;
    }

    /**
     * 把过期时间戳格式化为 STS 标准字符串
     */
    private String formatExpiration(long expireTimeMillis) {
        return STS_TIME_FORMATTER.format(
                LocalDateTime.ofInstant(Instant.ofEpochMilli(expireTimeMillis), ZoneOffset.UTC));
    }

    /**
     * 构建权限策略
     */
    private String buildPolicy() {
        return String.format(
                "{" +
                        "  \"Version\": \"1\"," +
                        "  \"Statement\": [" +
                        "    {" +
                        "      \"Effect\": \"Allow\"," +
                        "      \"Action\": [" +
                        "        \"oss:PutObject\"," +
                        "        \"oss:GetObject\"" +
                        "      ]," +
                        "      \"Resource\": [" +
                        "        \"acs:oss:*:*:%s\"," +
                        "        \"acs:oss:*:*:%s/*\"" +
                        "      ]" +
                        "    }" +
                        "  ]" +
                        "}",
                ossConfig.getBucketName(),
                ossConfig.getBucketName()
        );
    }
}
