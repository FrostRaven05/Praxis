import { useEffect, useRef, useState } from "react";
import type { AiRun } from "../../api/src/ai-contract";
import { aiStorage, AiGatewayError } from "./ai-storage";
import { feedbackMessage } from "./feedback-message";
import { useImeSubmit } from "./useImeSubmit";
import {
  AI_REVIEW_PRESETS,
  buildAiReviewRequest,
  parseAiReviewProposal,
  type AiReviewTurn,
  type ParsedAiReview,
  type ReviewFacts,
} from "./ai-review-model";
import "./ai-review.css";

const CACHE_PREFIX = "praxis.ai.review.v1:";

interface CachedAiReview {
  review: ParsedAiReview;
  history: AiReviewTurn[];
  presetKey?: string;
}

function readCached(rangeKey: string): CachedAiReview | null {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + rangeKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedAiReview>;
    if (!parsed?.review || typeof parsed.review.summary !== "string") return null;
    return {
      review: {
        summary: parsed.review.summary,
        improvements: Array.isArray(parsed.review.improvements)
          ? parsed.review.improvements.filter((x): x is string => typeof x === "string")
          : [],
        nextAction: typeof parsed.review.nextAction === "string" ? parsed.review.nextAction : "",
        question: typeof parsed.review.question === "string" ? parsed.review.question : "",
        suggestedTaskTitle:
          typeof parsed.review.suggestedTaskTitle === "string"
            ? parsed.review.suggestedTaskTitle
            : null,
      },
      history: Array.isArray(parsed.history) ? parsed.history.slice(-8) : [],
      ...(typeof parsed.presetKey === "string" ? { presetKey: parsed.presetKey } : {}),
    };
  } catch {
    return null;
  }
}

function writeCached(rangeKey: string, value: CachedAiReview) {
  try {
    localStorage.setItem(CACHE_PREFIX + rangeKey, JSON.stringify(value));
  } catch {
    /* ignore storage quota errors */
  }
}

function SparkIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" />
    </svg>
  );
}

