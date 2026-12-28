import type { LocalSftpPlatform, LocalSftpTemplate, LocalSftpTemplates, LocalSftpPluginAPI } from "./types";

export const STORAGE_KEY = "localSftpTemplates";

export const KEY_FILE_PLACEHOLDER = "{keyFile}";

export const LOCAL_SFTP_PLATFORMS: readonly LocalSftpPlatform[] = ["linux", "macos", "windows"];

/**
 * `StrictHostKeyChecking` is deliberately absent: it would override a stricter value in the
 * user's ~/.ssh/config, and sftp cannot see the host keys Voltius has stored. It runs in a
 * terminal tab, so it can ask.
 */
export const DEFAULT_ARGS: readonly string[] = [
  "-oServerAliveInterval=30",
  "-oServerAliveCountMax=1051200",
  "-oTCPKeepAlive=yes",
];

const LINUX_SFTP = "/usr/bin/sftp";
const MACOS_SFTP = "/opt/homebrew/bin/sftp";
const MACOS_SYSTEM_SFTP = "/usr/bin/sftp";
const WINDOWS_OPENSSH_SFTP = "C:\\Windows\\System32\\OpenSSH\\sftp.exe";
const WINDOWS_GIT_SFTP = "C:\\Program Files\\Git\\usr\\bin\\sftp.exe";

export function defaultTemplate(platform: LocalSftpPlatform): LocalSftpTemplate {
  const command = platform === "linux"
    ? LINUX_SFTP
    : platform === "macos"
      ? MACOS_SFTP
      // OpenSSH's own client, in a directory users cannot write to. Git's sftp lives under
      // Program Files, not C:\Git, and is only used as a fallback.
      : WINDOWS_OPENSSH_SFTP;
  return { command, args: [...DEFAULT_ARGS], env: {}, cwd: "" };
}

export function defaultTemplates(): LocalSftpTemplates {
  return {
    linux: defaultTemplate("linux"),
    macos: defaultTemplate("macos"),
    windows: defaultTemplate("windows"),
  };
}

export function localSftpPlatformFor(os: string): LocalSftpPlatform | null {
  return os === "linux" || os === "macos" || os === "windows" ? os : null;
}

/** Best-effort host OS before `api.platform()` resolves (or when it is unavailable). */
export function platformFromNavigator(ua = typeof navigator === "undefined" ? "" : navigator.userAgent): LocalSftpPlatform {
  if (/Mac/i.test(ua)) return "macos";
  if (/Win/i.test(ua)) return "windows";
  return "linux";
}

function sanitizeEnv(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
  );
}

/** Coerce persisted data into three usable templates, falling back per field to defaults. */
export function sanitizeTemplates(value: unknown): LocalSftpTemplates {
  const defaults = defaultTemplates();
  const raw = value && typeof value === "object" ? value as Partial<Record<LocalSftpPlatform, unknown>> : {};
  const out = {} as LocalSftpTemplates;
  for (const platform of LOCAL_SFTP_PLATFORMS) {
    const base = defaults[platform];
    const item = raw[platform];
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      out[platform] = base;
      continue;
    }
    const t = item as Partial<LocalSftpTemplate>;
    out[platform] = {
      command: typeof t.command === "string" ? t.command : base.command,
      args: Array.isArray(t.args) ? t.args.filter((a): a is string => typeof a === "string") : base.args,
      env: sanitizeEnv(t.env),
      cwd: typeof t.cwd === "string" ? t.cwd : base.cwd,
    };
  }
  return out;
}

export async function loadTemplates(api: Pick<LocalSftpPluginAPI, "storage">): Promise<LocalSftpTemplates> {
  const stored = await api.storage.get<unknown>(STORAGE_KEY).catch(() => null);
  return sanitizeTemplates(stored);
}

/**
 * Only fields that differ from the defaults are persisted, so a corrected default reaches users
 * who never changed that field — the settings page saves every field of a template on blur.
 */
export function compactTemplates(
  templates: LocalSftpTemplates,
): Partial<Record<LocalSftpPlatform, Partial<LocalSftpTemplate>>> {
  const defaults = defaultTemplates();
  const out: Partial<Record<LocalSftpPlatform, Partial<LocalSftpTemplate>>> = {};
  for (const platform of LOCAL_SFTP_PLATFORMS) {
    const template = templates[platform];
    const base = defaults[platform];
    const diff: Partial<LocalSftpTemplate> = {};
    if (template.command !== base.command) diff.command = template.command;
    if (template.args.join("\n") !== base.args.join("\n")) diff.args = template.args;
    if (formatEnvLines(template.env) !== formatEnvLines(base.env)) diff.env = template.env;
    if (template.cwd !== base.cwd) diff.cwd = template.cwd;
    if (Object.keys(diff).length > 0) out[platform] = diff;
  }
  return out;
}

export async function saveTemplates(api: Pick<LocalSftpPluginAPI, "storage">, templates: LocalSftpTemplates): Promise<void> {
  await api.storage.set(STORAGE_KEY, compactTemplates(sanitizeTemplates(templates)));
}

export function parseArgsLines(text: string): string[] {
  return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

export function formatArgsLines(args: readonly string[]): string {
  return args.join("\n");
}

export function parseEnvLines(text: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    env[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
  }
  return env;
}

export function formatEnvLines(env: Record<string, string>): string {
  return Object.entries(env).map(([k, v]) => `${k}=${v}`).join("\n");
}

/** Fallback when the default sftp path for this platform does not exist. */
export function fallbackCommand(platform: LocalSftpPlatform, command: string): string | null {
  if (platform === "macos" && command.trim() === MACOS_SFTP) return MACOS_SYSTEM_SFTP;
  if (platform === "windows" && command.trim() === WINDOWS_OPENSSH_SFTP) return WINDOWS_GIT_SFTP;
  return null;
}
