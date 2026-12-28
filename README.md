# Invite Codes for Pluxum

Official [Pluxum](https://github.com/Pluxum/pluxum) module (`@pluxum/plugin-invites`) for invite-only registration and shareable invite code management.

## Features

- Optional invite-only gate on email/password sign-up (`requireInvite`, automatically exempts initial admin bootstrap).
- Atomic PostgreSQL usage reservation with automatic rollback if registration fails later in the pipeline.
- Shareable registration URLs (`/login?mode=register&invite=PLX-XXXX-XXXX`) that auto-fill the invite code input.
- Management page at `/invites` (plus command palette shortcut) to create, copy, track usage, and revoke invite codes.
- Fine-grained RBAC permissions: `invites.create` and `invites.manage`.
- Clean account removal handling (`registerUserRemoval`).

## Install

In Pluxum (Plugin API `^1.5.0`), open **Admin → Modules → Add module** and install `@pluxum/plugin-invites`.

## Develop

```sh
pnpm install
pnpm typecheck
pnpm test
pnpm build
```

## License

AGPL-3.0-only
