import type { DistributiveOmit, Options } from 'datocms-listen';
import { type EffectScope, type Ref, effectScope, ref } from 'vue';
import { type QueryListenerOptions, useQuerySubscription } from '../';

type ModeOptions = DistributiveOmit<
  Options<unknown, unknown>,
  'query' | 'variables' | 'onUpdate'
>;

const query = '{ allBlogPosts(first: 1) { title } }';
const baseUrl = 'https://listen.example.com';
const projectId = '12345';
const channelCreationUrl = '/api/realtime-subscriptions';
const channelUrl = 'https://graphql-listen.datocms.com/channels/foo';

class MockEventSource {
  static readonly CLOSED = 2;
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;

  static instances: MockEventSource[] = [];

  readyState = MockEventSource.OPEN;
  listeners: Record<string, (event: unknown) => void> = {};

  close = jest.fn(() => {
    this.readyState = MockEventSource.CLOSED;
  });

  constructor(public url: string) {
    MockEventSource.instances.push(this);
  }

  addEventListener(name: string, listener: (event: unknown) => void) {
    this.listeners[name] = listener;
  }

  emit(name: string, data?: unknown) {
    this.listeners[name]({ data: JSON.stringify(data) });
  }
}

const makeFetcher = () =>
  jest.fn(
    async (_input: RequestInfo, _init?: RequestInit) =>
      ({
        status: 200,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({ url: channelUrl }),
      }) as Response,
  );

const refusedResponse = {
  status: 401,
  statusText: 'Unauthorized',
} as Response;

const makeRefusingFetcher = () =>
  jest.fn(async (_input: RequestInfo, _init?: RequestInit) => refusedResponse);

const flushPromises = () => new Promise((resolve) => setTimeout(resolve, 0));

// subscribeToQuery looks at the state of the channel every 300 ms
const waitForReconnection = () =>
  new Promise((resolve) => setTimeout(resolve, 400));

