import { lazy, Suspense } from "react";
import type { PersonalAgentPanelProps } from "./PersonalAgentPanel";
import "./personal-agent.css";

const Panel = lazy(() =>
  import("./PersonalAgentPanel").then(({ PersonalAgentPanel }) => ({
    default: PersonalAgentPanel,
  })),
);

export function PersonalAgentPanel(props: PersonalAgentPanelProps) {
  return (
    <Suspense fallback={<p role="status">正在打开行动助手…</p>}>
      <Panel {...props} />
    </Suspense>
  );
}
