package com.rawchen.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * 阿里云OSS配置类
 */
@Data
@Component
@ConfigurationProperties(prefix = "aliyun.oss")
public class OssConfig {

    /**
     * OSS访问密钥ID
     */
    private String accessKeyId;

    /**
     * OSS访问密钥Secret
     */
    private String accessKeySecret;

    /**
     * RAM角色ARN
     */
    private String roleArn;

    /**
     * OSS Endpoint
     */
    private String endpoint;

    /**
     * Bucket名称
     */
    private String bucketName;

    /**
     * 自定义域名
     */
    private String customDomain;

    /**
     * 是否启用 STS（服务端上传走 AssumeRole 换取临时凭证）
     * <p>
     * 默认 true：配置的 AK/SK 是「带策略模式」的密钥，直接用它上传 OSS 会报
     * AccessDenied（no right to access this object because of bucket acl），
     * 必须换成角色（role-arn）下的临时凭证。
     */
    private Boolean stsEnabled;

    /**
     * STS临时凭证有效期（秒）
     */
    private Long stsExpiration;

    /**
     * 上传文件夹前缀
     */
    private String uploadFolder;
}
