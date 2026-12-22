import { useEffect, useState } from "react";
import type { LocalSftpPlatform, LocalSftpPluginAPI, LocalSftpTemplates } from "./types";
import {
  LOCAL_SFTP_PLATFORMS, defaultTemplates, formatArgsLines, formatEnvLines,
  loadTemplates, parseArgsLines, parseEnvLines, saveTemplates,
} from "./templates";

interface Draft { command: string; cwd: string; args: string; env: string }
type Drafts = Record<LocalSftpPlatform, Draft>;

const PLATFORM_LABELS: Record<LocalSftpPlatform, string> = { linux: "Linux", macos: "macOS", windows: "Windows" };
const INPUT = "form-input w-full px-2 py-1.5 rounded-lg text-xs outline-hidden bg-(--t-bg-input) border border-(--t-border) text-(--t-text-primary)";

function toDrafts(templates: LocalSftpTemplates): Drafts {
  const out = {} as Drafts;
  for (const p of LOCAL_SFTP_PLATFORMS) {
    out[p] = {
      command: templates[p].command,
      cwd: templates[p].cwd,
      args: formatArgsLines(templates[p].args),
      env: formatEnvLines(templates[p].env),
    };
  }
  return out;
}

function fromDraft(draft: Draft) {
  return {
    command: draft.command,
    cwd: draft.cwd,
    args: parseArgsLines(draft.args),
    env: parseEnvLines(draft.env),
  };
}

/** Bespoke editor for the three per-platform sftp launch templates. */
export function createSettingsPage(api: LocalSftpPluginAPI) {
  return function LocalSftpSettingsPage() {
    const [drafts, setDrafts] = useState<Drafts | null>(null);
    const [, setLocaleTick] = useState(0);
    const t = api.i18n.t;

    useEffect(() => api.i18n.onLocaleChange(() => setLocaleTick((n) => n + 1)), []);
    useEffect(() => {
      let alive = true;
      void loadTemplates(api).then((templates) => { if (alive) setDrafts(toDrafts(templates)); });
      return () => { alive = false; };
    }, []);

    if (!drafts) return null;

    const persist = (next: Drafts) => {
      setDrafts(next);
      const templates = {} as LocalSftpTemplates;
      for (const p of LOCAL_SFTP_PLATFORMS) templates[p] = fromDraft(next[p]);
      void saveTemplates(api, templates);
    };

    const patch = (platform: LocalSftpPlatform, field: keyof Draft, value: string, commit: boolean) => {
      const next: Drafts = { ...drafts, [platform]: { ...drafts[platform], [field]: value } };
      if (commit) persist(next);
      else setDrafts(next);
    };

    return (
      <div className="p-6 space-y-6 max-w-2xl">
        <div>
          <h3 className="text-xs font-bold uppercase section-label tracking-widest mb-1 text-(--t-text-dim)">
            {t("settings.heading")}
          </h3>
          <p className="text-xs text-(--t-text-dim)">{t("settings.desc")}</p>
        </div>
        {LOCAL_SFTP_PLATFORMS.map((platform) => {
          const draft = drafts[platform];
          const label = PLATFORM_LABELS[platform];
          return (
            <div key={platform} data-testid={`local-sftp-template-${platform}`} className="rounded-lg border border-(--t-border) p-3 flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-(--t-text-bright)">{label}</span>
                <button
                  type="button"
                  onClick={() => {
                    const base = toDrafts(defaultTemplates());
                    persist({ ...drafts, [platform]: base[platform] });
                  }}
                  className="text-xs font-medium text-(--t-accent)"
                >
                  {t("settings.reset")}
                </button>
              </div>
              <label className="flex flex-col gap-1 text-xs text-(--t-text-dim)">
                {t("settings.command")}
                <input
                  value={draft.command}
                  onChange={(e) => patch(platform, "command", e.target.value, false)}
                  onBlur={() => persist(drafts)}
                  className={`${INPUT} font-mono`}
                  aria-label={`${label} ${t("settings.command")}`}
                />
              </label>
              <label className="flex flex-col gap-1 text-xs text-(--t-text-dim)">
                {t("settings.cwd")}
                <input
                  value={draft.cwd}
                  placeholder={t("settings.cwdPlaceholder")}
                  onChange={(e) => patch(platform, "cwd", e.target.value, false)}
                  onBlur={() => persist(drafts)}
                  className={`${INPUT} font-mono`}
                  aria-label={`${label} ${t("settings.cwd")}`}
                />
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="flex flex-col gap-1 text-xs text-(--t-text-dim)">
                  {t("settings.args")}
                  <textarea
                    value={draft.args}
                    onChange={(e) => patch(platform, "args", e.target.value, false)}
                    onBlur={() => persist(drafts)}
                    rows={4}
                    className={`${INPUT} font-mono resize-y`}
                    aria-label={`${label} ${t("settings.args")}`}
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs text-(--t-text-dim)">
                  {t("settings.env")}
                  <textarea
                    value={draft.env}
                    onChange={(e) => patch(platform, "env", e.target.value, false)}
                    onBlur={() => persist(drafts)}
                    rows={4}
                    className={`${INPUT} font-mono resize-y`}
                    aria-label={`${label} ${t("settings.env")}`}
                  />
                </label>
              </div>
            </div>
          );
        })}
      </div>
    );
  };
}
