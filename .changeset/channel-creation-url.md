---
'vue-datocms': minor
---

Keep the API token on your server, with the `channelCreationUrl` option of `useQuerySubscription`

Set `channelCreationUrl` to a route of your server that calls `createChannel()`
of `datocms-listen` with the API token, and give no `token`. The same route
serves visitors and editors in Draft Mode. See
[Keep the API token on your server](https://github.com/datocms/vue-datocms/blob/master/src/composables/useQuerySubscription/README.md#keep-the-api-token-on-your-server).

Subscriptions that use a `token` work as before.
