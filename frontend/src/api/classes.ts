import { apiClient } from './client';
import type {
  ClassDetail,
  ClassSummary,
  CreateClassRequest,
  ListClassesQuery,
  PageResult,
  UpdateClassRequest,
} from '../types/api';

/**
 * Classes API Service
 */
export const classesApi = {
  /**
   * List classes (teachers see created classes; students see enrolled classes).
   */
  async list(query?: ListClassesQuery): Promise<PageResult<ClassSummary>> {
    return apiClient.get<PageResult<ClassSummary>>('/classes', {
      params: query as Record<string, string | number | boolean | undefined>,
    });
  },

  /**
   * Get class details by ID.
   */
  async get(classId: string): Promise<ClassDetail> {
    return apiClient.get<ClassDetail>(`/classes/${classId}`);
  },

  /**
   * Create a new class (Teacher only).
   */
  async create(data: CreateClassRequest): Promise<ClassSummary> {
    return apiClient.post<ClassSummary>('/classes', data);
  },

  /**
   * Update class metadata or toggle invite code.
   */
  async patch(classId: string, data: UpdateClassRequest): Promise<ClassSummary> {
    return apiClient.patch<ClassSummary>(`/classes/${classId}`, data);
  },

  /**
   * Archive / soft-delete class.
   */
  async delete(classId: string): Promise<void> {
    return apiClient.delete<void>(`/classes/${classId}`);
  },

  /**
   * Join a class via invite code (Student only).
   */
  async join(inviteCode: string): Promise<ClassSummary> {
    return apiClient.post<ClassSummary>('/classes/join', { inviteCode });
  },
};
