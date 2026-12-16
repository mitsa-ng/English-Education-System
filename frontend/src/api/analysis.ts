import { apiClient } from './client';
import type {
  AnalysisResultDetail,
  ImportAnalysisRequest,
  TriggerAnalysisRequest,
  TriggerAnalysisResponse,
} from '../types/api';

/**
 * AI Essay Analysis API Service
 */
export const analysisApi = {
  /**
   * Trigger automatic analysis for a student submission.
   */
  async triggerAnalyze(
    submissionId: string,
    options?: TriggerAnalysisRequest,
  ): Promise<TriggerAnalysisResponse> {
    return apiClient.post<TriggerAnalysisResponse>(
      `/submissions/${submissionId}/analyze`,
      options ?? {},
    );
  },

  /**
   * Get latest analysis result or full historical analysis records.
   */
  async getAnalysis(
    submissionId: string,
    all = false,
  ): Promise<AnalysisResultDetail | AnalysisResultDetail[]> {
    const res = await apiClient.get<
      AnalysisResultDetail | AnalysisResultDetail[] | { data: AnalysisResultDetail[] }
    >(`/submissions/${submissionId}/analysis`, {
      params: all ? { all: true } : undefined,
    });
    if (all && res && !Array.isArray(res) && 'data' in res) {
      return res.data;
    }
    return res as AnalysisResultDetail | AnalysisResultDetail[];
  },

  /**
   * Import AI essay analysis output (e.g. copied from ChatGPT/Claude web subscription).
   */
  async importResult(
    submissionId: string,
    data: ImportAnalysisRequest,
  ): Promise<AnalysisResultDetail> {
    return apiClient.post<AnalysisResultDetail>(
      `/submissions/${submissionId}/analysis/import`,
      data,
    );
  },
};
