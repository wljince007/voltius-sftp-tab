import { describe, expect, test, vi } from "vitest";

vi.mock("./SettingsPage", () => ({ createSettingsPage: () => () => null }));

import register, { manifest } from "./index";
import { SFTP_SHORTCUT_ID } from "./sftp";
import type { LocalSftpShortcut } from "./types";

function makeApi() {
  const offShortcut = vi.fn();
  const registerShortcut = vi.fn((_shortcut: LocalSftpShortcut) => offShortcut);
  const api = {
    i18n: { register: vi.fn(), t: (key: string) => key },
    platform: vi.fn(async () => "linux"),
    lifecycle: { onSettingsChanged: vi.fn(() => vi.fn()) },
    storage: { get: vi.fn(async () => null) },
    ui: {
      registerSettingsPage: vi.fn(() => vi.fn()),
      registerContribution: vi.fn(() => vi.fn()),
    },
    shortcuts: { register: registerShortcut },
  };
  return { api, registerShortcut, offShortcut };
}

describe("plugin registration", () => {
  test("declares ui-contributions so shortcuts can be registered", () => {
    expect(manifest.permissions).toContain("ui-contributions");
  });

  test("declares read permissions used by the shortcut's active-session lookup", () => {
    expect(manifest.permissions).toEqual(expect.arrayContaining(["sessions:read", "connections:read"]));
  });

  test("declares local:key so key-auth connections can resolve {keyFile}", () => {
    expect(manifest.permissions).toContain("local:key");
  });

  test("registers the Open SFTP tab shortcut and cleans it up", () => {
    const { api, registerShortcut, offShortcut } = makeApi();
    const cleanup = register(api as never);
    expect(registerShortcut).toHaveBeenCalledWith(expect.objectContaining({
      id: SFTP_SHORTCUT_ID,
      description: expect.any(Function),
      execute: expect.any(Function),
    }));
    const shortcut = registerShortcut.mock.calls[0][0];
    const label = typeof shortcut.label === "function" ? shortcut.label() : shortcut.label;
    const description = typeof shortcut.description === "function" ? shortcut.description() : shortcut.description;
    expect(label).toBe("menu.open");
    expect(description).toBe("shortcut.desc");
    expect(shortcut.defaultKey).toBeUndefined();

    cleanup();
    expect(offShortcut).toHaveBeenCalled();
    expect(api.ui.registerSettingsPage.mock.results[0].value).toHaveBeenCalled();
    expect(api.ui.registerContribution.mock.results[0].value).toHaveBeenCalled();
    expect(api.lifecycle.onSettingsChanged.mock.results[0].value).toHaveBeenCalled();
  });

  test("works on hosts without the shortcuts API", () => {
    const { api } = makeApi();
    api.shortcuts = undefined as never;
    expect(() => register(api as never)).not.toThrow();
  });
});
