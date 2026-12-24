import type { PluginManifest, PluginRegisterFn } from "@voltius/plugin-types";
import manifestJson from "../manifest.json";
import { messages } from "./i18n";
import { createSettingsPage } from "./SettingsPage";
import { buildMenuAction, openSftpTabForActiveSession, SFTP_SHORTCUT_ID } from "./sftp";
import {
  STORAGE_KEY, defaultTemplates, loadTemplates, localSftpPlatformFor, platformFromNavigator,
} from "./templates";
import {
  SESSION_CONTEXT_MENU_SLOT, type LocalSftpPlatform, type LocalSftpPluginAPI,
  type LocalSftpTemplates, type SessionContextMenuContext,
} from "./types";

export const manifest = manifestJson as PluginManifest;

export default function register(rawApi: Parameters<PluginRegisterFn>[0]): () => void {
  const api = rawApi as unknown as LocalSftpPluginAPI;
  api.i18n.register(messages);

  let templates: LocalSftpTemplates = defaultTemplates();
  let platform: LocalSftpPlatform = platformFromNavigator();
  void loadTemplates(api).then((loaded) => { templates = loaded; }).catch(() => {});
  void api.platform().then((os) => {
    const detected = localSftpPlatformFor(os);
    if (detected) platform = detected;
  }).catch(() => {});

  const offSettingsChanged = api.lifecycle.onSettingsChanged((key) => {
    if (key !== STORAGE_KEY) return;
    void loadTemplates(api).then((loaded) => { templates = loaded; }).catch(() => {});
  });

  const offSettingsPage = api.ui.registerSettingsPage({
    id: "sftp-tab-settings",
    label: () => api.i18n.t("settings.label"),
    icon: "lucide:folder-open",
    component: createSettingsPage(api),
  });

  const offMenu = api.ui.registerContribution<SessionContextMenuContext>(
    SESSION_CONTEXT_MENU_SLOT,
    (ctx) => buildMenuAction(api, ctx, platform, templates),
  );

  const offShortcut = api.shortcuts?.register({
    id: SFTP_SHORTCUT_ID,
    label: () => api.i18n.t("menu.open"),
    description: () => api.i18n.t("shortcut.desc"),
    execute: () => openSftpTabForActiveSession(api, platform, templates),
  }) ?? (() => {});

  return () => {
    offSettingsChanged();
    offSettingsPage();
    offMenu();
    offShortcut();
  };
}
