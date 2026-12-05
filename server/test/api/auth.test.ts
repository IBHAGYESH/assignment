import { signToken } from '../../src/auth/jwt';
import {
  createUserWithoutMembership,
  resetDatabase,
  seedOrganization,
  withAdmin
} from '../helpers/db';
import { graphqlRequest, startTestServer, type TestServer } from '../helpers/api';

let server: TestServer;

beforeAll(async () => {
  server = await startTestServer();
});

afterAll(async () => {
  await server.close();
});

beforeEach(resetDatabase);

const ME_QUERY = 'query { me { id email displayName } }';

function errorCode(response: { body: { errors?: Array<{ extensions?: { code?: string } }> } }) {
  return response.body.errors?.[0]?.extensions?.code;
}

describe('authentication', () => {
  test('rejects missing tokens', async () => {
    const response = await graphqlRequest(server.url, null, ME_QUERY);

    expect(errorCode(response)).toBe('UNAUTHENTICATED');
  });

  test('rejects invalid tokens', async () => {
    const response = await graphqlRequest(server.url, 'not-a-token', ME_QUERY);

    expect(errorCode(response)).toBe('UNAUTHENTICATED');
  });

  test('rejects expired tokens', async () => {
    const org = await seedOrganization('org');
    const token = signToken(org.ownerUserId, server.jwtSecret, -1);
    const response = await graphqlRequest(server.url, token, ME_QUERY);

    expect(errorCode(response)).toBe('UNAUTHENTICATED');
  });

  test('returns the current user', async () => {
    const org = await seedOrganization('org');
    const token = signToken(org.ownerUserId, server.jwtSecret);
    const response = await graphqlRequest(server.url, token, ME_QUERY);

    expect(response.body.errors).toBeUndefined();
    expect(response.body.data.me.id).toBe(org.ownerUserId);
  });

  test('rejects a valid user who is not a member of the requested organization', async () => {
    const org = await seedOrganization('org');
    const outsider = await createUserWithoutMembership('outsider');
    const token = signToken(outsider.userId, server.jwtSecret);
    const response = await graphqlRequest(
      server.url,
      token,
      `query($organizationId: ID!) {
        tasks(organizationId: $organizationId) {
          pageInfo { hasNextPage }
        }
      }`,
      { organizationId: org.organizationId }
    );

    expect(errorCode(response)).toBe('FORBIDDEN');
  });

  test('rejects two different organizations in one request', async () => {
    const first = await seedOrganization('first');
    const second = await seedOrganization('second');
    const user = await createUserWithoutMembership('multi');

    await withAdmin(async (client) => {
      await client.query(
        `INSERT INTO memberships (organization_id, user_id, role)
         VALUES ($1, $2, 'member'), ($3, $2, 'member')`,
        [first.organizationId, user.userId, second.organizationId]
      );
    });

    const token = signToken(user.userId, server.jwtSecret);
    const response = await graphqlRequest(
      server.url,
      token,
      `query($first: ID!, $second: ID!) {
        tasks(organizationId: $first) { pageInfo { hasNextPage } }
        taskSummary(organizationId: $second) { totalCount }
      }`,
      { first: first.organizationId, second: second.organizationId }
    );

    expect(errorCode(response)).toBe('BAD_USER_INPUT');
  });
});
