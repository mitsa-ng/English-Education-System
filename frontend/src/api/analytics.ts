import { apiClient } from './client';
import type { PrePostAnalysis, ProgressReport } from '../types/api';

/**
 * Analytics and Statistical Analysis Service
 */
export const analyticsApi = {
  /**
   * Retrieve student longitudinal progress and error trends.
   */
  async studentProgress(
    studentId: string,
    since?: string,
  ): Promise<ProgressReport> {
    return apiClient.get<ProgressReport>(`/students/${studentId}/progress`, {
      params: since ? { since } : undefined,
    });
  },

  /**
   * Compute paired t-test and effect size (Cohen's d) for pre-post assignments.
   */
  async classPrePost(
    classId: string,
    preAssignmentId: string,
    postAssignmentId: string,
  ): Promise<PrePostAnalysis> {
    return apiClient.get<PrePostAnalysis>(
      `/classes/${classId}/analytics/pre-post`,
      {
        params: {
          preAssignmentId,
          postAssignmentId,
        },
      },
    );
  },
};
