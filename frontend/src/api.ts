export type User = { id: string; name: string; email: string; avatar: string | null };
export type EmailItem = {
  id: string;
  recipient: string;
  subject: string;
  scheduledAt: string;
  sentAt: string | null;
  status: 'SCHEDULED' | 'SENDING' | 'SENT' | 'FAILED';
  error?: string | null;
};
export type Sender = { id: string; email: string; name: string | null; active: boolean; maxPerHour: number | null };

const configuredApiUrl = import.meta.env.VITE_API_URL?.trim();

function apiUrl(path: string): string {
  if (!import.meta.env.DEV) {
    return `/api${path.startsWith('/') ? path : `/${path}`}`;
  }

  const apiBaseUrl = (configuredApiUrl || 'http://localhost:4000')
    .replace(/\/+$/, '')
    .replace(/\/api$/, '');
  return `${apiBaseUrl}/api${path.startsWith('/') ? path : `/${path}`}`;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const url = apiUrl(path);
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      credentials: 'include',
      headers: { 'content-type': 'application/json', ...init?.headers },
    });
  } catch (error) {
    console.error('Scheduler API fetch failed', { url, error });
    throw error;
  }
  if (!response.ok) {
    const data = await response.json().catch(() => null) as { error?: string } | null;
    console.error('Scheduler API request returned an error', { url, status: response.status, data });
    throw new Error(data?.error ?? `Request failed (${response.status})`);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export const api = {
  me: () => request<{ user: User | null }>('/auth/me'),
  logout: () => request<void>('/auth/logout', { method: 'POST' }),
  emails: (status: 'scheduled' | 'sent') => request<{ emails: EmailItem[] }>(`/emails?status=${status}`),
  search: (query: string, status: 'scheduled' | 'sent') => request<{ results: EmailItem[] }>(`/emails/search?q=${encodeURIComponent(query)}&status=${status}`),
  senders: () => request<{ senders: Sender[] }>('/senders'),
  createSender: () => request<{
    sender: Pick<Sender, 'id' | 'email' | 'name' | 'maxPerHour'> & { alreadyConnected: boolean };
  }>('/senders/ethereal', { method: 'POST', body: JSON.stringify({}) }),
  slackStatus: () => request<{ connected: boolean }>('/slack/status'),
  disconnectSlack: () => request<void>('/slack', { method: 'DELETE' }),
  schedule: (data: { subject: string; body: string; recipients: string[]; startAt: string; delayBetweenMs: number; hourlyLimit: number }) =>
    request<{ scheduled: number }>('/emails/schedule', { method: 'POST', body: JSON.stringify(data) }),
};

export const googleLoginUrl = apiUrl('/auth/google');
export const slackConnectUrl = apiUrl('/slack/connect');