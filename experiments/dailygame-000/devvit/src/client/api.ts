import type { ErrorResponse, InitResponse, SubmitResponse } from '../shared/api';

const readResponse = async <T>(response: Response): Promise<T> => {
  const body: unknown = await response.json();
  if (!response.ok) {
    const error = body as Partial<ErrorResponse>;
    throw new Error(error.type === 'error' && typeof error.message === 'string' ? error.message : 'Request failed.');
  }
  return body as T;
};

export const loadGame = async (): Promise<InitResponse> =>
  readResponse<InitResponse>(await fetch('/api/init'));

export const submitPlan = async (ids: number[]): Promise<SubmitResponse> =>
  readResponse<SubmitResponse>(
    await fetch('/api/submit', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ids }),
    })
  );
