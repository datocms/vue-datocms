# Live real-time updates

`useQuerySubscription` is a Vue composable that you can use to implement client-side updates of the page as soon as the content changes. It uses DatoCMS's [Real-time Updates API](https://www.datocms.com/docs/real-time-updates-api/api-reference) to receive the updated query results in real-time, and is able to reconnect in case of network failures.

Live updates are great both to get instant previews of your content while editing it inside DatoCMS, or to offer real-time updates of content to your visitors (ie. news site).

`useQuerySubscription` is based on the `subscribeToQuery` helper provided by the [datocms-listen](https://www.npmjs.com/package/datocms-listen) package that provide real-time updates for the page when the content changes. Please consult the [datocms-listen package documentation](https://www.npmjs.com/package/datocms-listen) to learn more about how to configure `subscribeToQuery`.

Live updates are great both to get instant previews of your content while editing it inside DatoCMS, or to offer real-time updates of content to your visitors (ie. news site).

## Table of Contents

<!-- START doctoc generated TOC please keep comment here to allow auto update -->
<!-- DON'T EDIT THIS SECTION, INSTEAD RE-RUN doctoc TO UPDATE -->

- [Table of Contents](#table-of-contents)
- [Installation](#installation)
- [Reference](#reference)
- [Keep the API token on your server](#keep-the-api-token-on-your-server)
- [Initialization options](#initialization-options)
- [Reading a public project without a token](#reading-a-public-project-without-a-token)
- [Connection status](#connection-status)
- [Error object](#error-object)
- [Example](#example)

<!-- END doctoc generated TOC please keep comment here to allow auto update -->

## Installation

```
npm install --save vue-datocms
```

## Reference

Import `useQuerySubscription` from `vue-datocms` and use it inside your components setup function like this:

```js
const {
  data: QueryResult | undefined,
  error: ChannelErrorData | null,
  status: ConnectionStatus,
} = useQuerySubscription(options: Options);
```

## Keep the API token on your server

A subscription starts with a registration request, which needs the API token. The response contains the URL of a channel, and the browser opens that URL without a token.

On a website, make this request in a route of your server, for visitors and for editors in Draft Mode. The route uses the `createChannel()` function of [`datocms-listen`](https://github.com/datocms/datocms-listen#keep-the-api-token-on-your-server). Add the package to your project:

```
npm install --save datocms-listen
```

For example, in Nuxt, add the token to the private runtime config, and set its value with the `NUXT_DATOCMS_READONLY_API_TOKEN` environment variable:

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  runtimeConfig: {
    // The keys outside of `public` are available only on the server
    datocmsReadonlyApiToken: "",
    draftModeSecret: "",
  },
});
```

The route sends drafts only to the browsers with a valid Draft Mode session. Use the same check as your pages: here, it is a signed cookie that your site sets when an editor turns Draft Mode on.

```ts
// server/utils/draftMode.ts
import type { H3Event } from "h3";
import jwt from "jsonwebtoken";

export function isDraftModeEnabled(event: H3Event) {
  const cookie = getCookie(event, "draft-mode");
  const { draftModeSecret } = useRuntimeConfig(event);

  try {
    jwt.verify(cookie || "", draftModeSecret);
    return true;
  } catch {
    return false;
  }
}
```

```ts
// server/api/realtime-subscriptions.post.ts
import {
  createChannel,
  RequestRefusedError,
  TooManyRequestsError,
} from "datocms-listen";

export default defineEventHandler(async (event) => {
  const body = await readBody(event);

  if (typeof body?.query !== "string") {
    throw createError({ statusCode: 400, message: "Invalid request body" });
  }

  const { datocmsReadonlyApiToken } = useRuntimeConfig(event);

  try {
    const { url } = await createChannel(body.query, {
      variables: body.variables,
      token: datocmsReadonlyApiToken,
      includeDrafts: isDraftModeEnabled(event),
    });

    return { url };
  } catch (error) {
    if (
      error instanceof RequestRefusedError ||
      error instanceof TooManyRequestsError
    ) {
      // The browser tries again after a 429, and stops after another 4xx status
      const retryAfter = error.response.headers.get("Retry-After");

      if (retryAfter) {
        event.node.res.setHeader("Retry-After", retryAfter);
      }

      throw createError({ statusCode: error.response.status });
    }

    throw error;
  }
});
```

In your component, set `channelCreationUrl` to this route:

```vue
<script setup>
import { onMounted, ref } from "vue";
import { useQuerySubscription } from "vue-datocms";

// Subscribe only in the browser, not during the server-side rendering
const enabled = ref(false);

onMounted(() => {
  enabled.value = true;
});

const { status, error, data } = useQuerySubscription({
  query: `
    query AppQuery($first: IntType) {
      allBlogPosts(first: $first) {
        slug
        title
      }
    }`,
  variables: { first: 10 },
  channelCreationUrl: "/api/realtime-subscriptions",
  enabled,
});
</script>
```

Some points to know about the route:

- **The server decides the options.** The browser sends only the query and its variables. Set `includeDrafts`, `contentLink`, `environment` and the other options in `createChannel()`, with the same values as your pages, and never take them from the request. Make the same access checks too, such as a login: without them, the route gives the content to everyone.
- **Make a new channel for each request.** The browser must open the URL within 15 seconds, and it calls the route again each time it reconnects. Do not cache the response.
- **If the route is on another origin,** its CORS policy must allow the `Content-Type` header and expose the `Retry-After` header.

## Initialization options

| prop               | type                                                                                       | required                                          | description                                                                                        | default                              |
| ------------------ | ------------------------------------------------------------------------------------------ | ------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------ |
| enabled            | boolean                                                                                    | :x:                                               | Whether the subscription has to be performed or not                                                | true                                 |
| query              | string \| [`TypedDocumentNode`](https://github.com/dotansimha/graphql-typed-document-node) | :white_check_mark:                                | The GraphQL query to subscribe                                                                     |                                      |
| channelCreationUrl | string                                                                                     | unless `token` or `projectId` is set              | The URL of [the route of your server](#keep-the-api-token-on-your-server) that creates the channel |                                      |
| token              | string                                                                                     | unless `channelCreationUrl` or `projectId` is set | DatoCMS API token to use, in place of `channelCreationUrl`: only for an app with no server         |                                      |
| projectId          | string                                                                                     | unless `channelCreationUrl` or `token` is set     | ID of a public project, to [read it without a `token`](#reading-a-public-project-without-a-token)  |                                      |
| variables          | Object                                                                                     | :x:                                               | GraphQL variables for the query                                                                    |                                      |
| includeDrafts      | boolean                                                                                    | :x:                                               | If true, draft records will be returned                                                            |                                      |
| excludeInvalid     | boolean                                                                                    | :x:                                               | If true, invalid records will be filtered out                                                      |                                      |
| environment        | string                                                                                     | :x:                                               | The name of the DatoCMS environment where to perform the query (defaults to primary environment)   |                                      |
| contentLink        | `'v1'`, `'vercel-v1'` or `undefined`                                                       | :x:                                               | If true, embed metadata that enable Content Link                                                   |                                      |
| baseEditingUrl     | string                                                                                     | :x:                                               | The base URL of the DatoCMS project                                                                |                                      |
| returnCacheTags    | boolean                                                                                    | :x:                                               | If true, receive the Cache Tags associated with the query                                          |                                      |
| initialData        | Object                                                                                     | :x:                                               | The initial data to use on the first render                                                        |                                      |
| reconnectionPeriod | number                                                                                     | :x:                                               | In case of network errors, the period (in ms) to wait to reconnect                                 | 1000                                 |
| fetcher            | a [fetch-like function](https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API)        | :x:                                               | The fetch function to use to perform the registration query                                        | window.fetch                         |
| eventSourceClass   | an [EventSource-like](https://developer.mozilla.org/en-US/docs/Web/API/EventSource) class  | :x:                                               | The EventSource class to use to open up the SSE connection                                         | window.EventSource                   |
| baseUrl            | string                                                                                     | :x:                                               | The base URL to use to perform the query                                                           | `https://graphql-listen.datocms.com` |

With `channelCreationUrl`, the route sets `includeDrafts`, `environment` and the other options of the request to DatoCMS, and the composable does not accept them.

An app with no server can use `token` in its place, but it cannot keep the token secret: everyone who opens the app can read it.

## Reading a public project without a token

A public project lets anyone read its published content. Give the ID of the project in `projectId`, and no `token` or `channelCreationUrl`:

```js
const { status, error, data } = useQuerySubscription({
  query: `
    query AppQuery {
      allBlogPosts(first: 10) {
        title
      }
    }`,
  projectId: '12345',
});
```

The subscription receives only the published version of the records. `includeDrafts` and `contentLink` need a `token`: to show drafts, use [a route of your server](#keep-the-api-token-on-your-server).

## Connection status

The `status` property represents the state of the server-sent events connection. It can be one of the following:

- `connecting`: the subscription channel is trying to connect
- `connected`: the channel is open, we're receiving live updates
- `closed`: the channel is closed, until the next attempt to connect or, after a fatal error (ie. an invalid query), permanently

## Error object

| prop     | type   | description                                             |
| -------- | ------ | ------------------------------------------------------- |
| code     | string | The code of the error (ie. `INVALID_QUERY`)             |
| message  | string | An human friendly message explaining the error          |
| response | Object | The raw response returned by the endpoint, if available |

If the server refuses a request with a 3xx or 4xx status, the `status` is `closed`, `data` keeps its value, and the `code` of the error is one of these:

- `SUBSCRIPTION_NOT_STARTED`: the server refused the first connection, or its response was not valid
- `SUBSCRIPTION_STOPPED`: the server refused a reconnection

After a 429 or 5xx status, or a network error, `error` does not change, and the composable tries again.

## Example

See the [query subscription example](/examples/src/QuerySubscriptionExample/index.vue). It is a client-only app, so it uses a `token`.
