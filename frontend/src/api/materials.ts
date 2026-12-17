import { apiClient } from './client';
import type { Material, PageResult, SaveMaterialRequest } from '../types/api';

/**
 * Class Materials API Service
 */
export const materialsApi = {
  async list(classId: string, query?: { page?: number; limit?: number }): Promise<PageResult<Material>> {
    return apiClient.get<PageResult<Material>>(`/classes/${classId}/materials`, { params: query });
  },

  async create(classId: string, data: SaveMaterialRequest): Promise<Material> {
    return apiClient.post<Material>(`/classes/${classId}/materials`, data);
  },

  /** 整份覆寫：沒帶的說明與連結會被清空。 */
  async update(materialId: string, data: SaveMaterialRequest): Promise<Material> {
    return apiClient.put<Material>(`/materials/${materialId}`, data);
  },

  async delete(materialId: string): Promise<void> {
    return apiClient.delete<void>(`/materials/${materialId}`);
  },

  async deleteAttachment(materialId: string, attachmentId: string): Promise<void> {
    return apiClient.delete<void>(`/materials/${materialId}/attachments/${attachmentId}`);
  },
};