export function AiReviewCard({
  facts,
  localSummary,
  compact = false,
  triggerToken = 0,
}: {
  facts: ReviewFacts;
  localSummary: string;
  compact?: boolean;
  triggerToken?: number;
}) {
  const cached = readCached(facts.rangeKey);
  const [review, setReview] = useState<ParsedAiReview | null>(
    () => cached?.review ?? null,
  );
  const [history, setHistory] = useState<AiReviewTurn[]>(
    () => cached?.history ?? [],
  );
  const [activePreset, setActivePreset] = useState<string>(
    () => cached?.presetKey ?? AI_REVIEW_PRESETS[0].key,
  );
  const [reply, setReply] = useState("");
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [activeRunId, setActiveRunId] = useState<string | null>(null);

  const cardRef = useRef<HTMLElement>(null);
  const alive = useRef(true);
  const epoch = useRef(0);
  const pollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTrigger = useRef(triggerToken);
  const factsRef = useRef(facts);
  factsRef.current = facts;
  const ime = useImeSubmit();

  function stopPoll() {
    epoch.current += 1;
    if (pollTimer.current) {
      clearTimeout(pollTimer.current);
      pollTimer.current = null;
    }
  }

  useEffect(() => {
    alive.current = true;
    void aiStorage
      .status()
      .then((s) => {
        if (alive.current) setEnabled(Boolean(s.enabled));
      })
      .catch(() => {
        if (alive.current) setEnabled(false);
      });
    return () => {
      alive.current = false;
      stopPoll();
    };
  }, []);

  useEffect(() => {
    stopPoll();
    setWorking(false);
    setActiveRunId(null);
    setError("");
    setReply("");
    const saved = readCached(facts.rangeKey);
    setReview(saved?.review ?? null);
    setHistory(saved?.history ?? []);
    setActivePreset(saved?.presetKey ?? AI_REVIEW_PRESETS[0].key);
  }, [facts.rangeKey]);

  function finishRun(
    run: AiRun,
    userPrompt: string,
    priorHistory: AiReviewTurn[],
    presetKey?: string,
  ) {
    if (!alive.current) return;
    setWorking(false);
    setActiveRunId(null);
    if (run.status === "ready" && run.proposal) {
      const parsed = parseAiReviewProposal(run.proposal, factsRef.current.entities);
      const assistantDigest = [
        parsed.summary,
        ...parsed.improvements,
        parsed.nextAction,
      ]
        .filter(Boolean)
        .join(" ");
      const nextHistory: AiReviewTurn[] = [
        ...priorHistory,
        { role: "user" as const, text: userPrompt },
        { role: "assistant" as const, text: assistantDigest.slice(0, 600) },
      ].slice(-8);
      setReview(parsed);
      setHistory(nextHistory);
      setError("");
      writeCached(factsRef.current.rangeKey, {
        review: parsed,
        history: nextHistory,
        ...(presetKey ? { presetKey } : {}),
      });
    } else if (run.status === "failed") {
      setError(run.error?.message || "AI 复盘生成失败，请稍后重试。");
    } else if (run.status === "cancelled") {
      setError("");
    }
  }

  async function runReview(
    userPrompt: string,
    options?: { presetKey?: string; followUp?: boolean },
  ) {
    if (working) return;
    stopPoll();
    const token = epoch.current;
    const baseHistory = options?.followUp ? history : [];
    if (options?.presetKey) setActivePreset(options.presetKey);
    setWorking(true);
    setError("");
    try {
      const req = buildAiReviewRequest(factsRef.current, userPrompt, baseHistory);
      const initial = await aiStorage.generate(req);
      if (!alive.current || token !== epoch.current) return;
      if (initial.status !== "running") {
        finishRun(initial, userPrompt, baseHistory, options?.presetKey);
        return;
      }
      setActiveRunId(initial.id);
      let polls = 0;
      const poll = async () => {
        try {
          if (++polls > 60) {
            if (alive.current && token === epoch.current) {
              setWorking(false);
              setActiveRunId(null);
              setError("AI 复盘耗时较长，请稍后重试。");
            }
            return;
          }
          const latest = await aiStorage.run(initial.id);
          if (!alive.current || token !== epoch.current) return;
          if (latest.status === "running") {
            pollTimer.current = setTimeout(() => void poll(), 1200);
          } else {
            finishRun(latest, userPrompt, baseHistory, options?.presetKey);
          }
        } catch (caught) {
          if (alive.current && token === epoch.current) {
            setWorking(false);
            setActiveRunId(null);
            setError(
              caught instanceof Error ? feedbackMessage(caught.message) : String(caught),
            );
          }
        }
      };
      pollTimer.current = setTimeout(() => void poll(), 1000);
    } catch (caught) {
      if (!alive.current || token !== epoch.current) return;
      setWorking(false);
      setActiveRunId(null);
      if (
        caught instanceof AiGatewayError &&
        ["AI_DISABLED", "AI_NOT_CONFIGURED"].includes(caught.code)
      ) {
        setEnabled(false);
      }
      setError(
        caught instanceof Error ? feedbackMessage(caught.message) : String(caught),
      );
    }
  }

  async function cancelReview() {
    const id = activeRunId;
    stopPoll();
    setWorking(false);
    setActiveRunId(null);
    if (id) {
      await aiStorage.cancel(id).catch(() => undefined);
    }
  }

  useEffect(() => {
    if (triggerToken <= lastTrigger.current) return;
    lastTrigger.current = triggerToken;
    cardRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    if (enabled !== false && !working) {
      const preset =
        AI_REVIEW_PRESETS.find((p) => p.key === activePreset) ??
        AI_REVIEW_PRESETS[0];
      void runReview(preset.prompt, { presetKey: preset.key });
    }
  }, [triggerToken]);

  function submitFollowUp() {
    const trimmed = reply.trim();
    if (!trimmed || working || ime.blocked()) return;
    setReply("");
    void runReview(trimmed, { followUp: true });
  }

  const aiUnavailable = enabled === false;

  return (
    <article
      ref={cardRef}
      className={`ai-well ai-review-card${compact ? " is-compact" : ""}`}
      aria-label="AI 复盘"
    >
      <div className="ai-card-head">
        <span className="ai-head-label">
          <SparkIcon />
          <span>{facts.rangeTitle} AI 复盘</span>
        </span>
        {working ? (
          <button
            type="button"
            className="ai-review-head-btn"
            onClick={() => void cancelReview()}
          >
            停止
          </button>
        ) : review && !aiUnavailable ? (
          <button
            type="button"
            className="ai-review-head-btn"
            onClick={() => {
              const preset =
                AI_REVIEW_PRESETS.find((p) => p.key === activePreset) ??
                AI_REVIEW_PRESETS[0];
              void runReview(preset.prompt, { presetKey: preset.key });
            }}
          >
            重新复盘
          </button>
        ) : null}
      </div>

      {!review && !working && (
        <p className="ai-reason">{localSummary}</p>
      )}

      {!aiUnavailable && (
        <div className="ai-review-presets" role="group" aria-label="AI 复盘维度">
          {AI_REVIEW_PRESETS.map((preset) => (
            <button
              key={preset.key}
              type="button"
              className={`ai-review-preset${activePreset === preset.key && review ? " is-active" : ""}`}
              disabled={working}
              onClick={() => void runReview(preset.prompt, { presetKey: preset.key })}
            >
              {preset.label}
            </button>
          ))}
        </div>
      )}

      {working && (
        <p className="ai-review-loading" role="status" aria-live="polite">
          正在分析{facts.rangeTitle}数据并生成复盘建议…
        </p>
      )}

      {error && (
        <p className="ai-review-error" role="alert">
          {error}
        </p>
      )}

      {review && !working && (
        <div className="ai-review-result" aria-live="polite">
          {review.summary && (
            <p className="ai-review-summary">{review.summary}</p>
          )}
          {review.improvements.length > 0 && (
            <div className="ai-review-block">
              <span className="ai-review-block-label">改进建议</span>
              <ul className="ai-review-list">
                {review.improvements.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          )}
          {(review.nextAction || review.suggestedTaskTitle) && (
            <div className="ai-review-next">
              <span className="ai-review-block-label">下一步最优先</span>
              <p>{review.nextAction || review.suggestedTaskTitle}</p>
            </div>
          )}
          {review.question && (
            <p className="ai-review-question">思考：{review.question}</p>
          )}
        </div>
      )}

      {!aiUnavailable ? (
        review ? (
          <form
            className="ai-review-chat"
            aria-label="继续追问 AI 复盘"
            onSubmit={(event) => {
              event.preventDefault();
              submitFollowUp();
            }}
          >
            <input
              aria-label="追问复盘"
              placeholder="继续追问，如「怎么减少拖延」"
              value={reply}
              maxLength={1000}
              disabled={working}
              onCompositionStart={ime.onCompositionStart}
              onCompositionEnd={ime.onCompositionEnd}
              onKeyDown={ime.onKeyDown}
              onChange={(event) => setReply(event.target.value)}
            />
            <button
              type="submit"
              className="ai-review-send"
              disabled={working || !reply.trim()}
            >
              发送
            </button>
          </form>
        ) : (
          !working && (
            <button
              type="button"
              className="ai-review-cta"
              onClick={() => {
                const preset =
                  AI_REVIEW_PRESETS.find((p) => p.key === activePreset) ??
                  AI_REVIEW_PRESETS[0];
                void runReview(preset.prompt, { presetKey: preset.key });
              }}
            >
              <SparkIcon />
              <span>生成 {facts.rangeTitle} AI 复盘</span>
            </button>
          )
        )
      ) : (
        <p className="ai-review-offline">
          登录后配置 AI 服务，即可生成个性化深度复盘与改进建议。
        </p>
      )}
    </article>
  );
}
