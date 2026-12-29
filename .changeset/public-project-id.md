---
'vue-datocms': minor
---

Subscribe to a public project with no API token, with the `projectId` option of `useQuerySubscription`

Give a `projectId`, and no `token` or `channelCreationUrl`, to receive the
published content of a public project. `includeDrafts` and `contentLink` need a
`token`. See
[Reading a public project without a token](https://github.com/datocms/vue-datocms/blob/master/src/composables/useQuerySubscription/README.md#reading-a-public-project-without-a-token).

Subscriptions that use a `token` or a `channelCreationUrl` work as before.
