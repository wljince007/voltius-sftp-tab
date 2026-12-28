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
  /** Present at runtime (full Connection record); not in the published plugin types. */
  proxy?: { mode?: string; command?: string; host?: string; port?: number; username?: string };
  netbird?: Record<string, unknown>;
  port_knock?: { enabled?: boolean };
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

export interface LocalSftpShortcut {
  id: string;
  label: string | (() => string);
  description?: string | (() => string);
  defaultKey?: string;
  execute: () => void | Promise<void>;
}

/** PluginAPI additions shipped in Voltius ≥ 0.99.0. */
export interface LocalSftpPluginAPI extends Omit<PluginAPI, "sessions"> {
  platform(): Promise<string>;
  sessions: PluginAPI["sessions"] & {
    openLocalCommand(spec: LocalCommandTabSpec): Promise<string>;
  };
  /** Shortcut contributions added after 0.99.0. */
  shortcuts?: {
    register(shortcut: LocalSftpShortcut): () => void;
  };
}

export type SftpMenuItem = ContributedAction & { disabledReason?: string; shortcutId?: string };

/** `session.contextMenu` is a UI slot added in Voltius ≥ 0.99.0. */
export const SESSION_CONTEXT_MENU_SLOT = "session.contextMenu" as UISlot;
