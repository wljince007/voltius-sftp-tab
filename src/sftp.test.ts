import { describe, expect, test, vi } from "vitest";
import { blockReason, buildLaunchPlan, buildMenuAction, openSftpTab, openSftpTabForActiveSession, sftpTabTitle, SFTP_SHORTCUT_ID } from "./sftp";
import { KEY_FILE_PLACEHOLDER, defaultTemplates } from "./templates";
import type { LocalSftpPluginAPI, PluginConnectionExt, SessionContextMenuContext, SftpMenuItem } from "./types";

const connection = (over: Partial<PluginConnectionExt> = {}): PluginConnectionExt => ({
  id: "c1", name: "prod", host: "example.com", port: 22, username: "alice", auth_type: "password",
  tags: [], ...over,
});

const context = (over: Partial<SessionContextMenuContext> = {}): SessionContextMenuContext => ({
  session: { id: "s1", connectionId: "c1", connectionName: "prod", status: "connected", type: "ssh" },
  connection: connection(),
  active: true,
  ...over,
});

function makeApi(
  openLocalCommand = vi.fn(async () => "local-1"),
  active: SessionContextMenuContext["session"] | null = null,
  activeConnection: PluginConnectionExt | null = null,
) {
  const connectionsGet = vi.fn(async () => activeConnection);
  const api = {
    i18n: {
      t: (key: string, vars?: Record<string, string | number>) =>
        vars ? `${key}:${Object.values(vars).join(",")}` : key,
    },
    notifications: { toast: vi.fn() },
    sessions: { openLocalCommand, getActive: () => active },
    connections: { get: connectionsGet },
  };
  return { api: api as unknown as LocalSftpPluginAPI, openLocalCommand, toast: api.notifications.toast, connectionsGet };
}

describe("blockReason", () => {
  const template = defaultTemplates().linux;
  test("reports each unavailable case", () => {
    expect(blockReason({ session: { ...context().session, containerExec: true }, connection: connection(), template })).toBe("unsupported");
    expect(blockReason({ session: { ...context().session, type: "local" }, connection: connection(), template })).toBe("unsupported");
    expect(blockReason({ session: context().session, connection: null, template })).toBe("noConnection");
    expect(blockReason({ session: context().session, connection: connection({ customRoute: true }), template })).toBe("routed");
    expect(blockReason({ session: context().session, connection: connection({ jump_hosts: [{ id: "j", connection_id: "c2", host: "h", port: 22 }] }), template })).toBe("routed");
    expect(blockReason({ session: context().session, connection: connection(), template: { ...template, command: "  " } })).toBe("emptyCommand");
    expect(blockReason({ session: context().session, connection: connection(), template })).toBeNull();
  });

  test("blocks NetBird and port-knock hosts a local sftp cannot reach", () => {
    expect(blockReason({ session: context().session, connection: connection({ netbird: { issuer: "https://nb" } }), template })).toBe("routed");
    expect(blockReason({ session: context().session, connection: connection({ port_knock: { enabled: true } }), template })).toBe("routed");
    expect(blockReason({ session: context().session, connection: connection({ port_knock: { enabled: false } }), template })).toBeNull();
    // An ssh-config alias cannot carry a knock or a NetBird device flow.
    expect(blockReason({
      session: context().session,
      connection: connection({ netbird: { issuer: "https://nb" }, sshConfigAlias: "prod-alias" }),
      template,
    })).toBe("routed");
  });

  test("refuses a user, host or alias that sftp would read as an option", () => {
    expect(blockReason({ session: context().session, connection: connection({ username: "-oProxyCommand=touch /tmp/pwn" }), template })).toBe("invalidTarget");
    expect(blockReason({ session: context().session, connection: connection({ username: " -D" }), template })).toBe("invalidTarget");
    expect(blockReason({ session: context().session, connection: connection({ host: "-D" }), template })).toBe("invalidTarget");
    expect(blockReason({ session: context().session, connection: connection({ sshConfigAlias: "-D" }), template })).toBe("invalidTarget");
  });

  test("an ssh-config alias lets sftp follow jump hosts itself", () => {
    expect(blockReason({
      session: context().session,
      connection: connection({
        customRoute: true,
        sshConfigAlias: "prod-alias",
        jump_hosts: [{ id: "j", connection_id: "c2", host: "h", port: 22 }],
      }),
      template,
    })).toBeNull();
  });

  test("blocks a proxy set in Voltius even when an ssh-config alias exists", () => {
    const jumpHosts = [{ id: "j", connection_id: "c2", host: "h", port: 22 }];
    // customRoute without jump hosts is the global or policy proxy (Voltius >= 0.99.x).
    expect(blockReason({
      session: context().session,
      connection: connection({ customRoute: true, sshConfigAlias: "prod-alias" }),
      template,
    })).toBe("routed");
    // A per-host proxy override, with or without jump hosts.
    expect(blockReason({
      session: context().session,
      connection: connection({ sshConfigAlias: "prod-alias", proxy: { mode: "http", host: "proxy.lan", port: 8080 } }),
      template,
    })).toBe("routed");
    expect(blockReason({
      session: context().session,
      connection: connection({ sshConfigAlias: "prod-alias", jump_hosts: jumpHosts, proxy: { mode: "socks5" } }),
      template,
    })).toBe("routed");
    // A host set to connect directly is not routed by a proxy.
    expect(blockReason({
      session: context().session,
      connection: connection({ sshConfigAlias: "prod-alias", jump_hosts: jumpHosts, customRoute: true, proxy: { mode: "direct" } }),
      template,
    })).toBeNull();
  });
});

