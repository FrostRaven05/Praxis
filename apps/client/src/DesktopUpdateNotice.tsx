import { useEffect, useState } from "react";
import { checkAppRelease, describeRelease, openAppRelease } from "./app-update";

export function DesktopUpdateNotice() {
  const [offer, setOffer] = useState<{
    url: string;
    hash: string;
    version: string;
  } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    async function prepare() {
      const { current, release } = await checkAppRelease();
      if (!active || !release?.windows) return;
      const { url } = describeRelease(current, release, "windows");
      if (!url) return;
      await openAppRelease(url, release.windows.sha256, false);
      if (active)
        setOffer({
          url,
          hash: release.windows.sha256,
          version: release.version,
        });
    }
    void prepare().catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  if (!offer) return null;
  return (
    <aside className="update-notice" role="status">
      <span>{error || "Praxis " + offer.version + " 已下载"}</span>
      <button
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await openAppRelease(offer.url, offer.hash);
          } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
            setBusy(false);
          }
        }}
      >
        退出并安装
      </button>
      <button disabled={busy} onClick={() => setOffer(null)}>
        稍后
      </button>
    </aside>
  );
}
