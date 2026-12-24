import { effectScope, nextTick } from 'vue';
import type { TokenOrProjectIdOptions } from 'datocms-listen';
import { type QueryListenerOptions, useQuerySubscription } from '../';

type Credentials = TokenOrProjectIdOptions;

// Uses the composable with these credentials, and gives the calls to the
// fetcher. The fetcher keeps the request open, thus the composable sends
// no other request.
const fetcherCalls = async (credentials: Credentials) => {
  const fetcher = jest.fn(
    (_input: RequestInfo, _init?: RequestInit) =>
      new Promise<Response>(() => {}),
  );

  const scope = effectScope();

  scope.run(() =>
    useQuerySubscription({
      query: '{ allBlogPosts(first: 1) { title } }',
      fetcher,
      ...credentials,
    }),
  );

  await nextTick();
  await new Promise((resolve) => setTimeout(resolve, 0));

  scope.stop();

  return fetcher.mock.calls;
};

// Gives the headers of the registration request.
const registrationHeaders = async (credentials: Credentials) => {
  const calls = await fetcherCalls(credentials);

  expect(calls).toHaveLength(1);

  return calls[0][1]?.headers;
};

describe('useQuerySubscription', () => {
  describe('the headers of the registration request', () => {
    it('with only a token: sends the Authorization header and no X-Site-Id', async () => {
      expect(await registrationHeaders({ token: 'XXX' })).toStrictEqual({
        Accept: 'application/json',
        Authorization: 'Bearer XXX',
      });
    });

    it('with only a project ID: sends X-Site-Id and no Authorization header', async () => {
      expect(await registrationHeaders({ projectId: '12345' })).toStrictEqual({
        Accept: 'application/json',
        'X-Site-Id': '12345',
      });
    });

    it('with a token and a project ID: sends the two headers', async () => {
      expect(
        await registrationHeaders({ token: 'XXX', projectId: '12345' }),
      ).toStrictEqual({
        Accept: 'application/json',
        Authorization: 'Bearer XXX',
        'X-Site-Id': '12345',
      });
    });
  });

  it('with no token and no project ID: does not subscribe, and sends no request', async () => {
    // The types refuse options with no token and no project ID.
    expect(await fetcherCalls({} as Credentials)).toHaveLength(0);
  });
});

// The compiler checks these values when it runs the tests: a line below
// `@ts-expect-error` must have a type error.
describe('the types of the options', () => {
  const query = '{ allBlogPosts(first: 1) { title } }';

  it('compile', () => {
    const accepted: QueryListenerOptions<unknown, unknown>[] = [
      { query, token: 'XXX' },
      { query, projectId: '12345' },
      { query, token: 'XXX', projectId: '12345' },
      { enabled: false },
      { enabled: false, query },
      { query, token: 'XXX', includeDrafts: true, contentLink: 'v1' },
      { query, projectId: '12345', includeDrafts: false },
    ];

    const refused: QueryListenerOptions<unknown, unknown>[] = [
      // @ts-expect-error no token and no project ID
      { query },
      // @ts-expect-error no token and no project ID
      { query, includeDrafts: true },
      // @ts-expect-error draft records need a token
      { query, projectId: '12345', includeDrafts: true },
      // @ts-expect-error Content Link needs a token
      { query, projectId: '12345', contentLink: 'v1' },
    ];

    expect(accepted).toHaveLength(7);
    expect(refused).toHaveLength(4);
  });
});
