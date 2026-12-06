package com.rawchen.service;

import com.rawchen.vo.OssCredential;
import com.rawchen.vo.StsTokenVO;

/**
 * OSS STS服务接口
 */
public interface OssStsService {

    /**
     * 获取STS临时凭证
     *
     * @return STS临时凭证
     */
    StsTokenVO getStsToken();

    /**
     * 获取当前可用的 OSS 访问凭证（服务端上传 OSS 使用）。
     * <p>
     * 配置了 role-arn 时走 STS AssumeRole 换取带 SecurityToken 的临时凭证，
     * 凭证在本地缓存，临近过期自动续期；未配置 role-arn 时返回配置中的永久 AK/SK。
     *
     * @return 可用的 OSS 访问凭证
     */
    OssCredential getValidCredential();
}
