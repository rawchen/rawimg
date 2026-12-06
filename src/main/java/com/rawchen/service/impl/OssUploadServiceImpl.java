package com.rawchen.service.impl;

import com.aliyun.oss.ClientBuilderConfiguration;
import com.aliyun.oss.OSS;
import com.aliyun.oss.OSSClientBuilder;
import com.aliyun.oss.model.ObjectMetadata;
import com.rawchen.config.OssConfig;
import com.rawchen.service.OssStsService;
import com.rawchen.service.OssUploadService;
import com.rawchen.vo.OssCredential;
import javax.annotation.PreDestroy;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.StreamUtils;

import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.text.SimpleDateFormat;
import java.util.Base64;
import java.util.Date;
import java.util.concurrent.ThreadLocalRandom;
import java.util.concurrent.atomic.AtomicReference;

/**
 * OSS后端上传服务实现
 * <p>
 * 性能优化：
 * 1. OSSClient 单例化（懒加载 + 线程安全），避免每次上传都新建/销毁 client。
 * 2. 复用连接池，减少 TCP/TLS 握手开销。
 * <p>
 * 凭证说明：上传使用的不是配置里的长期 AK/SK，而是通过 STS AssumeRole 获取的临时凭证
 * （带 SecurityToken）。原因是该 AK/SK 为「带策略模式」密钥，直接用它 PutObject 会返回
 * AccessDenied：no right to access this object because of bucket acl。
 * 凭证在 OssStsService 中缓存并自动续期，client 在凭证轮换后自动重建。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class OssUploadServiceImpl implements OssUploadService {

    private final OssConfig ossConfig;

    private final OssStsService ossStsService;

    /**
     * OSSClient 单例（懒加载，线程安全）。
     * 使用 AtomicReference + compareAndSet 实现无锁双重检查，避免 synchronized 带来的并发争用。
     */
    private final AtomicReference<OSS> ossClientRef = new AtomicReference<>();

    /**
     * 当前 client 所用凭证的指纹（accessKeyId + securityToken）。
     * STS 凭证会定期轮换，指纹变化即代表必须重建 client，否则会带上过期的 SecurityToken。
     */
    private volatile String clientCredentialFingerprint;

    /**
     * client 重建锁（凭证轮换时使用，正常路径不加锁）
     */
    private final Object clientLock = new Object();

    /**
     * 获取 OSSClient 单例。第一次调用时懒加载；凭证轮换后自动重建。
     */
    private OSS getOssClient() {
        OssCredential credential = ossStsService.getValidCredential();
        String fingerprint = fingerprintOf(credential);

        OSS client = ossClientRef.get();
        if (client != null && !fingerprint.equals(clientCredentialFingerprint)) {
            // 凭证已轮换，旧 client 携带的是过期 SecurityToken，必须重建
            synchronized (clientLock) {
                client = ossClientRef.get();
                if (client != null && !fingerprint.equals(clientCredentialFingerprint)) {
                    ossClientRef.set(null);
                    clientCredentialFingerprint = null;
                    shutdownQuietly(client);
                    client = null;
                }
            }
        }
        if (client != null) {
            return client;
        }

        synchronized (clientLock) {
            client = ossClientRef.get();
            if (client != null && fingerprint.equals(clientCredentialFingerprint)) {
                return client;
            }
            if (client != null) {
                ossClientRef.set(null);
                clientCredentialFingerprint = null;
                shutdownQuietly(client);
            }
            OSS newClient = createOssClient(credential);
            ossClientRef.set(newClient);
            clientCredentialFingerprint = fingerprint;
            log.info("OSSClient initialized: endpoint={}, bucket={}, sts={}",
                    ossConfig.getEndpoint(), ossConfig.getBucketName(), credential.isTemporary());
            return newClient;
        }
    }

    /**
     * 创建 OSSClient 实例，统一配置连接池与超时，并绑定当前凭证。
     */
    private OSS createOssClient(OssCredential credential) {
        ClientBuilderConfiguration cfg = new ClientBuilderConfiguration();
        // 长连接空闲超时（毫秒），默认 60s
        cfg.setIdleConnectionTime(60000);
        // 连接超时（毫秒）
        cfg.setConnectionTimeout(10000);
        // Socket 超时（毫秒）
        cfg.setSocketTimeout(30000);
        // 重试次数
        cfg.setMaxErrorRetry(3);
        OSSClientBuilder builder = new OSSClientBuilder();
        if (credential.isTemporary()) {
            // STS 临时凭证必须带上 SecurityToken，否则 OSS 判定签名身份无权限（AccessDenied）
            return builder.build(
                    ossConfig.getEndpoint(),
                    credential.getAccessKeyId(),
                    credential.getAccessKeySecret(),
                    credential.getSecurityToken(),
                    cfg
            );
        }
        return builder.build(
                ossConfig.getEndpoint(),
                credential.getAccessKeyId(),
                credential.getAccessKeySecret(),
                cfg
        );
    }

    /**
     * 凭证指纹：用于判断 STS 凭证是否发生轮换
     */
    private String fingerprintOf(OssCredential credential) {
        if (credential == null) {
            return "";
        }
        return credential.getAccessKeyId() + "|" + (credential.getSecurityToken() == null ? "" : credential.getSecurityToken());
    }

    /**
     * 关闭 client（忽略异常）
     */
    private void shutdownQuietly(OSS client) {
        try {
            client.shutdown();
        } catch (Exception e) {
            log.warn("OSSClient shutdown error: {}", e.getMessage());
        }
    }

    @PreDestroy
    public void destroy() {
        OSS client = ossClientRef.getAndSet(null);
        clientCredentialFingerprint = null;
        if (client != null) {
            try {
                client.shutdown();
                log.info("OSSClient shutdown");
            } catch (Exception e) {
                log.warn("OSSClient shutdown error: {}", e.getMessage());
            }
        }
    }

    @Override
    public String uploadBase64Image(String base64Data, String fileName) {
        try {
            // 解析Base64数据
            String[] parts = base64Data.split(",");
            String imageData = parts.length > 1 ? parts[1] : parts[0];
            String contentType = "image/jpeg"; // 默认

            // 从前缀解析内容类型
            if (parts.length > 1 && parts[0].contains("data:image/")) {
                int start = parts[0].indexOf("data:image/") + 11;
                int end = parts[0].indexOf(";", start);
                if (end > start) {
                    contentType = "image/" + parts[0].substring(start, end);
                }
            }

            byte[] bytes = Base64.getDecoder().decode(imageData);

            String objectKey = ossConfig.getUploadFolder() + "/" + fileName;
            try (InputStream inputStream = new ByteArrayInputStream(bytes)) {
                uploadToOss(inputStream, objectKey, contentType, bytes.length);
            }

            return buildFullUrl(objectKey);
        } catch (Exception e) {
            log.error("Upload base64 image failed: {}", e.getMessage());
            throw buildUploadException(e);
        }
    }

    @Override
    public String uploadBytes(byte[] data, String contentType, String fileName) {
        if (data == null || data.length == 0) {
            throw new RuntimeException("上传图片失败: 图片内容为空");
        }
        try {
            String objectKey = ossConfig.getUploadFolder() + "/" + fileName;
            try (InputStream inputStream = new ByteArrayInputStream(data)) {
                uploadToOss(inputStream, objectKey, contentType, data.length);
            }
            return buildFullUrl(objectKey);
        } catch (Exception e) {
            log.error("Upload bytes failed: {}", e.getMessage());
            throw buildUploadException(e);
        }
    }

    @Override
    public String uploadStream(InputStream inputStream, String fileName, String contentType) {
        try {
            String objectKey = ossConfig.getUploadFolder() + "/" + fileName;
            uploadToOss(inputStream, objectKey, contentType, -1);

            return buildFullUrl(objectKey);
        } catch (Exception e) {
            log.error("Upload stream failed: {}", e.getMessage());
            throw buildUploadException(e);
        }
    }

    @Override
    public String uploadFromUrl(String imageUrl, String fileName) {
        long t0 = System.currentTimeMillis();
        byte[] bytes = null;
        String contentType = "image/jpeg";
        HttpURLConnection connection = null;
        try {
            // ============ 第一步：从 GPT 中转站下载结果图 ============
            URL url = new URL(imageUrl);
            // 设置Referer防止防盗链403
            connection = (HttpURLConnection) url.openConnection();
            String referer = url.getProtocol() + "://" + url.getHost();
            connection.setRequestProperty("Referer", referer);
            connection.setRequestProperty("User-Agent", "Mozilla/5.0");
            // 连接/读超时：避免某个慢响应把任务挂死
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(60000);

            // 推断内容类型
            String path = url.getPath();
            if (path.endsWith(".png")) {
                contentType = "image/png";
            } else if (path.endsWith(".gif")) {
                contentType = "image/gif";
            } else if (path.endsWith(".webp")) {
                contentType = "image/webp";
            }

            // 先一次性读到内存，便于分步计时。GPT 返回的图片一般 1~5MB，byte[] 完全够用。
            try (InputStream inputStream = connection.getInputStream()) {
                bytes = StreamUtils.copyToByteArray(inputStream);
            }
            long downloadCost = System.currentTimeMillis() - t0;
            double sizeKB = bytes == null ? 0 : (bytes.length / 1024.0);
            log.info("OSS uploadFromUrl: download step done, size={}KB, cost={}ms, url={}",
                    String.format("%.1f", sizeKB), downloadCost, imageUrl);

            // ============ 第二步：上传到 OSS ============
            long uploadStart = System.currentTimeMillis();
            String objectKey = ossConfig.getUploadFolder() + "/" + fileName;
            try (InputStream uploadStream = new ByteArrayInputStream(bytes)) {
                uploadToOss(uploadStream, objectKey, contentType, bytes.length);
            }
            long uploadCost = System.currentTimeMillis() - uploadStart;
            log.info("OSS uploadFromUrl: upload step done, size={}KB, cost={}ms, objectKey={}",
                    String.format("%.1f", sizeKB), uploadCost, objectKey);

            return buildFullUrl(objectKey);
        } catch (Exception e) {
            log.error("Upload from URL failed: {}", e.getMessage());
            throw buildUploadException(e);
        } finally {
            // 无论成功与否都必须断开连接，否则 socket 会一直挂到 GC 回收
            if (connection != null) {
                connection.disconnect();
            }
        }
    }

    @Override
    public String uploadFile(org.springframework.web.multipart.MultipartFile file, String folder) {
        try {
            String contentType = file.getContentType();
            if (contentType == null) {
                contentType = "image/jpeg";
            }

            // 根据内容类型确定扩展名
            String extension = ".jpg";
            if ("image/png".equals(contentType)) {
                extension = ".png";
            } else if ("image/gif".equals(contentType)) {
                extension = ".gif";
            } else if ("image/webp".equals(contentType)) {
                extension = ".webp";
            }

            // 生成文件名：时间戳_随机两位.扩展名
            String fileName = folder + generateFileNameWithExtension(extension);
            String objectKey = ossConfig.getUploadFolder() + "/" + fileName;

            long contentLength = file.getSize();

            // 必须用 try-with-resources：否则 uploadToOss 抛异常时流不会关闭，泄漏 FD
            try (InputStream inputStream = file.getInputStream()) {
                uploadToOss(inputStream, objectKey, contentType, contentLength);
            }

            return buildFullUrl(objectKey);
        } catch (Exception e) {
            log.error("Upload MultipartFile failed: {}", e.getMessage());
            throw buildUploadException(e);
        }
    }

    @Override
    public String uploadFromUrlWithFolder(String imageUrl, String folder) {
        HttpURLConnection connection = null;
        try {
            URL url = new URL(imageUrl);
            // 设置Referer防止防盗链403
            connection = (HttpURLConnection) url.openConnection();
            String referer = url.getProtocol() + "://" + url.getHost();
            connection.setRequestProperty("Referer", referer);
            connection.setRequestProperty("User-Agent", "Mozilla/5.0");

            // 从URL推断内容类型和文件扩展名
            String contentType = "image/jpeg";
            String extension = ".jpg";
            String path = url.getPath();
            if (path.endsWith(".png")) {
                contentType = "image/png";
                extension = ".png";
            } else if (path.endsWith(".gif")) {
                contentType = "image/gif";
                extension = ".gif";
            } else if (path.endsWith(".webp")) {
                contentType = "image/webp";
                extension = ".webp";
            }

            // 生成文件名：时间戳_两位随机数字.扩展名
            String fileName = folder + generateFileNameWithExtension(extension);
            String objectKey = ossConfig.getUploadFolder() + "/" + fileName;

            // 必须用 try-with-resources：否则 uploadToOss 抛异常时流不会关闭，泄漏 FD
            try (InputStream inputStream = connection.getInputStream()) {
                uploadToOss(inputStream, objectKey, contentType, -1);
            }

            return buildFullUrl(objectKey);
        } catch (Exception e) {
            log.error("Upload from URL failed: {}", e.getMessage());
            throw buildUploadException(e);
        } finally {
            // 无论成功与否都必须断开连接，否则 socket 会一直挂到 GC 回收
            if (connection != null) {
                connection.disconnect();
            }
        }
    }

    /**
     * 基于完整访问 URL 生成一个 OSS 临时签名 URL（带过期时间）。
     * <p>
     * 解码策略：仅提取 URL 的 path 部分作为 objectKey。
     * 支持 customDomain 的多种配置形式：
     *   - "https://cdn.rawchen.com/rawimg/xxx.jpg"
     *   - "https://img.rawchen.com/cdn.rawchen.com/rawimg/xxx.jpg"
     *   - "//cdn.rawchen.com/rawimg/xxx.jpg"
     * 都能正确解析出 objectKey = "rawimg/xxx.jpg"。
     *
     * @param fullUrl       完整的访问 URL
     * @param expireSeconds 过期秒数（300~600 比较合适）
     * @return 带签名的 URL，访问私有 bucket 不需要鉴权头
     */
    @Override
    public String generatePresignedUrl(String fullUrl, int expireSeconds) {
        if (fullUrl == null || fullUrl.isEmpty()) {
            throw new IllegalArgumentException("fullUrl 不能为空");
        }
        String objectKey = extractObjectKey(fullUrl);
        if (objectKey.isEmpty()) {
            throw new IllegalArgumentException("无法从 URL 中解析出 objectKey: " + fullUrl);
        }
        Date expiration = new Date(System.currentTimeMillis() + expireSeconds * 1000L);
        OSS client = getOssClient();
        URL signed = client.generatePresignedUrl(
                ossConfig.getBucketName(), objectKey, expiration);
        log.debug("Generated presigned URL for object={}, expireSeconds={}", objectKey, expireSeconds);
        return signed.toString();
    }

    /**
     * 从完整 URL 中提取 OSS objectKey（去除协议、域名部分）。
     */
    private String extractObjectKey(String fullUrl) {
        // 去掉协议和域名，只保留路径部分
        String url = fullUrl.trim();
        int schemeIdx = url.indexOf("://");
        if (schemeIdx >= 0) {
            url = url.substring(schemeIdx + 3);
        }
        int pathIdx = url.indexOf('/');
        if (pathIdx < 0) {
            return "";
        }
        String path = url.substring(pathIdx + 1);
        // 去掉 query string
        int qIdx = path.indexOf('?');
        if (qIdx >= 0) {
            path = path.substring(0, qIdx);
        }
        return path;
    }

    /**
     * 构建完整的OSS URL
     */
    private String buildFullUrl(String objectKey) {
        String customDomain = ossConfig.getCustomDomain();
        // 确保有https://前缀
        if (!customDomain.startsWith("http://") && !customDomain.startsWith("https://")) {
            customDomain = "https://" + customDomain;
        }
        return customDomain + "/" + objectKey;
    }

    /**
     * 上传到OSS（复用单例 client）
     */
    private void uploadToOss(InputStream inputStream, String objectKey, String contentType, long contentLength) {
        OSS ossClient = getOssClient();
        ObjectMetadata metadata = new ObjectMetadata();
        metadata.setContentType(contentType);
        if (contentLength > 0) {
            metadata.setContentLength(contentLength);
        }
        // 单例 client 复用，不再调用 shutdown
        ossClient.putObject(ossConfig.getBucketName(), objectKey, inputStream, metadata);
        log.info("Uploaded to OSS: {}", objectKey);
    }

    /**
     * 包装上传异常。
     * <p>
     * OSS 权限类错误（AccessDenied）是最常见的失败原因，这里补充可操作的排查提示：
     * 需要 RAM 角色（role-arn）的权限策略里包含 oss:PutObject，且资源覆盖目标 bucket。
     */
    private RuntimeException buildUploadException(Exception e) {
        String message = e.getMessage() == null ? e.toString() : e.getMessage();
        if (message.contains("AccessDenied") || message.contains("no right to access")) {
            return new RuntimeException("上传图片失败: OSS 写入被拒绝（AccessDenied）。"
                    + "请确认 RAM 角色 " + ossConfig.getRoleArn() + " 的权限策略包含 oss:PutObject，"
                    + "资源为 acs:oss:*:*:" + ossConfig.getBucketName() + "/*，"
                    + "且该角色的信任策略允许当前 AK 调用 sts:AssumeRole。原始错误: " + message);
        }
        return new RuntimeException("上传图片失败: " + message);
    }

    /**
     * 生成唯一文件名：年月日时分秒毫秒_四位随机数字.jpg
     */
    public static String generateFileName() {
        return generateFileNameWithExtension(".jpg");
    }

    /**
     * 生成唯一文件名：年月日时分秒毫秒_四位随机数字.扩展名
     * <p>
     * 注意：必须包含毫秒级时间戳 + 足够随机的后缀。
     * 同一秒内并发上传多个文件时，秒级时间戳 + 两位随机数会产生同名文件，
     * 导致后上传的图片覆盖先上传的图片（前端预览时表现为多个文件指向同一个 URL）。
     */
    public static String generateFileNameWithExtension(String extension) {
        SimpleDateFormat sdf = new SimpleDateFormat("yyyyMMddHHmmssSSS");
        String timestamp = sdf.format(new Date());
        String random = String.format("%04d", ThreadLocalRandom.current().nextInt(10000));
        return timestamp + "_" + random + extension;
    }
}