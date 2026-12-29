# vue-datocms

## 8.2.0

### Minor Changes

- b76b582: Keep the API token on your server, with the `channelCreationUrl` option of `useQuerySubscription`
  
  Set `channelCreationUrl` to a route of your server that calls `createChannel()`
  of `datocms-listen` with the API token, and give no `token`. The same route
  serves visitors and editors in Draft Mode. See
  [Keep the API token on your server](https://github.com/datocms/vue-datocms/blob/master/src/composables/useQuerySubscription/README.md#keep-the-api-token-on-your-server).
  
  Subscriptions that use a `token` work as before.

### Patch Changes

- b76b582: Report a subscription that the server refuses
  
  When the server refused the request that starts a subscription, the status
  stayed `connecting` and `error` stayed empty. The status is now `closed`, and
  `error` has the code `SUBSCRIPTION_NOT_STARTED`. When the server refuses a
  reconnection, `error` has the code `SUBSCRIPTION_STOPPED`.
- b76b582: Close the subscription of a component that unmounts before the connection opens
- b76b582: Close the subscription on unmount also after a reconnection

## 8.1.19

### Patch Changes

- 624c502: Move to `datocms-structured-text` 6.x, so you don't end up with two copies of it
  
  If your app already depends on `datocms-structured-text-utils` 6.x, you have been
  getting a second copy of it — a 5.x one — tucked under vue-datocms, because we
  asked for `^5`. Two copies mean a bigger bundle and two versions of types that
  should be one. This release asks for `^6` instead, and the duplicate goes away.
  
  Nothing to do on your side, and nothing changes at runtime: 6.0.0 of these
  packages was a version bump and nothing else, so every type and helper is exactly
  what it was before.
