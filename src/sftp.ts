import type {
  LocalSftpPlatform, LocalSftpPluginAPI, LocalSftpTemplate, PluginConnectionExt,
  SessionContextMenuContext, SftpMenuItem,
} from "./types";
import { KEY_FILE_PLACEHOLDER, fallbackCommand } from "./templates";
import type { ContributedAction } from "@voltius/plugin-types";

export type BlockReason = "unsupported" | "noConnection" | "routed" | "invalidTarget" | "emptyCommand";

/**
 * True when Voltius reaches the host through something set up outside OpenSSH — a port knock or a
 * NetBird peer — which a plain sftp process cannot reproduce, so an ssh-config alias cannot carry
 * it either.
 */
function needsVoltiusRouting(connection: PluginConnectionExt): boolean {
  return !!connection.netbird || !!connection.port_knock?.enabled;
}

/** Jump hosts and proxy overrides, which an ssh-config alias does let OpenSSH follow itself. */
function needsSshConfigRoute(connection: PluginConnectionExt): boolean {
  return !!connection.customRoute || (connection.jump_hosts?.length ?? 0) > 0;
}

/**
 * A proxy set in Voltius — per host, global, or enforced by policy — which sftp cannot follow,
 * because it is not in the user's ~/.ssh/config, so an alias does not help. Since Voltius reports
 * the global proxy through `customRoute`, a custom route without jump hosts can only be a proxy.
 */
function hasVoltiusProxy(connection: PluginConnectionExt): boolean {
  const proxy = connection.proxy;
  if (proxy && (proxy.mode !== "direct" || !!proxy.command?.trim())) return true;
  return !!connection.customRoute && (connection.jump_hosts?.length ?? 0) === 0;
}

/**
 * sftp parses any argument starting with `-` as an option (`-D` runs a local command), and these
 * fields can come from an import or a vault shared with other people. Names that would be read as
 * an option are refused rather than passed through.
 */
export function hasUnsafeTarget(connection: PluginConnectionExt): boolean {
  return [connection.username, connection.host, connection.sshConfigAlias]
    .some((value) => typeof value === "string" && value.trimStart().startsWith("-"));
}

/** sftp splits the destination at its first colon, so an IPv6 literal has to be bracketed. */
export function formatHost(host: string): string {
  if (host.startsWith("[") || !host.includes(":")) return host;
  return `[${host}]`;
}

/** Why the "Open SFTP tab" action is unavailable for this session, or null when it can run. */
export function blockReason(input: {
  session: SessionContextMenuContext["session"];
  connection: PluginConnectionExt | null;
  template: LocalSftpTemplate | undefined;
}): BlockReason | null {
  const { session, connection, template } = input;
  if (session.type !== "ssh" || session.containerExec) return "unsupported";
  if (!connection) return "noConnection";
  if (needsVoltiusRouting(connection) || hasVoltiusProxy(connection)) return "routed";
  if (!connection.sshConfigAlias && needsSshConfigRoute(connection)) return "routed";
  if (hasUnsafeTarget(connection)) return "invalidTarget";
  if (!template || !template.command.trim()) return "emptyCommand";
  return null;
}

export interface SftpLaunchPlan {
  args: string[];
  keyFromConnectionId?: string;
}

/** Connection args appended to the template's base args. */
export function buildLaunchPlan(template: LocalSftpTemplate, connection: PluginConnectionExt): SftpLaunchPlan {
  const args = [...template.args];
  let keyFromConnectionId: string | undefined;
  if (connection.auth_type === "key") {
    // IdentitiesOnly keeps ssh from trying every agent key before the -i file, which ends in
    // "Too many authentication failures" once the agent holds six or more. Voltius removes the
    // option itself for hosts that take any agent key, so both kinds of host work.
    args.push("-i", KEY_FILE_PLACEHOLDER, "-oIdentitiesOnly=yes");
    keyFromConnectionId = connection.id;
  }
  // An ssh-config alias lets OpenSSH resolve the port, jump hosts and proxies itself.
  const alias = connection.sshConfigAlias;
  if (!alias && Number.isFinite(connection.port) && connection.port > 0 && connection.port !== 22) {
    args.push("-P", String(connection.port));
  }
  // `--` ends sftp's option list, so a user or host name is never read as a flag.
  args.push("--", destination(connection, alias));
  return { args, keyFromConnectionId };
}

