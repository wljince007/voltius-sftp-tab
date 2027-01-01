# Local SFTP Tab (`voltius-sftp-tab`)

A Voltius plugin that opens a local `sftp` client terminal tab for the current SSH session — from the session tab/pane context menu — with editable launch templates for Linux, macOS and Windows.

## Features

- Session context menu entry **Open SFTP tab** for SSH sessions (tab right-click, pane header, host session rows).
- A rebindable keyboard shortcut in **Settings → Shortcuts** (unbound by default) that opens the tab for the active SSH session; the context menu shows its current binding.
- Opens a new local terminal tab right after the source SSH tab, titled `sftp_<connection>`, running the local `sftp` executable.
- Three per-platform launch templates (`command`, `args`, `env`, `cwd`) editable in **Settings → Plugins → Local SFTP Tab**. Only fields that differ from the defaults are stored, so a corrected default reaches existing users.
- Defaults follow the usual sftp arguments:

  ```text
  -oServerAliveInterval=30
  -oServerAliveCountMax=1051200
  -oTCPKeepAlive=yes
  ```

  Host-key checking is deliberately left to the user's `~/.ssh/config`: the tab is a terminal, so `sftp` can ask, and the plugin cannot see the host keys Voltius has stored.

- Connection handling:
  - Hosts managed by `~/.ssh/config` pass `[user@]<alias>` to `sftp`, letting OpenSSH resolve ProxyJump/ProxyCommand/IdentityFile itself. The username and key held by Voltius are kept.
  - Other hosts get `-i <temp key file> -oIdentitiesOnly=yes` (when Voltius has vault-held key material), `-P <port>` for non-default ports, and `[user@]host`. For a host that signs in with an agent key, Voltius writes that public key to `{keyFile}` and removes the option itself, so **a crowded agent no longer causes "Too many authentication failures"** — this needs the host release that includes [VoltiusApp/voltius#1317](https://github.com/VoltiusApp/voltius/pull/1317), and `minAppVersion` is raised to it when this ships.
  - The destination is always preceded by `--`, and a username, host or alias starting with `-` is refused, so it can never be read as an sftp option. IPv6 literals are bracketed (`alice@[2001:db8::1]`).
  - Password-auth hosts let `sftp` prompt in the terminal.
  - Jump hosts, proxies, port knocking and NetBird peers are disabled with a reason — a plain `sftp` process cannot follow them. An ssh-config alias only rescues jump hosts, which OpenSSH reads from the alias itself; a proxy set in Voltius (per host, global or enforced by policy) is not in the user's `~/.ssh/config`, so those hosts stay disabled even with an alias.
  - On macOS, a missing `/opt/homebrew/bin/sftp` falls back to `/usr/bin/sftp`. On Windows the default is `C:\Windows\System32\OpenSSH\sftp.exe`, falling back to `C:\Program Files\Git\usr\bin\sftp.exe`.

## Requirements

- **Voltius ≥ 0.101.0** — 0.99.0 added the APIs this plugin needs (`session.contextMenu`, `api.sessions.openLocalCommand`, `local:exec`, `api.platform()` and the derived `sshConfigAlias` / `customRoute` / `containerExec` fields), but 0.101.0 is the first release that resolves an agent key into `{keyFile}` and removes `-oIdentitiesOnly=yes` for hosts that take any agent key. On an older host that option is left behind and hides the agent key, so this plugin requires 0.101.0. The shortcut appears in **Settings → Shortcuts** on hosts that expose `api.shortcuts.register`.

## Permissions

| Permission | Why |
| --- | --- |
| `ui` | Register the plugin's translation catalog (`api.i18n`). |
| `ui-contributions` | Add **Open SFTP tab** to the session context menu. |
| `storage` | Persist the per-platform launch templates. |
| `notifications` | Show errors when the executable is missing or launching fails. |
| `local:exec` | Gated: open a local terminal tab running the configured `sftp` program. |
| `local:key` | Gated: resolve the connection's vault-held key into a private `{keyFile}` for the sftp command. |
| `sessions:read` | Read the active SSH session when the shortcut is triggered. |
| `connections:read` | Read host, port, username, auth type and ssh-config alias for the chosen session. |
| `settings-page` | Render the template editor page. |

The plugin itself never reads private-key material: when a key-auth connection is used, Voltius writes a temporary key file (`0600` on macOS and Linux; Windows has no equivalent POSIX mode), substitutes `{keyFile}` in the arguments, and removes the file when the tab closes.

## Install

- From the Voltius marketplace (**Settings → Plugins → Browse**) once listed.
- Locally for development: copy `manifest.json` and `dist/index.js` into
  `<app data>/plugins/voltius-sftp-tab/`
  (`~/Library/Application Support/voltius/plugins/voltius-sftp-tab/` on macOS,
  `%APPDATA%\voltius\plugins\voltius-sftp-tab\` on Windows,
  `~/.config/voltius/plugins/voltius-sftp-tab/` on Linux), then **Settings → Plugins → Installed → Scan for local plugins** (or reload).

## Development

```bash
npm install
npm test          # vitest
npm run typecheck
npm run build     # dist/index.js (single bundle, host externals only)
npm run check     # asserts only host-provided bare imports remain
```

The source is bundled with esbuild and may import only the host-provided modules (`react`, `react/jsx-runtime`, `react-dom`, `@iconify/react`, `@voltius/ui`, `@voltius/api`).

Type definitions come from `@voltius/plugin-types`. Until the matching types package is published for the host release, `src/types.ts` extends the published types with the 0.99.0 additions (`openLocalCommand`, `platform()`, `session.contextMenu`, derived connection fields).

## Publishing

1. Bump the version in `manifest.json` and `package.json`.
2. Build and attach `dist/index.js` and `manifest.json` to a GitHub release; or host the files from a static directory.
3. Submit a PR to [VoltiusApp/marketplace](https://github.com/VoltiusApp/marketplace) adding an entry to `plugins.json`, then run `node scripts/stamp-hashes.mjs` to stamp the hash and permissions.
4. Keep `minAppVersion` aligned with the Voltius release that ships the host APIs (`0.99.0`).
