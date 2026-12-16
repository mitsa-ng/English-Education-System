import { apiClient } from './client';
import type {
  BatchGradeEntriesRequest,
  CreateGradeCategoryRequest,
  GradeCategory,
  GradeEntry,
  Gradebook,
  StudentGradeSummary,
  UpdateGradeCategoryRequest,
} from '../types/api';

/**
 * Gradebook and Grade Categories Service
 */
export const gradesApi = {
  // Category management
  async listCategories(classId: string): Promise<GradeCategory[]> {
    const res = await apiClient.get<GradeCategory[] | { data: GradeCategory[] }>(
      `/classes/${classId}/grade-categories`,
    );
    return Array.isArray(res) ? res : res.data;
  },

  async createCategory(
    classId: string,
    data: CreateGradeCategoryRequest,
  ): Promise<GradeCategory> {
    return apiClient.post<GradeCategory>(`/classes/${classId}/grade-categories`, data);
  },

  async updateCategory(
    categoryId: string,
    data: UpdateGradeCategoryRequest,
  ): Promise<GradeCategory> {
    return apiClient.patch<GradeCategory>(`/grade-categories/${categoryId}`, data);
  },

  async deleteCategory(categoryId: string): Promise<void> {
    return apiClient.delete<void>(`/grade-categories/${categoryId}`);
  },

  // Category entries
  async listEntries(categoryId: string): Promise<GradeEntry[]> {
    return (await apiClient.get<{ data: GradeEntry[] }>(`/grade-categories/${categoryId}/entries`)).data;
  },

  async deleteEntry(entryId: string): Promise<void> {
    return apiClient.delete<void>(`/grade-entries/${entryId}`);
  },

  /** 每次呼叫都是「新增」一筆，同類別多筆會取平均；要更正請先 deleteEntry。 */
  async createEntries(
    categoryId: string,
    data: BatchGradeEntriesRequest,
  ): Promise<GradeEntry[]> {
    const res = await apiClient.post<GradeEntry[] | { data: GradeEntry[] }>(
      `/grade-categories/${categoryId}/entries`,
      data,
    );
    return Array.isArray(res) ? res : res.data;
  },

  // Gradebook overview & calculations
  async getGradebook(classId: string): Promise<Gradebook> {
    return apiClient.get<Gradebook>(`/classes/${classId}/grades`);
  },

  async calculateGradebook(classId: string): Promise<Gradebook> {
    return apiClient.post<Gradebook>(`/classes/${classId}/grades/calculate`);
  },

  async getStudentGrades(studentId: string): Promise<StudentGradeSummary[]> {
    const res = await apiClient.get<StudentGradeSummary[] | { data: StudentGradeSummary[] }>(
      `/students/${studentId}/grades`,
    );
    return Array.isArray(res) ? res : res.data;
  },

  // Export CSV
  async exportCsv(classId: string): Promise<Blob> {
    return apiClient.get<Blob>(`/classes/${classId}/grades/export`, {
      responseType: 'blob',
    });
  },
};
