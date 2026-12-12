import "./start-focus-button.css";
import type { ButtonHTMLAttributes } from "react";

export function StartFocusButton(props: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      className="start-focus-button"
      aria-label="开始专注"
      title="开始专注"
      {...props}
    >
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <path fill="currentColor" d="M7 5.8a1 1 0 0 1 1.52-.85l10 6.2a1 1 0 0 1 0 1.7l-10 6.2A1 1 0 0 1 7 18.2Z" />
      </svg>
    </button>
  );
}
