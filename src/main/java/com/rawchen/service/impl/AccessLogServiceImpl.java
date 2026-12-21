package com.rawchen.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.rawchen.dto.ChartItemResponse;
import com.rawchen.dto.TopGalleriesByAccess;
import com.rawchen.dto.TrendItemResponse;
import com.rawchen.entity.AccessLog;
import com.rawchen.mapper.AccessLogMapper;
import com.rawchen.service.AccessLogService;
import com.rawchen.util.IpUtil;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

/**
 * 访问日志服务实现类
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class AccessLogServiceImpl extends ServiceImpl<AccessLogMapper, AccessLog> implements AccessLogService {

    @Autowired
    IpUtil ipUtil;

    @Override
    public void logAccess(Long userId, Long galleryId, String ip, String userAgent, String action) {
        try {
            AccessLog accessLog = new AccessLog();
            accessLog.setIp(ip);
            accessLog.setUserAgent(userAgent);
            accessLog.setAction(action);
            accessLog.setRegion(ipUtil.getRegion(ip));
            accessLog.setUserId(userId);
            accessLog.setGalleryId(galleryId);
            save(accessLog);
        } catch (Exception e) {
            // 访问日志属于旁路统计，写入失败不应影响主业务（如图集列表/详情）
            log.warn("记录访问日志失败: action={}, ip={}, err={}", action, ip, e.getMessage());
        }
    }

    @Override
    public void logCardKeyAccess(Long userId, String ip, String userAgent, String action) {
        try {
            AccessLog accessLog = new AccessLog();
            accessLog.setIp(ip);
            accessLog.setUserAgent(userAgent);
            accessLog.setAction(action);
            accessLog.setRegion(ipUtil.getRegion(ip));
            accessLog.setUserId(userId);
            save(accessLog);
        } catch (Exception e) {
            log.warn("记录卡密访问日志失败: action={}, ip={}, err={}", action, ip, e.getMessage());
        }
    }

    @Override
    public List<AccessLog> getRecentAccess(int limit) {
        LambdaQueryWrapper<AccessLog> wrapper = new LambdaQueryWrapper<>();
        wrapper.ge(AccessLog::getCreateTime, LocalDateTime.now().minusDays(1))
               .orderByDesc(AccessLog::getCreateTime);
        return list(wrapper);
    }

    @Override
    public long countUniqueVisitorsSince(LocalDateTime startTime) {
        return baseMapper.countUniqueVisitorsSince(startTime);
    }

    @Override
    public long countAccessSince(LocalDateTime startTime) {
        LambdaQueryWrapper<AccessLog> wrapper = new LambdaQueryWrapper<>();
        wrapper.ge(AccessLog::getCreateTime, startTime);
        return count(wrapper);
    }

    @Override
    public List<TopGalleriesByAccess> getTopGalleriesByAccess(int limit) {
        return baseMapper.findTopGalleriesByAccess(LocalDateTime.now().minusDays(30), limit);
    }

    @Override
    public List<Map<String, Object>> getTrendChart() {
        LocalDateTime startDate = LocalDateTime.now().minusDays(29).withHour(0).withMinute(0).withSecond(0);
        return baseMapper.findTrendChart(startDate);
    }

    @Override
    public List<ChartItemResponse> getTopGalleriesByAccessWithTitles(int limit) {
        return baseMapper.findTopGalleriesByAccessWithTitles(LocalDateTime.now().minusDays(30), limit);
    }
}
