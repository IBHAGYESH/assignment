import type { IncomingMessage } from 'node:http';
import {
  sql,
  type ControlledTransaction,
  type Kysely
} from 'kysely';
import { getBearerToken, verifyToken } from '../auth/jwt';
import type { Database } from '../db/types';
import { createLoaders, type Loaders } from './loaders';
import { assertUuid, badUserInput, forbidden, unauthenticated } from './validation';

export interface GraphQLContext {
  userId: string | null;
  organizationId: string | null;
  trx: ControlledTransaction<Database> | null;
  loaders: Loaders | null;
  requireUser(): string;
  requireOrganization(organizationId: string): Promise<ControlledTransaction<Database>>;
  cleanup(success: boolean): Promise<void>;
}

export interface ContextOptions {
  req: IncomingMessage;
  db: Kysely<Database>;
  jwtSecret: string;
}

export async function createContext({
  req,
  db,
  jwtSecret
}: ContextOptions): Promise<GraphQLContext> {
  const token = getBearerToken(req);
  const userId = token ? verifyToken(token, jwtSecret) : null;

  let trx: ControlledTransaction<Database> | null = null;
  let loaders: Loaders | null = null;

  if (userId) {
    trx = await db.startTransaction().execute();

    try {
      await sql`SELECT set_config('app.current_user_id', ${userId}, true)`.execute(trx);
      loaders = createLoaders(trx);
    } catch (error) {
      await trx.rollback().execute().catch(() => undefined);
      throw error;
    }
  }

  const requireUser = (): string => {
    if (!userId) {
      throw unauthenticated();
    }

    return userId;
  };

  let cleaned = false;
  let organizationSelection: Promise<string> | null = null;

  const context: GraphQLContext = {
    userId,
    organizationId: null,
    trx,
    loaders,
    requireUser,
    async requireOrganization(organizationId) {
      const currentUserId = requireUser();

      if (!trx) {
        throw unauthenticated();
      }

      assertUuid(organizationId, 'organizationId');

      if (!organizationSelection) {
        organizationSelection = (async () => {
          const membership = await trx
            .selectFrom('memberships')
            .select(['id'])
            .where('organization_id', '=', organizationId)
            .where('user_id', '=', currentUserId)
            .where('removed_at', 'is', null)
            .executeTakeFirst();

          if (!membership) {
            throw forbidden('You are not a member of this organization');
          }

          await sql`SELECT set_config('app.current_organization_id', ${organizationId}, true)`.execute(
            trx
          );
          context.organizationId = organizationId;
          return organizationId;
        })();
      }

      const selectedOrganizationId = await organizationSelection;

      if (selectedOrganizationId !== organizationId) {
        throw badUserInput('A request may target only one organization');
      }

      return trx;
    },
    async cleanup(success) {
      if (cleaned || !trx) {
        return;
      }

      cleaned = true;

      if (success) {
        await trx.commit().execute();
      } else {
        await trx.rollback().execute();
      }
    }
  };

  return context;
}
