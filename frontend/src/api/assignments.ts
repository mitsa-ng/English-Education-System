import { apiClient } from './client';
import type {
  AssignmentDetail,
  AssignmentSummary,
  CreateAssignmentRequest,
  ListAssignmentsQuery,
  PageResult,
  UpdateAssignmentRequest,
} from '../types/api';

/**
 * Assignments API Service
 */
export const assignmentsApi = {
  /**
   * List assignments in a class (students only see PUBLISHED; teachers see all).
   */
  async list(
    classId: string,
    query?: ListAssignmentsQuery,
  ): Promise<PageResult<AssignmentSummary>> {
    return apiClient.get<PageResult<AssignmentSummary>>(`/classes/${classId}/assignments`, {
      params: query as Record<string, string | number | boolean | undefined>,
    });
  },

  /**
   * Get assignment details by ID.
   */
  async get(assignmentId: string): Promise<AssignmentDetail> {
    return apiClient.get<AssignmentDetail>(`/assignments/${assignmentId}`);
  },

  /**
   * Create an assignment under a class.
   */
  async create(
    classId: string,
    data: CreateAssignmentRequest,
  ): Promise<AssignmentDetail> {
    return apiClient.post<AssignmentDetail>(`/classes/${classId}/assignments`, data);
  },

  /**
   * Update assignment attributes, publish status, or due date.
   */
  async patch(
    assignmentId: string,
    data: UpdateAssignmentRequest,
  ): Promise<AssignmentDetail> {
    return apiClient.patch<AssignmentDetail>(`/assignments/${assignmentId}`, data);
  },

  /**
   * Soft-delete / archive an assignment.
   */
  async delete(assignmentId: string): Promise<void> {
    return apiClient.delete<void>(`/assignments/${assignmentId}`);
  },
};
