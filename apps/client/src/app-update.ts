import { invoke, isTauri } from "./native-recovery";
import { Channel } from "@tauri-apps/api/core";
import {
  Capacitor,
  registerPlugin,
  type PluginListenerHandle,
} from "@capacitor/core";
import {
  releaseOffer,
  type AppRelease,
  type ReleasePlatform,
} from "./app-release";

const native = registerPlugin<{
  addListener(
    event: "updateProgress",
    listener: (data: DownloadProgress & { url: string }) => void,
  ): Promise<PluginListenerHandle>;
  appReleaseCheck(): Promise<{ current: string; release: AppRelease | null }>;
  appReleaseOpen(args: { url: string; sha256: string }): Promise<void>;
}>("LanSync");

export function releasePlatform(): ReleasePlatform {
  return Capacitor.getPlatform() === "android" ? "android" : "windows";
}

export function checkAppRelease() {
  if (isTauri())
    return invoke<{ current: string; release: AppRelease | null }>(
      "app_release_check",
    );
  if (Capacitor.isNativePlatform()) return native.appReleaseCheck();
  return Promise.resolve({
    current: "2.0.4",
    release: null as AppRelease | null,
  });
}

export interface DownloadProgress {
  received: number;
  total: number | null;
}
type ProgressListener = (data: DownloadProgress) => void;
const downloads = new Map<
  string,
  {
    listeners: Set<ProgressListener>;
    latest: DownloadProgress | null;
    done: Promise<void>;
  }
>();

export async function openAppRelease(
  url: string,
  sha256: string,
  install = true,
  onProgress?: ProgressListener,
) {
  if (isTauri()) {
    const key = JSON.stringify([url, sha256]);
    let download = downloads.get(key);
    if (!install && !download) {
      const progress = new Channel<DownloadProgress>();
      const transfer = {
        listeners: new Set<ProgressListener>(),
        latest: null as DownloadProgress | null,
        done: invoke<void>("app_release_open", {
          url,
          install: false,
          progress,
        }).finally(() => downloads.delete(key)),
      };
      progress.onmessage = (value) => {
        transfer.latest = value;
        for (const listener of transfer.listeners) listener(value);
      };
      downloads.set(key, transfer);
      download = transfer;
    }
    if (download) {
      if (onProgress) {
        download.listeners.add(onProgress);
        if (download.latest) onProgress(download.latest);
      }
      try {
        await download.done;
      } finally {
        if (onProgress) download.listeners.delete(onProgress);
      }
    }
    if (install) {
      const progress = new Channel<DownloadProgress>();
      if (onProgress) progress.onmessage = onProgress;
      await invoke<void>("app_release_open", { url, install, progress });
    }
    return;
  }
  if (Capacitor.getPlatform() === "android") {
    const listener =
      onProgress &&
      (await native.addListener("updateProgress", (data) => {
        if (data.url === url) onProgress(data);
      }));
    try {
      await native.appReleaseOpen({ url, sha256 });
    } finally {
      await listener?.remove();
    }
    return;
  }
  throw new Error("请在 Praxis 应用内更新。");
}

export function describeRelease(
  current: string,
  release: AppRelease | null,
  platform: ReleasePlatform,
) {
  if (!release)
    return {
      text: "更新服务尚未就绪，可以继续使用当前版本。",
      url: null as string | null,
    };
  const offer = releaseOffer(current, release, platform);
  if (offer.state === "current")
    return { text: "当前已是最新版本。", url: null };
  if (offer.state === "unknown") return { text: "无法识别版本号。", url: null };
  if (!offer.url)
    return {
      text: offer.required
        ? `此版本已停止支持。${offer.version} 已发布，安装包尚未提供。`
        : `已发布 ${offer.version}，安装包尚未提供。`,
      url: null,
    };
  const notes = offer.notes ? `${offer.notes} ` : "";
  return {
    text: offer.required
      ? `${notes}此版本已停止支持，请安装 ${offer.version}。`
      : `${notes}可以安装 ${offer.version}。`,
    url: offer.url,
  };
}
