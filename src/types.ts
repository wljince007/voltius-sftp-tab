import type {
  ContributedAction,
  PluginAPI,
  PluginConnection,
  PluginSession,
  UISlot,
} from "@voltius/plugin-types";

export type LocalSftpPlatform = "linux" | "macos" | "windows";

export interface LocalSftpTemplate {
  command: string;
  args: string[];
  env: Record<string, string>;
  cwd: string;
}

export type LocalSftpTemplates = Record<LocalSftpPlatform, LocalSftpTemplate>;

/** Discovery fields added to PluginConnection by Voltius ≥ 0.99.0. */
export interface PluginConnectionExt extends PluginConnection {
  sshConfigAlias?: string;
  customRoute?: boolean;
}

/** Fields added to PluginSession by Voltius ≥ 0.99.0. */
export interface PluginSessionExt extends PluginSession {
  containerExec?: boolean;
}

export interface SessionContextMenuContext {
  session: PluginSessionExt;
  connection: PluginConnectionExt | null;
  active: boolean;
}

export interface LocalCommandTabSpec {
  program: string;
  args?: string[];
  env?: Record<string, string>;
  cwd?: string;
  title?: string;
  afterSessionId?: string;
  keyFromConnectionId?: string;
}

/** PluginAPI additions shipped in Voltius ≥ 0.99.0. */
export interface LocalSftpPluginAPI extends Omit<PluginAPI, "sessions"> {
  platform(): Promise<string>;
  sessions: PluginAPI["sessions"] & {
    openLocalCommand(spec: LocalCommandTabSpec): Promise<string>;
  };
}

export type SftpMenuItem = ContributedAction & { disabledReason?: string };

/** `session.contextMenu` is a UI slot added in Voltius ≥ 0.99.0. */
export const SESSION_CONTEXT_MENU_SLOT = "session.contextMenu" as UISlot;
