package com.rawchen.vo;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * OSS 访问凭证
 * <p>
 * 支持两种形态：
 * <ol>
 *     <li>STS 临时凭证：带 securityToken，有明确过期时间，过期后需要重新 AssumeRole</li>
 *     <li>永久 AK/SK：无 securityToken，永不过期（仅在未配置 STS 角色时兜底使用）</li>
 * </ol>
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class OssCredential {

    /**
     * 访问密钥ID
     */
    private String accessKeyId;

    /**
     * 访问密钥Secret
     */
    private String accessKeySecret;

    /**
     * STS 安全令牌，永久凭证为 null
     */
    private String securityToken;

    /**
     * 过期时间戳（毫秒），永久凭证为 Long.MAX_VALUE
     */
    private long expireTimeMillis;

    /**
     * 是否为 STS 临时凭证
     */
    public boolean isTemporary() {
        return securityToken != null && !securityToken.isEmpty();
    }

    /**
     * 是否已过期（或距离过期不足 marginMillis 毫秒）
     *
     * @param marginMillis 提前量（毫秒）
     */
    public boolean isExpiring(long marginMillis) {
        return System.currentTimeMillis() + marginMillis >= expireTimeMillis;
    }
}
