import { apiClient } from './client';
import type {
  AssignmentDetail,
  AssignmentGroup,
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

  /** 整份取代分組；空陣列＝取消分組。 */
  async setGroups(assignmentId: string, groups: AssignmentGroup[]): Promise<AssignmentDetail> {
    return apiClient.put<AssignmentDetail>(`/assignments/${assignmentId}/groups`, { groups });
  },

  async copy(assignmentId: string, data: { classIds: string[]; publishNow: boolean }): Promise<void> {
    await apiClient.post(`/assignments/${assignmentId}/copy`, data);
  },

  /** 讀出考卷檔案的文字，不會存檔。 */
  async extractQuestions(file: File): Promise<{ text: string; imageCount: number; readByAi?: boolean }> {
    const form = new FormData();
    form.append('file', file);
    return apiClient.post('/questions/extract', form);
  },

  /** 下載考場包（給離線考場程式，不含標準答案）。 */
  async getExamPack(assignmentId: string): Promise<Record<string, unknown>> {
    return apiClient.get(`/assignments/${assignmentId}/exam-pack`);
  },

  /** 匯入考場程式匯出的答卷檔。 */
  async importExamAnswers(
    assignmentId: string,
    file: unknown,
  ): Promise<{ imported: number; skipped: { studentId: string; reason: string }[] }> {
    return apiClient.post(`/assignments/${assignmentId}/exam-pack/import`, file);
  },

  async deleteAttachment(assignmentId: string, attachmentId: string): Promise<void> {
    return apiClient.delete<void>(`/assignments/${assignmentId}/attachments/${attachmentId}`);
  },
};
