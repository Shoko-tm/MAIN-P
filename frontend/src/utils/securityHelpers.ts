import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client';
import type { SecuritySummaryResponse } from '../types/api';

export function describeEventType(eventType: string): string {
  switch (eventType) {
    case 'password_login':
      return 'Вход по паролю';
    case 'google_login':
      return 'Вход через Google';
    case 'password_change':
      return 'Смена пароля';
    case 'password_reset':
      return 'Сброс пароля';
    default:
      return eventType;
  }
}

export function formatSecurityTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function useSecuritySummary(enabled: boolean) {
  const [summary, setSummary] = useState<SecuritySummaryResponse | null>(null);

  const reload = useCallback(async () => {
    if (!enabled) {
      setSummary(null);
      return;
    }
    try {
      const data = await api.getSecuritySummary();
      setSummary(data);
    } catch {
      setSummary(null);
    }
  }, [enabled]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { summary, reload };
}
