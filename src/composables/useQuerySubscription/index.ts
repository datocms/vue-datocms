import { Ref, UnwrapRef, ref, unref, watchEffect } from 'vue';

import {
  subscribeToQuery,
  ChannelErrorData,
  ConnectionStatus,
  DistributiveOmit,
  Options,
  RequestRefusedError,
  UnsubscribeFn,
} from 'datocms-listen';

export type SubscribeToQueryOptions<QueryResult, QueryVariables> =
  DistributiveOmit<
    Options<QueryResult, QueryVariables>,
    'onStatusChange' | 'onUpdate' | 'onChannelError'
  >;

export type EnabledQueryListenerOptions<QueryResult, QueryVariables> = {
  /** Whether the subscription has to be performed or not */
  enabled?: true | Ref<boolean>;
  //               ↑ ↑ ↑ ↑ ↑ ↑
  // I would expect to be able to declare here:
  //
  //     enabled?: true | Ref<true>;
  //
  // but Typescript forces me not to do that. Here is a possible explanation.
  //
  // If I declare `Ref<true>`, when I call a function accepting an `EnabledQueryListenerOptions`,
  // I actually pass a `Ref<boolean>` in most of the cases, and Typescript reports an error.
  //
  // And rightfully so, 'cause a `Ref<boolean>` is a bigger type then `Ref<true>`:
  // the set of possible values for `Ref<boolean>` is larger than the set for `Ref<true>`.
  //
  // The `true` type is instead well accepted. Why? What's the difference between
  // the types `true` and `Ref<true>`? I don't have a proper answer to the question.
  //
  // My guess is that when I give to a function a value that belongs to
  // a type that is passed by value (like `true`), Typescript can infer more
  // information compared to the case when I pass an argument by reference
  // (like the `Ref` case). So, adopting a conservative approach, the language
  // reports an error.
  //
  // So, maybe, Typescript is able to take into consideration that a `const enabled = true`,
  // once passed to a function, will always be true, while a `const enabled = ref(true)`
  // results in a `{ value: true }`. In this latter case, the content of the object could be changed,
  // e.g. by the function that I pass the value `enabled` to. So — maybe — Typescript is able to
  // take all this into consideration and treat the different type in very different ways.
  //
  /** The initial data to use while the initial request is being performed */
  initialData?: QueryResult;
} & SubscribeToQueryOptions<QueryResult, QueryVariables>;

export type DisabledQueryListenerOptions<QueryResult, QueryVariables> = {
  /** Whether the subscription has to be performed or not */
  enabled: false | Ref<false>;
  /** The initial data to use while the initial request is being performed */
  initialData?: QueryResult;
} & Partial<SubscribeToQueryOptions<QueryResult, QueryVariables>>;

export type QueryListenerOptions<QueryResult, QueryVariables> =
  | EnabledQueryListenerOptions<QueryResult, QueryVariables>
  | DisabledQueryListenerOptions<QueryResult, QueryVariables>;

/**
 * Makes the error that the composable returns when there is no subscription:
 *
 * - `SUBSCRIPTION_NOT_STARTED`: `subscribeToQuery` rejects before a channel
 *   opens, for example when the server refuses the registration request.
 * - `SUBSCRIPTION_STOPPED`: the server refuses the request of a reconnection.
 */
const subscriptionError = (
  code: 'SUBSCRIPTION_NOT_STARTED' | 'SUBSCRIPTION_STOPPED',
  error: unknown,
): ChannelErrorData => ({
  code,
  message: error instanceof Error ? error.message : String(error),
  fatal: true,
  ...(error && typeof error === 'object' && 'response' in error
    ? { response: error.response }
    : {}),
});

export const useQuerySubscription = <
  QueryResult = any,
  QueryVariables = Record<string, any>,
>({
  enabled = true,
  initialData,
  query,
  token,
  projectId,
  channelCreationUrl,
  ...other
}: QueryListenerOptions<QueryResult, QueryVariables>) => {
  const error = ref<ChannelErrorData | null>(null);
  const data = ref(unref(initialData) || null);
  const status = ref<ConnectionStatus>(
    unref(enabled) ? 'connecting' : 'closed',
  );

  const subscribeToQueryOptions = other;

  watchEffect(async (onCleanup) => {
    if (query && (token || projectId || channelCreationUrl) && unref(enabled)) {
      let unsubscribe: UnsubscribeFn | null = null;
      let active = true;
      let opened = false;

      // Until a channel opens, there is no `unsubscribe` function, and
      // `subscribeToQuery` continues to call the callbacks. Thus they check
      // `active`: a different subscription can own the state.
      onCleanup(() => {
        active = false;
        unsubscribe?.();
        status.value = 'closed';
      });

      // The condition above makes sure that the token, the project ID or the
      // URL has a value. The compiler cannot see which case of the options this
      // is, thus the code states the type.
      const options = {
        ...subscribeToQueryOptions,
        query,
        token,
        projectId,
        channelCreationUrl,
      } as SubscribeToQueryOptions<QueryResult, QueryVariables>;

      try {
        unsubscribe = await subscribeToQuery<QueryResult, QueryVariables>({
          ...options,
          onStatusChange: (connectionStatus) => {
            if (!active) {
              return;
            }

            if (connectionStatus === 'connected') {
              opened = true;
            }

            status.value = connectionStatus;
          },
          onUpdate: ({ response }) => {
            if (!active) {
              return;
            }

            error.value = null;
            data.value = response.data as UnwrapRef<
              NonNullable<QueryResult>
            > | null;
          },
          onChannelError: (errorData) => {
            if (!active) {
              return;
            }

            data.value = null;
            error.value = errorData;
          },
          onError: (event) => {
            // Before a channel opens, `subscribeToQuery` rejects with this
            // error. It makes a new attempt after all the other errors.
            if (active && opened && event.data instanceof RequestRefusedError) {
              error.value = subscriptionError(
                'SUBSCRIPTION_STOPPED',
                event.data,
              );
            }

            options.onError?.(event);
          },
        });

        // The effect can stop before the channel opens
        if (!active) {
          unsubscribe();
        }
      } catch (e) {
        if (!active) {
          return;
        }

        // `data` keeps its value: the initial data, or the last content of an
        // earlier subscription. Only `enabled` can change, thus that content is
        // for the same query.
        error.value = subscriptionError('SUBSCRIPTION_NOT_STARTED', e);
        status.value = 'closed';
      }
    }
  });

  return { data, status, error };
};
