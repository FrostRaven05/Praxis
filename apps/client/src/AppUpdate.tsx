import { useEffect, useState } from "react";
import {
  checkAppRelease,
  describeRelease,
  openAppRelease,
  releasePlatform,
  type DownloadProgress,
} from "./app-update";
import { UpdateDownloadProgress } from "./UpdateDownloadProgress";

export function AppUpdate() {
  const [current, setCurrent] = useState("");
  const [text, setText] = useState("正在检查更新…");
  const [url, setUrl] = useState<string | null>(null);
  const [hash, setHash] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<DownloadProgress | null>(null);
  async function check() {
    if (busy) return;
    setBusy(true);
    setUrl(null);
    try {
      const result = await checkAppRelease();
      const next = describeRelease(
        result.current,
        result.release,
        releasePlatform(),
      );
      setHash(result.release?.[releasePlatform()]?.sha256 ?? "");
      setCurrent(result.current);
      setText(next.text);
      setUrl(next.url);
    } catch (error) {
      setText(error instanceof Error ? error.message : "暂时无法检查更新。");
      setUrl(null);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void check();
    // The first look at 通用 checks once. Later checks go through the button.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <>
      <h3 className="settings-group-title">软件更新</h3>
      <p className="settings-update-note">
        在应用内下载更新，校验完成后启动系统安装程序。
      </p>
      <div className="settings-rows">
        <div className="settings-row">
          <span>当前版本</span>
          <strong>{current || "…"}</strong>
        </div>
        <div className="settings-row settings-update-status">
          <div>
            <span>{progress ? "正在下载更新…" : text}</span>
            {progress && <UpdateDownloadProgress {...progress} />}
          </div>
          <span className="settings-row-actions">
            {url && (
              <button
                type="button"
                className="settings-row-button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setText("正在准备安装包…");
                  try {
                    await openAppRelease(url, hash, true, setProgress);
                    setText("请在系统安装窗口中确认更新。");
                  } catch (error) {
                    setText(
                      error instanceof Error ? error.message : String(error),
                    );
                  } finally {
                    setProgress(null);
                    setBusy(false);
                  }
                }}
              >
                安装更新
              </button>
            )}
            <button
              type="button"
              className="settings-row-button"
              disabled={busy}
              onClick={() => void check()}
            >
              检查更新
            </button>
          </span>
        </div>
      </div>
    </>
  );
}
