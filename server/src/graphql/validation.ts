import { GraphQLError } from 'graphql';

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && uuidPattern.test(value);
}

export function assertUuid(value: string, field: string): void {
  if (!isUuid(value)) {
    throw badUserInput(`${field} must be a UUID`);
  }
}

export function isDateString(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function assertDateString(value: string, field: string): void {
  if (!isDateString(value)) {
    throw badUserInput(`${field} must be a valid date in YYYY-MM-DD format`);
  }
}

export function assertDateRange(
  from: string | null | undefined,
  to: string | null | undefined
): void {
  if (from) {
    assertDateString(from, 'dueDateFrom');
  }

  if (to) {
    assertDateString(to, 'dueDateTo');
  }

  if (from && to && from > to) {
    throw badUserInput('dueDateFrom must be before or equal to dueDateTo');
  }
}

export function normalizePageSize(first: number | null | undefined): number {
  const requested = first ?? 50;

  if (!Number.isInteger(requested) || requested < 1) {
    throw badUserInput('first must be a positive integer');
  }

  return Math.min(requested, 100);
}

export function badUserInput(message: string): GraphQLError {
  return new GraphQLError(message, {
    extensions: { code: 'BAD_USER_INPUT' }
  });
}

export function unauthenticated(message = 'Authentication required'): GraphQLError {
  return new GraphQLError(message, {
    extensions: { code: 'UNAUTHENTICATED' }
  });
}

export function forbidden(message = 'Not allowed'): GraphQLError {
  return new GraphQLError(message, {
    extensions: { code: 'FORBIDDEN' }
  });
}