describe("buildLaunchPlan", () => {
  const template = defaultTemplates().linux;

  test("appends user@host and a non-default port after template args", () => {
    expect(buildLaunchPlan(template, connection({ port: 2222 }))).toEqual({
      args: [...template.args, "-P", "2222", "--", "alice@example.com"],
      keyFromConnectionId: undefined,
    });
  });

  test("passes key material via keyFromConnectionId without disabling agent keys", () => {
    expect(buildLaunchPlan(template, connection({ auth_type: "key" }))).toEqual({
      args: [...template.args, "-i", KEY_FILE_PLACEHOLDER, "-oIdentitiesOnly=yes", "--", "alice@example.com"],
      keyFromConnectionId: "c1",
    });
  });

  test("pairs IdentitiesOnly with the key file so a crowded agent cannot exhaust the attempts", () => {
    // Voltius drops the option itself for hosts that take any agent key (VoltiusApp/voltius#1317).
    const args = buildLaunchPlan(template, connection({ auth_type: "key" })).args;
    const keyFile = args.indexOf(KEY_FILE_PLACEHOLDER);
    expect(args[keyFile - 1]).toBe("-i");
    expect(args[keyFile + 1]).toBe("-oIdentitiesOnly=yes");
  });

  test("keeps the chosen user and key for an ssh-config alias", () => {
    expect(buildLaunchPlan(template, connection({ sshConfigAlias: "prod-alias", port: 2222 }))).toEqual({
      args: [...template.args, "--", "alice@prod-alias"],
      keyFromConnectionId: undefined,
    });
    expect(buildLaunchPlan(template, connection({ sshConfigAlias: "prod-alias", auth_type: "key" }))).toEqual({
      args: [...template.args, "-i", KEY_FILE_PLACEHOLDER, "-oIdentitiesOnly=yes", "--", "alice@prod-alias"],
      keyFromConnectionId: "c1",
    });
  });

  test("brackets IPv6 literals so sftp does not split them at the first colon", () => {
    expect(buildLaunchPlan(template, connection({ host: "2001:db8::1" })).args.slice(-2)).toEqual(["--", "alice@[2001:db8::1]"]);
    expect(buildLaunchPlan(template, connection({ host: "[2001:db8::1]" })).args.at(-1)).toBe("alice@[2001:db8::1]");
    expect(buildLaunchPlan(template, connection({ host: "2001:db8::1", username: undefined })).args.at(-1)).toBe("[2001:db8::1]");
  });

  test("always ends the option list before the destination", () => {
    expect(buildLaunchPlan(template, connection({ username: "-D" })).args.slice(-2)).toEqual(["--", "-D@example.com"]);
  });

  test("names the tab sftp_<connection>", () => {
    expect(sftpTabTitle(connection())).toBe("sftp_prod");
    expect(sftpTabTitle(connection({ name: undefined }))).toBe("sftp_example.com");
  });
});

