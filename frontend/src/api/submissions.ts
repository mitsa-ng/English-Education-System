import { apiClient } from './client';
import type {
  GradeSubmissionRequest,
  ListSubmissionsQuery,
  MySubmission,
  PageResult,
  SubmissionDetail,
  SubmissionRow,
  SubmitAssignmentRequest,
} from '../types/api';

/**
 * Submissions API Service
 */
export const submissionsApi = {
  /**
   * List student submissions for an assignment (Teacher/Assistant view).
   */
  async listByAssignment(
    assignmentId: string,
    query?: ListSubmissionsQuery,
  ): Promise<PageResult<SubmissionRow>> {
    return apiClient.get<PageResult<SubmissionRow>>(
      `/assignments/${assignmentId}/submissions`,
      {
        params: query as Record<string, string | number | boolean | undefined>,
      },
    );
  },

  /** 全班名單；超過一頁（100 人）時讀完所有頁。 */
  async listAllByAssignment(assignmentId: string): Promise<SubmissionRow[]> {
    const rows: SubmissionRow[] = [];
    for (let page = 1, totalPages = 1; page <= totalPages; page += 1) {
      const res = await submissionsApi.listByAssignment(assignmentId, { page, limit: 100 });
      rows.push(...res.data);
      totalPages = res.pagination.totalPages;
    }
    return rows;
  },

  /** 開始考試；已經開始過則回傳同一份。 */
  async startExam(assignmentId: string): Promise<SubmissionDetail> {
    return apiClient.post<SubmissionDetail>(`/assignments/${assignmentId}/start`);
  },

  /** 一次發還所有已批改的提交。 */
  async returnAllGraded(assignmentId: string): Promise<{ returned: number }> {
    return apiClient.post<{ returned: number }>(`/assignments/${assignmentId}/return`);
  },

  /**
   * List all of the current student's own submissions.
   */
  async listMine(): Promise<MySubmission[]> {
    return (await apiClient.get<{ data: MySubmission[] }>('/submissions/mine')).data;
  },

  /**
   * Get submission detail by ID.
   */
  async get(submissionId: string): Promise<SubmissionDetail> {
    return apiClient.get<SubmissionDetail>(`/submissions/${submissionId}`);
  },

  /**
   * Submit or resubmit an assignment (Student).
   */
  async submit(
    assignmentId: string,
    data: SubmitAssignmentRequest,
  ): Promise<SubmissionDetail> {
    return apiClient.post<SubmissionDetail>(
      `/assignments/${assignmentId}/submissions`,
      data,
    );
  },

  /**
   * Grade submission and optionally return to student.
   */
  async grade(
    submissionId: string,
    data: GradeSubmissionRequest,
  ): Promise<SubmissionDetail> {
    return apiClient.patch<SubmissionDetail>(
      `/submissions/${submissionId}/grade`,
      data,
    );
  },

  /**
   * Return graded submission directly to student.
   */
  async returnToStudent(
    submissionId: string,
    data?: { grade?: number; feedback?: string },
  ): Promise<SubmissionDetail> {
    return apiClient.patch<SubmissionDetail>(
      `/submissions/${submissionId}/grade`,
      {
        ...data,
        returnToStudent: true,
      },
    );
  },
};
