import type {
  LocalSftpPlatform, LocalSftpPluginAPI, LocalSftpTemplate, PluginConnectionExt,
  SessionContextMenuContext, SftpMenuItem,
} from "./types";
import { KEY_FILE_PLACEHOLDER, fallbackCommand } from "./templates";
import type { ContributedAction } from "@voltius/plugin-types";

export type BlockReason = "unsupported" | "noConnection" | "jumpHosts" | "emptyCommand";

/** Why the "Open SFTP tab" action is unavailable for this session, or null when it can run. */
export function blockReason(input: {
  session: SessionContextMenuContext["session"];
  connection: PluginConnectionExt | null;
  template: LocalSftpTemplate | undefined;
}): BlockReason | null {
  const { session, connection, template } = input;
  if (session.type !== "ssh" || session.containerExec) return "unsupported";
  if (!connection) return "noConnection";
  if (!connection.sshConfigAlias && (connection.customRoute || (connection.jump_hosts?.length ?? 0) > 0)) return "jumpHosts";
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
  // An ssh-config alias lets OpenSSH resolve keys, jump hosts and proxies itself.
  if (connection.sshConfigAlias) {
    args.push(connection.sshConfigAlias);
    return { args };
  }
  let keyFromConnectionId: string | undefined;
  if (connection.auth_type === "key") {
    args.push("-i", KEY_FILE_PLACEHOLDER);
    keyFromConnectionId = connection.id;
  }
  if (Number.isFinite(connection.port) && connection.port > 0 && connection.port !== 22) {
    args.push("-P", String(connection.port));
  }
  args.push(connection.username ? `${connection.username}@${connection.host}` : connection.host);
  return { args, keyFromConnectionId };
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
