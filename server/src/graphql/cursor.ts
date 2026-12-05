import { badUserInput, isDateString, isUuid } from './validation';

export interface TaskCursor {
  createdAt: Date;
  id: string;
}

interface CursorPayload {
  v: 1;
  createdAt: string;
  id: string;
}

export function encodeTaskCursor(createdAt: Date, id: string): string {
  const payload: CursorPayload = {
    v: 1,
    createdAt: createdAt.toISOString(),
    id
  };

  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

export function decodeTaskCursor(cursor: string): TaskCursor {
  try {
    const decoded = Buffer.from(cursor, 'base64url').toString('utf8');
    const payload = JSON.parse(decoded) as Partial<CursorPayload>;

    if (
      payload.v !== 1 ||
      typeof payload.createdAt !== 'string' ||
      !isDateString(payload.createdAt.slice(0, 10)) ||
      Number.isNaN(Date.parse(payload.createdAt)) ||
      !isUuid(payload.id)
    ) {
      throw new Error('invalid cursor payload');
    }

    return {
      createdAt: new Date(payload.createdAt),
      id: payload.id
    };
  } catch {
    throw badUserInput('Invalid cursor');
  }
}