/** `[user@]host` for the destination; the alias resolves the rest through ~/.ssh/config. */
function destination(connection: PluginConnectionExt, alias: string | undefined): string {
  const host = alias ?? formatHost(connection.host);
  return connection.username ? `${connection.username}@${host}` : host;
}

export function sftpTabTitle(connection: PluginConnectionExt): string {
  return `sftp_${connection.name?.trim() || connection.host}`;
}

export const SFTP_SHORTCUT_ID = "open-sftp-tab";

export function buildMenuAction(
  api: LocalSftpPluginAPI,
  ctx: SessionContextMenuContext,
  platform: LocalSftpPlatform,
  templates: Record<LocalSftpPlatform, LocalSftpTemplate>,
): ContributedAction[] {
  if (ctx.session.type !== "ssh") return [];
  const template = templates[platform];
  const reason = blockReason({ session: ctx.session, connection: ctx.connection, template });
  const action: SftpMenuItem = {
    label: api.i18n.t("menu.open"),
    icon: "lucide:folder-open",
    shortcutId: SFTP_SHORTCUT_ID,
    ...(reason ? { disabledReason: api.i18n.t(`disabled.${reason}`) } : {}),
    onClick: () => {
      if (!reason && ctx.connection) void openSftpTab(api, platform, template, ctx);
    },
  };
  return [action];
}

/** Shortcut entry point: acts on the active SSH session, if any. */
export async function openSftpTabForActiveSession(
  api: LocalSftpPluginAPI,
  platform: LocalSftpPlatform,
  templates: Record<LocalSftpPlatform, LocalSftpTemplate>,
): Promise<void> {
  const active = api.sessions.getActive();
  if (!active || active.type !== "ssh") return;
  const session = active as SessionContextMenuContext["session"];
  const connection = session.connectionId
    ? await api.connections.get(session.connectionId).catch(() => null) as PluginConnectionExt | null
    : null;
  const template = templates[platform];
  const reason = blockReason({ session, connection, template });
  if (reason) {
    api.notifications.toast(api.i18n.t(`disabled.${reason}`), { severity: "warning" });
    return;
  }
  if (!connection) return;
  await openSftpTab(api, platform, template, { session, connection, active: true });
}

/** Opens the local sftp terminal tab, falling back to the system sftp path on macOS. */
export async function openSftpTab(
  api: LocalSftpPluginAPI,
  platform: LocalSftpPlatform,
  template: LocalSftpTemplate,
  ctx: SessionContextMenuContext,
): Promise<void> {
  const connection = ctx.connection;
  if (!connection) return;
  const command = template.command.trim();
  const { args, keyFromConnectionId } = buildLaunchPlan(template, connection);
  const launch = (program: string) => api.sessions.openLocalCommand({
    program,
    args,
    env: template.env,
    cwd: template.cwd.trim() || undefined,
    title: sftpTabTitle(connection),
    afterSessionId: ctx.session.id,
    keyFromConnectionId,
  });
  try {
    await launch(command);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const fallback = fallbackCommand(platform, command);
    if (fallback && /Executable not found/i.test(message)) {
      try {
        await launch(fallback);
        return;
      } catch (fallbackErr) {
        const fallbackMessage = fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr);
        api.notifications.toast(api.i18n.t("errors.launch", { message: fallbackMessage }), { severity: "error" });
        return;
      }
    }
    api.notifications.toast(api.i18n.t("errors.launch", { message }), { severity: "error" });
  }
}
