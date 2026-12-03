import { useEffect, useRef, useState } from "react";
import type { DownloadProgress } from "./app-update";

function formatBytes(bytes: number) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${Math.round(bytes)} B`;
}

export function UpdateDownloadProgress({ received, total }: DownloadProgress) {
  const latest = useRef(received);
  const [speed, setSpeed] = useState<number | null>(null);
  useEffect(() => {
    latest.current = received;
  }, [received]);
  useEffect(() => {
    let bytes = latest.current;
    let time = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      setSpeed((Math.max(0, latest.current - bytes) * 1000) / (now - time));
      bytes = latest.current;
      time = now;
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);
  const size = total && total > 0 ? total : null;
  const percent = size
    ? Math.min(100, Math.floor((received / size) * 100))
    : null;
  return (
    <div className="update-transfer">
      <progress
        aria-label="更新下载进度"
        max={size ?? 1}
        value={size ? received : undefined}
      />
      <small>
        <span>
          {percent !== null && `${percent}% · `}
          {formatBytes(received)}
          {size && ` / ${formatBytes(size)}`}
        </span>
        <span>{speed === null ? "测速中…" : `${formatBytes(speed)}/s`}</span>
      </small>
    </div>
  );
}
