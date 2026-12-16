import { apiClient } from './client';
import type { Notification, PageResult } from '../types/api';

export interface ListNotificationsQuery {
  page?: number;
  limit?: number;
  unreadOnly?: boolean;
}

/**
 * Notifications API Service
 */
export const notificationsApi = {
  /**
   * List user notifications with pagination and unread filter.
   */
  async list(query?: ListNotificationsQuery): Promise<PageResult<Notification>> {
    return apiClient.get<PageResult<Notification>>('/notifications', {
      params: query as Record<string, string | number | boolean | undefined>,
    });
  },

  /**
   * Mark a single notification as read.
   */
  async markRead(notificationId: string): Promise<void> {
    return apiClient.patch<void>(`/notifications/${notificationId}/read`);
  },

  /**
   * Mark all unread notifications as read.
   */
  async markAllRead(): Promise<void> {
    const unreadResult = await this.list({ unreadOnly: true, limit: 100 });
    const markPromises = unreadResult.data.map((n) => this.markRead(n.id));
    await Promise.all(markPromises);
  },
};
