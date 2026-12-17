import { apiClient, ApiError } from './client';
import type { DiscoveryInfo, HealthInfo, UpdateInfo } from '../types/api';

/**
 * Server Discovery and Health Check Service
 */
export const discoveryApi = {
  /**
   * Fetch server metadata (name, teacher, school, features).
   * Can test a remote or local custom URL without changing active client base URL.
   */
  async getDiscoveryInfo(customBaseUrl?: string): Promise<DiscoveryInfo> {
    if (customBaseUrl) {
      const normalized = customBaseUrl.replace(/\/+$/, '');
      const endpoint = normalized.endsWith('/v1')
        ? `${normalized}/discovery`
        : `${normalized}/v1/discovery`;

      const res = await fetch(endpoint, {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });

      if (!res.ok) {
        throw new ApiError(
          '這個網址沒有回應正確的伺服器資料，請確認網址是否正確。',
          res.status,
          'DISCOVERY_FAILED',
        );
      }

      return res.json() as Promise<DiscoveryInfo>;
    }

    return apiClient.get<DiscoveryInfo>('/discovery', { skipAuth: true });
  },

  /** 整站資料庫備份；只有站長（第一位老師）能下載。 */
  downloadBackup(): Promise<Blob> {
    return apiClient.get<Blob>('/backup', { responseType: 'blob' });
  },

  /** 目前版本與更新方式；只有站長能看。 */
  getUpdateInfo(): Promise<UpdateInfo> {
    return apiClient.get<UpdateInfo>('/update');
  },

  /** 請 Render 換成最新版；只有站長能按。 */
  startUpdate(): Promise<void> {
    return apiClient.post<void>('/update');
  },

  /**
   * Health check probe.
   */
  async getHealth(customBaseUrl?: string): Promise<HealthInfo> {
    if (customBaseUrl) {
      const normalized = customBaseUrl.replace(/\/+$/, '');
      const endpoint = normalized.endsWith('/v1')
        ? `${normalized}/health`
        : `${normalized}/v1/health`;

      const res = await fetch(endpoint, {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });

      if (!res.ok) {
        throw new ApiError(
          '伺服器目前無法使用，請稍後再試。',
          res.status,
          'HEALTH_CHECK_FAILED',
        );
      }

      return res.json() as Promise<HealthInfo>;
    }

    return apiClient.get<HealthInfo>('/health', { skipAuth: true });
  },
};
