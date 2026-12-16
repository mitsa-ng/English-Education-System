import { ApiError } from '@/api/client';

export function formatDateTime(iso?: string | null): string {
  if (!iso) return '未設定';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '未設定';
  return new Intl.DateTimeFormat('zh-TW', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

export function formatShortDate(iso?: string | null): string {
  if (!iso) return '-';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '-';
  return new Intl.DateTimeFormat('zh-TW', {
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function formatRelativeTime(iso?: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return '剛剛';
  if (diffMin < 60) return `${diffMin} 分鐘前`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours} 小時前`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `${diffDays} 天前`;
  return formatShortDate(iso);
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export interface DueStatusInfo {
  label: string;
  isOverdue: boolean;
  isDueSoon: boolean;
  variant: 'danger' | 'warning' | 'info' | 'neutral';
}

export function getDueStatus(dueAt?: string | null): DueStatusInfo {
  if (!dueAt) {
    return {
      label: '無截止期限',
      isOverdue: false,
      isDueSoon: false,
      variant: 'neutral',
    };
  }
  const dueTime = new Date(dueAt).getTime();
  if (Number.isNaN(dueTime)) {
    return {
      label: '無截止期限',
      isOverdue: false,
      isDueSoon: false,
      variant: 'neutral',
    };
  }
  const diffMs = dueTime - Date.now();
  if (diffMs <= 0) {
    return {
      label: '已截止',
      isOverdue: true,
      isDueSoon: false,
      variant: 'danger',
    };
  }
  const diffHours = Math.ceil(diffMs / (1000 * 60 * 60));
  if (diffHours <= 24) {
    return {
      label: `剩餘 ${diffHours} 小時`,
      isOverdue: false,
      isDueSoon: true,
      variant: 'warning',
    };
  }
  const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
  if (diffDays <= 3) {
    return {
      label: `剩餘 ${diffDays} 天`,
      isOverdue: false,
      isDueSoon: true,
      variant: 'warning',
    };
  }
  return {
    label: `剩餘 ${diffDays} 天`,
    isOverdue: false,
    isDueSoon: false,
    variant: 'info',
  };
}

export function formatInviteCodeInput(raw: string): string {
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  if (cleaned.length <= 4) return cleaned;
  return `${cleaned.slice(0, 4)}-${cleaned.slice(4)}`;
}

export function countEnglishWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export function extractApiErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof ApiError && err.message.trim()) {
    return err.message;
  }
  // 其他例外是程式或瀏覽器的英文訊息，使用者看不懂，只留在 console
  console.error(err);
  return fallback;
}