describe('useQuerySubscription', () => {
  let scope: EffectScope;
  let result: ReturnType<typeof useQuerySubscription>;

  const subscribe = async (
    modeOptions: ModeOptions,
    otherOptions:
      | { enabled: false }
      | {
          enabled?: Ref<boolean>;
          initialData?: unknown;
          onError?: (event: MessageEvent) => void;
        } = {},
    fetcher = makeFetcher(),
  ) => {
    scope.run(() => {
      result = useQuerySubscription({
        query,
        variables: { first: 1 },
        fetcher,
        reconnectionPeriod: 1,
        eventSourceClass:
          MockEventSource as unknown as typeof window.EventSource,
        ...modeOptions,
        ...otherOptions,
      });
    });

    await flushPromises();

    return fetcher;
  };

  beforeEach(() => {
    MockEventSource.instances = [];
    scope = effectScope();
  });

  afterEach(() => {
    scope.stop();
  });

  it('with only a token: sends the token to DatoCMS', async () => {
    const fetcher = await subscribe({ token: 'XXX' });

    expect(fetcher).toHaveBeenCalledTimes(1);

    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe('https://graphql-listen.datocms.com');
    expect(init?.headers).toStrictEqual({
      Accept: 'application/json',
      Authorization: 'Bearer XXX',
    });
  });

  it('with a token and a base URL: sends the token to the base URL', async () => {
    const fetcher = await subscribe({ token: 'XXX', baseUrl });

    expect(fetcher).toHaveBeenCalledTimes(1);

    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe(baseUrl);
    expect(init?.headers).toHaveProperty('Authorization', 'Bearer XXX');
  });

  it('with only a project ID: sends it, and no Authorization header', async () => {
    const fetcher = await subscribe({ projectId });

    expect(fetcher).toHaveBeenCalledTimes(1);

    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe('https://graphql-listen.datocms.com');
    expect(init?.headers).toStrictEqual({
      Accept: 'application/json',
      'X-Site-Id': projectId,
    });
  });

  it('with a token and a project ID: sends the two', async () => {
    const fetcher = await subscribe({ token: 'XXX', projectId });

    const [, init] = fetcher.mock.calls[0];
    expect(init?.headers).toStrictEqual({
      Accept: 'application/json',
      Authorization: 'Bearer XXX',
      'X-Site-Id': projectId,
    });
  });

  it('with a channel creation URL: sends only the query and the variables to it', async () => {
    const fetcher = await subscribe({ channelCreationUrl });

    expect(fetcher).toHaveBeenCalledTimes(1);

    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe(channelCreationUrl);
    expect(init?.headers).toStrictEqual({ 'Content-Type': 'application/json' });
    expect(JSON.parse(init?.body as string)).toStrictEqual({
      query,
      variables: { first: 1 },
    });
  });

  it('with a channel creation URL: receives the updates of the channel', async () => {
    await subscribe({ channelCreationUrl });

    expect(MockEventSource.instances).toHaveLength(1);

    const [eventSource] = MockEventSource.instances;
    expect(eventSource.url).toBe(channelUrl);

    const data = { allBlogPosts: [{ title: 'Hello' }] };

    eventSource.emit('open');
    eventSource.emit('update', { response: { data } });
    await flushPromises();

    expect(result.status.value).toBe('connected');
    expect(result.error.value).toBeNull();
    expect(result.data.value).toEqual(data);

    scope.stop();

    expect(eventSource.close).toHaveBeenCalled();
  });

  it('with a refused registration: returns the closed status and an error', async () => {
    const onError = jest.fn();
    const fetcher = await subscribe(
      { channelCreationUrl },
      { onError },
      makeRefusingFetcher(),
    );

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(MockEventSource.instances).toHaveLength(0);
    expect(result.status.value).toBe('closed');
    expect(result.data.value).toBeNull();
    expect(result.error.value).toStrictEqual({
      code: 'SUBSCRIPTION_NOT_STARTED',
      message: 'Invalid status code: 401 Unauthorized',
      fatal: true,
      response: refusedResponse,
    });
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('with a refused registration: keeps the initial data', async () => {
    const initialData = { allBlogPosts: [{ title: 'Initial' }] };

    await subscribe(
      { channelCreationUrl },
      { initialData },
      makeRefusingFetcher(),
    );

    expect(result.error.value).toHaveProperty(
      'code',
      'SUBSCRIPTION_NOT_STARTED',
    );
    expect(result.data.value).toEqual(initialData);
  });

  it('with a refused registration after `enabled` changes: keeps the last content', async () => {
    const enabled = ref(true);
    const initialData = { allBlogPosts: [{ title: 'Initial' }] };
    const data = { allBlogPosts: [{ title: 'Hello' }] };

    await subscribe(
      { channelCreationUrl },
      { enabled, initialData },
      makeRefusingFetcher().mockImplementationOnce(makeFetcher()),
    );

    MockEventSource.instances[0].emit('open');
    MockEventSource.instances[0].emit('update', { response: { data } });
    await flushPromises();

    enabled.value = false;
    await flushPromises();
    enabled.value = true;
    await flushPromises();

    expect(result.status.value).toBe('closed');
    expect(result.error.value).toHaveProperty(
      'code',
      'SUBSCRIPTION_NOT_STARTED',
    );
    expect(result.data.value).toEqual(data);
  });

  it('with a server error, then a refused registration: returns the same error', async () => {
    const fetcher = await subscribe(
      { channelCreationUrl },
      {},
      makeRefusingFetcher().mockResolvedValueOnce({ status: 500 } as Response),
    );

    await waitForReconnection();

    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(result.status.value).toBe('closed');
    expect(result.error.value).toHaveProperty(
      'code',
      'SUBSCRIPTION_NOT_STARTED',
    );
  });

  it('with a first response that has no channel URL: returns the same error', async () => {
    const fetcher = await subscribe(
      { channelCreationUrl },
      {},
      makeFetcher().mockResolvedValue({
        status: 200,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({}),
      } as Response),
    );

    await waitForReconnection();

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(result.status.value).toBe('closed');
    expect(result.error.value).toHaveProperty(
      'code',
      'SUBSCRIPTION_NOT_STARTED',
    );
  });

  it('with too many requests: returns no error, and connects after the wait', async () => {
    const fetcher = await subscribe(
      { channelCreationUrl },
      {},
      makeFetcher().mockResolvedValueOnce({
        status: 429,
        headers: new Headers({ 'Retry-After': '1' }),
      } as Response),
    );

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(result.status.value).toBe('closed');
    expect(result.error.value).toBeNull();

    await new Promise((resolve) => setTimeout(resolve, 1100));

    expect(fetcher).toHaveBeenCalledTimes(2);

    MockEventSource.instances[0].emit('open');

    expect(result.status.value).toBe('connected');
    expect(result.error.value).toBeNull();
  });

  it('with a refused reconnection: returns the closed status and an error, and keeps the data', async () => {
    const onError = jest.fn();
    const fetcher = await subscribe(
      { channelCreationUrl },
      { onError },
      makeRefusingFetcher().mockImplementationOnce(makeFetcher()),
    );

    const [eventSource] = MockEventSource.instances;
    const data = { allBlogPosts: [{ title: 'Hello' }] };

    eventSource.emit('open');
    eventSource.emit('update', { response: { data } });
    await flushPromises();

    expect(result.status.value).toBe('connected');

    eventSource.close();
    await waitForReconnection();

    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(result.status.value).toBe('closed');
    expect(result.data.value).toEqual(data);
    expect(result.error.value).toStrictEqual({
      code: 'SUBSCRIPTION_STOPPED',
      message: 'Invalid status code: 401 Unauthorized',
      fatal: true,
      response: refusedResponse,
    });
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('with a server error on a reconnection: returns no error, and connects again', async () => {
    const onError = jest.fn();
    const fetcher = await subscribe(
      { channelCreationUrl },
      { onError },
      makeFetcher()
        .mockImplementationOnce(makeFetcher())
        .mockResolvedValueOnce({ status: 500 } as Response),
    );

    MockEventSource.instances[0].emit('open');
    MockEventSource.instances[0].close();
    await waitForReconnection();

    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(result.error.value).toBeNull();

    MockEventSource.instances[1].emit('open');

    expect(result.status.value).toBe('connected');
  });

  it('when the effect stops after a reconnection: closes the new channel', async () => {
    await subscribe({ channelCreationUrl });

    MockEventSource.instances[0].emit('open');
    await flushPromises();
    MockEventSource.instances[0].close();
    await waitForReconnection();

    const [, eventSource] = MockEventSource.instances;
    eventSource.emit('open');

    scope.stop();

    expect(eventSource.close).toHaveBeenCalled();
    expect(result.status.value).toBe('closed');
  });

  it('when the effect stops before the channel opens: closes the channel', async () => {
    await subscribe({ channelCreationUrl });

    const [eventSource] = MockEventSource.instances;

    scope.stop();
    eventSource.emit('open');
    await flushPromises();

    expect(eventSource.close).toHaveBeenCalled();
  });

  it('when `enabled` changes: the old subscription does not change the status of the new one', async () => {
    const enabled = ref(true);
    await subscribe({ channelCreationUrl }, { enabled });

    MockEventSource.instances[0].emit('open');
    await flushPromises();

    enabled.value = false;
    await flushPromises();

    expect(result.status.value).toBe('closed');

    enabled.value = true;
    await flushPromises();

    expect(result.status.value).toBe('connecting');

    MockEventSource.instances[1].emit('open');
    await waitForReconnection();

    expect(result.status.value).toBe('connected');
  });

  it('when `enabled` changes before the channel opens: the old subscription does not change the state of the new one', async () => {
    const enabled = ref(true);
    await subscribe({ channelCreationUrl }, { enabled });

    enabled.value = false;
    await flushPromises();

    expect(result.status.value).toBe('closed');

    enabled.value = true;
    await flushPromises();

    const [oldEventSource, eventSource] = MockEventSource.instances;
    const data = { allBlogPosts: [{ title: 'Hello' }] };

    eventSource.emit('open');
    eventSource.emit('update', { response: { data } });
    oldEventSource.emit('open');
    oldEventSource.emit('update', { response: { data: null } });
    await flushPromises();

    expect(oldEventSource.close).toHaveBeenCalled();
    expect(result.status.value).toBe('connected');
    expect(result.data.value).toEqual(data);
  });

  it('when `enabled` changes before a refusal: the old subscription sets no error', async () => {
    let refuse = () => {};
    const enabled = ref(true);

    await subscribe(
      { channelCreationUrl },
      { enabled },
      makeFetcher().mockReturnValueOnce(
        new Promise<Response>((resolve) => {
          refuse = () => resolve(refusedResponse);
        }),
      ),
    );

    enabled.value = false;
    await flushPromises();
    enabled.value = true;
    await flushPromises();

    MockEventSource.instances[0].emit('open');
    refuse();
    await flushPromises();

    expect(result.status.value).toBe('connected');
    expect(result.error.value).toBeNull();
  });

  it('with no token, no project ID and no channel creation URL: sends no request', async () => {
    // The types refuse these options.
    const withNothing = await subscribe({} as ModeOptions);
    const withBaseUrl = await subscribe({ baseUrl } as ModeOptions);

    expect(withNothing).not.toHaveBeenCalled();
    expect(withBaseUrl).not.toHaveBeenCalled();
  });

  it('with `enabled: false`: sends no request', async () => {
    const fetcher = await subscribe({ channelCreationUrl }, { enabled: false });

    expect(fetcher).not.toHaveBeenCalled();
    expect(result.status.value).toBe('closed');
  });
});

// The compiler checks this code when it runs the tests: a line below
// `@ts-expect-error` must have a type error.
describe('the types of the options', () => {
  const maybeToken = undefined as string | undefined;

  it('require a token, a project ID or a channel creation URL', () => {
    const accepted: QueryListenerOptions<unknown, unknown>[] = [
      { query, token: 'XXX' },
      { query, token: 'XXX', baseUrl, includeDrafts: true },
      { query, projectId },
      { query, projectId, baseUrl, includeDrafts: false },
      { query, token: 'XXX', projectId, includeDrafts: true },
      { query, token: maybeToken, projectId },
      { query, channelCreationUrl },
      { enabled: false },
      { enabled: false, query },
    ];

    const refused: QueryListenerOptions<unknown, unknown>[] = [
      // @ts-expect-error no token, no project ID and no channel creation URL
      { query },
      // @ts-expect-error the token is possibly undefined
      { query, token: maybeToken },
      // @ts-expect-error a base URL needs a token or a project ID
      { query, baseUrl },
      // @ts-expect-error the token and the channel creation URL exclude each other
      { query, token: 'XXX', channelCreationUrl },
      // @ts-expect-error the project ID and the channel creation URL exclude each other
      { query, projectId, channelCreationUrl },
      // @ts-expect-error draft records need a token
      { query, projectId, includeDrafts: true },
      // @ts-expect-error Content Link needs a token
      { query, projectId, contentLink: 'v1' },
      // @ts-expect-error the route sets the options of the request
      { query, channelCreationUrl, includeDrafts: true },
    ];

    expect(accepted).toHaveLength(9);
    expect(refused).toHaveLength(8);
  });
});
