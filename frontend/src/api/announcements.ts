import { apiClient } from './client';
import type {
  Announcement,
  CreateAnnouncementRequest,
  PageResult,
} from '../types/api';

/**
 * Announcements API Service
 */
export const announcementsApi = {
  /**
   * List announcements published for a class.
   */
  async list(
    classId: string,
    query?: { page?: number; limit?: number },
  ): Promise<PageResult<Announcement>> {
    return apiClient.get<PageResult<Announcement>>(
      `/classes/${classId}/announcements`,
      {
        params: query,
      },
    );
  },

  /**
   * Create and publish an announcement to class students.
   */
  async create(
    classId: string,
    data: CreateAnnouncementRequest,
  ): Promise<Announcement> {
    return apiClient.post<Announcement>(
      `/classes/${classId}/announcements`,
      data,
    );
  },

  /**
   * Delete an announcement.
   */
  async delete(announcementId: string, classId?: string): Promise<void> {
    const endpoint = classId
      ? `/classes/${classId}/announcements/${announcementId}`
      : `/announcements/${announcementId}`;
    return apiClient.delete<void>(endpoint);
  },
};
