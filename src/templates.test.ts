import { describe, expect, test, vi } from "vitest";
import {
  DEFAULT_ARGS, fallbackCommand, formatArgsLines, formatEnvLines, loadTemplates,
  localSftpPlatformFor, parseArgsLines, parseEnvLines, platformFromNavigator, sanitizeTemplates,
  saveTemplates, STORAGE_KEY, defaultTemplates,
} from "./templates";

describe("templates", () => {
  test("ships one default template per platform", () => {
    const t = defaultTemplates();
    expect(t.linux.command).toBe("/usr/bin/sftp");
    expect(t.macos.command).toBe("/opt/homebrew/bin/sftp");
    expect(t.windows.command).toBe("c:\\Git\\usr\\bin\\sftp.exe");
    for (const p of ["linux", "macos", "windows"] as const) {
      expect(t[p].args).toEqual([...DEFAULT_ARGS]);
      expect(t[p].env).toEqual({});
      expect(t[p].cwd).toBe("");
    }
  });

  test("sanitizes persisted templates and fills gaps with defaults", () => {
    const clean = sanitizeTemplates({
      macos: { command: "/usr/local/bin/sftp", args: ["-v", 42], env: { FOO: "bar", NOPE: 1 }, cwd: "/tmp" },
      windows: "garbage",
    });
    expect(clean.macos).toEqual({ command: "/usr/local/bin/sftp", args: ["-v"], env: { FOO: "bar" }, cwd: "/tmp" });
    expect(clean.windows).toEqual(defaultTemplates().windows);
    expect(clean.linux).toEqual(defaultTemplates().linux);
  });

  test("parses and formats args/env textareas", () => {
    expect(parseArgsLines(" -v \n\n -P 2222 ")).toEqual(["-v", "-P 2222"]);
    expect(formatArgsLines(["-v", "-P 2222"])).toBe("-v\n-P 2222");
    expect(parseEnvLines("A=1\nbad\n=B\nC = x=y ")).toEqual({ A: "1", C: "x=y" });
    expect(formatEnvLines({ A: "1", B: "2" })).toBe("A=1\nB=2");
  });

  test("loads and saves through plugin storage", async () => {
    const data = new Map<string, unknown>();
    const api = {
      storage: {
        get: vi.fn(async (k: string) => data.get(k) ?? null),
        set: vi.fn(async (k: string, v: unknown) => { data.set(k, v); }),
        delete: vi.fn(),
      },
    };
    const templates = defaultTemplates();
    templates.linux.command = "/opt/sftp";
    await saveTemplates(api as never, templates);
    expect(api.storage.set).toHaveBeenCalledWith(STORAGE_KEY, templates);
    const loaded = await loadTemplates(api as never);
    expect(loaded.linux.command).toBe("/opt/sftp");
  });

  test("maps host platforms and falls back on mac Homebrew path", () => {
    expect(localSftpPlatformFor("macos")).toBe("macos");
    expect(localSftpPlatformFor("android")).toBeNull();
    expect(platformFromNavigator("Mozilla/5.0 (Macintosh; Intel Mac OS X)")).toBe("macos");
    expect(platformFromNavigator("Mozilla/5.0 (Windows NT 10.0)")).toBe("windows");
    expect(platformFromNavigator("Mozilla/5.0 (X11; Linux x86_64)")).toBe("linux");
    expect(fallbackCommand("macos", "/opt/homebrew/bin/sftp")).toBe("/usr/bin/sftp");
    expect(fallbackCommand("linux", "/usr/bin/sftp")).toBeNull();
  });
});
