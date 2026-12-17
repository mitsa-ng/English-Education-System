import { apiClient, ApiError } from './client';
import type { DownloadUrlResponse, UploadRequest, UploadTicket } from '../types/api';

/**
 * File Storage and Presigned URL Upload Service
 */
export const filesApi = {
  /**
   * Request a presigned PUT upload ticket.
   */
  async requestUploadUrl(
    filename: string,
    mimeType: string,
    sizeBytes: number,
    context?: { assignmentId?: string; submissionId?: string; materialId?: string },
  ): Promise<UploadTicket> {
    const payload: UploadRequest = {
      filename,
      mimeType,
      sizeBytes,
      ...(context?.assignmentId ? { assignmentId: context.assignmentId } : {}),
      ...(context?.submissionId ? { submissionId: context.submissionId } : {}),
      ...(context?.materialId ? { materialId: context.materialId } : {}),
    };
    const ticket = await apiClient.post<UploadTicket>('/uploads', payload);
    return { ...ticket, uploadUrl: apiClient.resolveServerUrl(ticket.uploadUrl) };
  },

  /**
   * Upload binary file directly to presigned PUT URL.
   * Supports optional progress tracking callback.
   */
  async uploadToPresignedUrl(
    uploadUrl: string,
    file: Blob | File,
    mimeType: string,
    onProgress?: (percentage: number) => void,
  ): Promise<void> {
    if (onProgress && typeof XMLHttpRequest !== 'undefined') {
      return new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('PUT', uploadUrl, true);
        xhr.setRequestHeader('Content-Type', mimeType);

        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable) {
            const percent = Math.round((event.loaded / event.total) * 100);
            onProgress(percent);
          }
        };

        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve();
          } else {
            reject(
              new ApiError(
                '檔案上傳沒有成功，請再試一次。',
                xhr.status,
                'UPLOAD_FAILED',
              ),
            );
          }
        };

        xhr.onerror = () => {
          reject(new ApiError('上傳中斷，請確認網路連線後再試一次。', 0, 'NETWORK_ERROR', undefined, true));
        };

        xhr.send(file);
      });
    }

    // Fallback to fetch if no progress callback or outside browser
    const res = await fetch(uploadUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': mimeType,
      },
      body: file,
    });

    if (!res.ok) {
      throw new ApiError(
        '檔案上傳沒有成功，請再試一次。',
        res.status,
        'UPLOAD_FAILED',
      );
    }
  },

  /**
   * Get a presigned download URL for an existing attachment.
   */
  async getDownloadUrl(attachmentId: string): Promise<DownloadUrlResponse> {
    const res = await apiClient.get<DownloadUrlResponse>(`/attachments/${attachmentId}/download-url`);
    return { ...res, downloadUrl: apiClient.resolveServerUrl(res.downloadUrl) };
  },
};
