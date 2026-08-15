import { useMemo, useState } from "react";
import { PublicResponseCard } from "@/components/PublicResponseCard";
import { PUBLIC_RESPONSE_FIXTURES } from "@/lib/public-response-fixtures";

/**
 * Isolated previews for the PublicResponseCard (task #775).
 * Acts as a Storybook-style sandbox: mounted in dev/admin to eyeball each
 * answerability band and the named edge cases without running a session.
 */
export default function PublicResponsePreviewPage() {
  const [selectedId, setSelectedId] = useState<string | "all">("all");
  const visible = useMemo(
    () =>
      selectedId === "all"
        ? PUBLIC_RESPONSE_FIXTURES
        : PUBLIC_RESPONSE_FIXTURES.filter((f) => f.id === selectedId),
    [selectedId],
  );

  return (
    <div className="min-h-screen" style={{ background: "#060d14" }}>
      <div className="max-w-3xl mx-auto px-4 py-10">
        <header className="mb-8">
          <h1
            className="font-orbitron text-xl tracking-[0.18em] mb-2"
            style={{ color: "rgba(255,255,255,0.85)" }}
            data-testid="preview-title"
          >
            PublicResponseCard previews
          </h1>
          <p className="text-sm" style={{ color: "rgba(255,255,255,0.5)" }}>
            Isolated render of each answerability band and edge case. Used by
            the leak-prevention contract as the rendering corpus.
          </p>
        </header>

        <div className="mb-6 flex flex-wrap gap-2" data-testid="preview-selector">
          <button
            onClick={() => setSelectedId("all")}
            className="px-3 py-1.5 rounded-md text-xs"
            style={{
              background: selectedId === "all" ? "rgba(45,212,216,0.18)" : "rgba(255,255,255,0.04)",
              border: "1px solid rgba(45,212,216,0.25)",
              color: "rgba(45,212,216,0.85)",
            }}
            data-testid="button-preview-all"
          >
            All
          </button>
          {PUBLIC_RESPONSE_FIXTURES.map((f) => (
            <button
              key={f.id}
              onClick={() => setSelectedId(f.id)}
              className="px-3 py-1.5 rounded-md text-xs"
              style={{
                background: selectedId === f.id ? "rgba(45,212,216,0.18)" : "rgba(255,255,255,0.04)",
                border: "1px solid rgba(45,212,216,0.25)",
                color: "rgba(45,212,216,0.85)",
              }}
              data-testid={`button-preview-${f.id}`}
            >
              {f.title}
            </button>
          ))}
        </div>

        <div className="space-y-10">
          {visible.map((f) => (
            <section key={f.id} data-testid={`fixture-${f.id}`}>
              <div className="mb-3">
                <div
                  className="font-orbitron text-[10px] tracking-[0.2em] uppercase mb-1"
                  style={{ color: "rgba(45,212,216,0.55)" }}
                >
                  {f.category}
                </div>
                <h2
                  className="text-base font-medium"
                  style={{ color: "rgba(255,255,255,0.9)" }}
                >
                  {f.title}
                </h2>
                <p className="text-xs mt-1" style={{ color: "rgba(255,255,255,0.5)" }}>
                  {f.description}
                </p>
              </div>
              <PublicResponseCard
                response={f.response}
                testId={`public-response-card-${f.id}`}
              />
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
