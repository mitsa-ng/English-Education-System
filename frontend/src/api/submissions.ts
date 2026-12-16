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