describe("menu action", () => {
  const template = defaultTemplates().linux;

  test("is absent for non-SSH sessions", () => {
    const { api } = makeApi();
    expect(buildMenuAction(api, context({ session: { ...context().session, type: "local" } }), "linux", defaultTemplates())).toEqual([]);
  });

  test("opens a local command tab for the current session", async () => {
    const { api, openLocalCommand } = makeApi();
    const actions = buildMenuAction(api, context({ connection: connection({ port: 2222, auth_type: "key" }) }), "linux", defaultTemplates());
    expect(actions).toHaveLength(1);
    expect(actions[0].label).toBe("menu.open");
    expect((actions[0] as SftpMenuItem).shortcutId).toBe(SFTP_SHORTCUT_ID);
    expect((actions[0] as SftpMenuItem).disabledReason).toBeUndefined();
    actions[0].onClick!();
    await vi.waitFor(() => expect(openLocalCommand).toHaveBeenCalled());
    expect(openLocalCommand).toHaveBeenCalledWith({
      program: "/usr/bin/sftp",
      args: [...template.args, "-i", KEY_FILE_PLACEHOLDER, "-oIdentitiesOnly=yes", "-P", "2222", "--", "alice@example.com"],
      env: {},
      cwd: undefined,
      title: "sftp_prod",
      afterSessionId: "s1",
      keyFromConnectionId: "c1",
    });
  });

  test("is disabled with a translated reason when unavailable", () => {
    const { api, openLocalCommand } = makeApi();
    const actions = buildMenuAction(api, context({ connection: connection({ customRoute: true }) }), "linux", defaultTemplates());
    expect((actions[0] as SftpMenuItem).disabledReason).toBe("disabled.routed");
    actions[0].onClick!();
    expect(openLocalCommand).not.toHaveBeenCalled();
  });
});

describe("openSftpTabForActiveSession", () => {
  test("opens the SFTP tab for the active SSH session", async () => {
    const { api, openLocalCommand, connectionsGet } = makeApi(
      vi.fn(async () => "local-1"),
      context().session,
      connection({ port: 2222 }),
    );
    await openSftpTabForActiveSession(api, "linux", defaultTemplates());
    expect(connectionsGet).toHaveBeenCalledWith("c1");
    expect(openLocalCommand).toHaveBeenCalledWith(expect.objectContaining({
      program: "/usr/bin/sftp",
      title: "sftp_prod",
      afterSessionId: "s1",
      args: [...defaultTemplates().linux.args, "-P", "2222", "--", "alice@example.com"],
    }));
  });

  test("does nothing without an active SSH session", async () => {
    const { api, openLocalCommand, connectionsGet } = makeApi();
    await openSftpTabForActiveSession(api, "linux", defaultTemplates());
    expect(connectionsGet).not.toHaveBeenCalled();
    expect(openLocalCommand).not.toHaveBeenCalled();

    const local = makeApi(vi.fn(), { ...context().session, type: "local" }, null);
    await openSftpTabForActiveSession(local.api, "linux", defaultTemplates());
    expect(local.openLocalCommand).not.toHaveBeenCalled();
  });

  test("toasts the disabled reason when the active session is blocked", async () => {
    const { api, toast, openLocalCommand } = makeApi(
      vi.fn(),
      context().session,
      connection({ customRoute: true }),
    );
    await openSftpTabForActiveSession(api, "linux", defaultTemplates());
    expect(toast).toHaveBeenCalledWith("disabled.routed", { severity: "warning" });
    expect(openLocalCommand).not.toHaveBeenCalled();
  });
});

describe("openSftpTab", () => {
  test("falls back to /usr/bin/sftp on macOS when the Homebrew path is missing", async () => {
    const openLocalCommand = vi.fn()
      .mockRejectedValueOnce(new Error("Executable not found: /opt/homebrew/bin/sftp"))
      .mockResolvedValueOnce("local-1");
    const { api, toast } = makeApi(openLocalCommand);
    await openSftpTab(api, "macos", defaultTemplates().macos, context());
    expect(openLocalCommand).toHaveBeenCalledTimes(2);
    expect(openLocalCommand.mock.calls[1][0]).toMatchObject({ program: "/usr/bin/sftp", title: "sftp_prod" });
    expect(toast).not.toHaveBeenCalled();
  });

  test("toasts on launch failure", async () => {
    const openLocalCommand = vi.fn().mockRejectedValue(new Error("boom"));
    const { api, toast } = makeApi(openLocalCommand);
    await openSftpTab(api, "linux", defaultTemplates().linux, context());
    expect(toast).toHaveBeenCalledWith("errors.launch:boom", { severity: "error" });
  });
});
