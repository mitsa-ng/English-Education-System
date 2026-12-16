import { apiClient } from './client';
import type {
  AddStudentsRequest,
  AddStudentsResult,
  ListClassStudentsQuery,
  PageResult,
  StudentDetail,
  StudentInClass,
  UpdateStudentRequest,
} from '../types/api';

/**
 * Students API Service
 */
export const studentsApi = {
  /**
   * List all enrolled students for a specific class.
   */
  async list(
    classId: string,
    query?: ListClassStudentsQuery,
  ): Promise<PageResult<StudentInClass>> {
    return apiClient.get<PageResult<StudentInClass>>(`/classes/${classId}/students`, {
      params: query as Record<string, string | number | boolean | undefined>,
    });
  },

  /**
   * Batch add students to a class (returns initial generated credentials).
   */
  async batchAdd(
    classId: string,
    data: AddStudentsRequest,
  ): Promise<AddStudentsResult> {
    return apiClient.post<AddStudentsResult>(`/classes/${classId}/students`, data);
  },

  /**
   * Get student detail profile and submission statistics.
   */
  async get(studentId: string): Promise<StudentDetail> {
    return apiClient.get<StudentDetail>(`/students/${studentId}`);
  },

  /**
   * Update student metadata (seat number, notes, special accommodations).
   */
  async update(
    studentId: string,
    data: UpdateStudentRequest,
  ): Promise<StudentDetail> {
    return apiClient.patch<StudentDetail>(`/students/${studentId}`, data);
  },

  /**
   * Remove a student from class (status changes to REMOVED).
   */
  async remove(classId: string, studentId: string): Promise<void> {
    return apiClient.delete<void>(`/classes/${classId}/students/${studentId}`);
  },
};
