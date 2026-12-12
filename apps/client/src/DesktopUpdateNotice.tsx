import { useEffect, useState } from "react";
import {
  checkAppRelease,
  describeRelease,
  openAppRelease,
  type DownloadProgress,
} from "./app-update";
import { UpdateDownloadProgress } from "./UpdateDownloadProgress";

export function DesktopUpdateNotice() {
  const [offer, setOffer] = useState<{
    url: string;
    hash: string;
    version: string;
  } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<DownloadProgress | null>(null);
  useEffect(() => {
    let active = true;
    async function prepare() {
      const { current, release } = await checkAppRelease();
      if (!active || !release?.windows) return;
      const { url } = describeRelease(current, release, "windows");
      if (!url) return;
      setOffer({ url, hash: release.windows.sha256, version: release.version });
      setBusy(true);
      try {
        await openAppRelease(url, release.windows.sha256, false, (value) => {
          if (active) setProgress(value);
        });
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (active) {
          setBusy(false);
          setProgress(null);
        }
      }
    }
    void prepare().catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  if (!offer) return null;
  return (
    <aside className="update-notice" aria-label="软件更新">
      <div className="update-notice-body">
        <span role="status" className={error ? "update-notice-error" : undefined}>
          {error ||
            `Praxis ${offer.version} ${progress ? "正在下载" : busy ? "正在准备更新…" : "已下载"}`}
        </span>
        {progress && <UpdateDownloadProgress {...progress} />}
      </div>
      <div className="update-notice-actions">
        {!busy && (
          <button
            type="button"
            className="update-notice-primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                await openAppRelease(offer.url, offer.hash, true, setProgress);
              } catch (e) {
                setError(e instanceof Error ? e.message : String(e));
                setProgress(null);
                setBusy(false);
              }
            }}
          >
            {error ? "重试并安装" : "退出并安装"}
          </button>
        )}
        <button
          type="button"
          className="update-notice-dismiss"
          disabled={busy}
          onClick={() => setOffer(null)}
        >
          稍后
        </button>
      </div>
    </aside>
  );
}
