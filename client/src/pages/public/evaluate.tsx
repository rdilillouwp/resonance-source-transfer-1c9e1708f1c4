import { useState } from "react";
import { useParams } from "wouter";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Loader2, CheckCircle, AlertCircle } from "lucide-react";

interface EvaluationData {
  id: number;
  inputText: string;
  outputA: string;
  outputB: string;
  category: string | null;
}

function RatingScale({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <div className="space-y-1.5">
      <label className="text-sm font-medium text-gray-700">{label}</label>
      <div className="flex gap-1">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => onChange(n)}
            data-testid={`rating-${label.toLowerCase().replace(/\s+/g, "-")}-${n}`}
            className={`w-10 h-10 rounded-lg text-sm font-bold border-2 transition-all ${
              value === n
                ? "bg-blue-600 text-white border-blue-600 shadow-md scale-105"
                : "bg-white text-gray-500 border-gray-200 hover:border-blue-300 hover:bg-blue-50"
            }`}
          >
            {n}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function EvaluatePage() {
  const params = useParams<{ token: string }>();
  const token = params.token;

  const [evaluatorId, setEvaluatorId] = useState("");
  const [depthA, setDepthA] = useState(3);
  const [depthB, setDepthB] = useState(3);
  const [accuracyA, setAccuracyA] = useState(3);
  const [accuracyB, setAccuracyB] = useState(3);
  const [specificityA, setSpecificityA] = useState(3);
  const [specificityB, setSpecificityB] = useState(3);
  const [actionabilityA, setActionabilityA] = useState(3);
  const [actionabilityB, setActionabilityB] = useState(3);
  const [winner, setWinner] = useState<"a" | "b" | "tie" | "">("");
  const [notes, setNotes] = useState("");
  const [submitted, setSubmitted] = useState(false);

  const { data, isLoading, error } = useQuery<EvaluationData>({
    queryKey: ["/api/public/evaluate", token],
    queryFn: async () => {
      const res = await fetch(`/api/public/evaluate/${token}`);
      if (!res.ok) throw new Error("Evaluation not found");
      return res.json();
    },
    enabled: !!token,
  });

  const submitMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/public/evaluate/${token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          evaluatorId,
          depthA, depthB,
          accuracyA, accuracyB,
          specificityA, specificityB,
          actionabilityA, actionabilityB,
          winner,
          notes: notes || null,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ message: "Submission failed" }));
        throw new Error(err.message);
      }
      return res.json();
    },
    onSuccess: () => setSubmitted(true),
  });

  if (isLoading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center" data-testid="loading-evaluation">
        <Loader2 className="w-8 h-8 animate-spin text-blue-500" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
        <Card className="max-w-md w-full">
          <CardContent className="p-8 text-center space-y-3">
            <AlertCircle className="w-12 h-12 text-red-400 mx-auto" />
            <h2 className="text-lg font-semibold text-gray-800" data-testid="text-evaluation-error">Evaluation Not Found</h2>
            <p className="text-sm text-gray-500">This evaluation link may be invalid or expired.</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (submitted) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
        <Card className="max-w-md w-full">
          <CardContent className="p-8 text-center space-y-3">
            <CheckCircle className="w-12 h-12 text-green-500 mx-auto" />
            <h2 className="text-lg font-semibold text-gray-800" data-testid="text-evaluation-submitted">Thank You!</h2>
            <p className="text-sm text-gray-500">Your evaluation has been recorded successfully.</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 py-8 px-4">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="text-center space-y-2">
          <h1 className="text-2xl font-bold text-gray-900" data-testid="text-evaluation-title">Output Quality Evaluation</h1>
          <p className="text-sm text-gray-500">Compare two outputs and rate them on quality dimensions</p>
          {data.category && (
            <span className="inline-block px-2 py-0.5 rounded text-xs font-medium bg-blue-100 text-blue-700" data-testid="text-evaluation-category">
              {data.category}
            </span>
          )}
        </div>

        <Card>
          <CardContent className="p-6 space-y-2">
            <h3 className="text-sm font-semibold text-gray-500 uppercase tracking-wider">Original Input</h3>
            <div className="bg-gray-50 rounded-lg p-4 text-sm text-gray-800 whitespace-pre-wrap leading-relaxed border" data-testid="text-evaluation-input">
              {data.inputText}
            </div>
          </CardContent>
        </Card>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card className="border-2 border-blue-200">
            <CardContent className="p-6 space-y-4">
              <div className="flex items-center gap-2">
                <span className="w-8 h-8 rounded-full bg-blue-100 text-blue-700 font-bold text-sm flex items-center justify-center">A</span>
                <h3 className="text-sm font-semibold text-gray-700 uppercase tracking-wider">Output A</h3>
              </div>
              <div className="bg-gray-50 rounded-lg p-4 text-sm text-gray-800 whitespace-pre-wrap leading-relaxed border max-h-96 overflow-y-auto" data-testid="text-output-a">
                {data.outputA}
              </div>
              <div className="space-y-3 pt-2 border-t">
                <p className="text-xs font-medium text-gray-500 uppercase tracking-wider">Rate Output A</p>
                <RatingScale label="Depth" value={depthA} onChange={setDepthA} />
                <RatingScale label="Accuracy" value={accuracyA} onChange={setAccuracyA} />
                <RatingScale label="Specificity" value={specificityA} onChange={setSpecificityA} />
                <RatingScale label="Actionability" value={actionabilityA} onChange={setActionabilityA} />
              </div>
            </CardContent>
          </Card>

          <Card className="border-2 border-emerald-200">
            <CardContent className="p-6 space-y-4">
              <div className="flex items-center gap-2">
                <span className="w-8 h-8 rounded-full bg-emerald-100 text-emerald-700 font-bold text-sm flex items-center justify-center">B</span>
                <h3 className="text-sm font-semibold text-gray-700 uppercase tracking-wider">Output B</h3>
              </div>
              <div className="bg-gray-50 rounded-lg p-4 text-sm text-gray-800 whitespace-pre-wrap leading-relaxed border max-h-96 overflow-y-auto" data-testid="text-output-b">
                {data.outputB}
              </div>
              <div className="space-y-3 pt-2 border-t">
                <p className="text-xs font-medium text-gray-500 uppercase tracking-wider">Rate Output B</p>
                <RatingScale label="Depth B" value={depthB} onChange={setDepthB} />
                <RatingScale label="Accuracy B" value={accuracyB} onChange={setAccuracyB} />
                <RatingScale label="Specificity B" value={specificityB} onChange={setSpecificityB} />
                <RatingScale label="Actionability B" value={actionabilityB} onChange={setActionabilityB} />
              </div>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardContent className="p-6 space-y-6">
            <div className="space-y-3">
              <label className="text-sm font-semibold text-gray-700">Overall Winner</label>
              <div className="flex gap-3">
                {(["a", "b", "tie"] as const).map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setWinner(opt)}
                    data-testid={`button-winner-${opt}`}
                    className={`flex-1 py-3 rounded-lg text-sm font-bold border-2 transition-all ${
                      winner === opt
                        ? opt === "a"
                          ? "bg-blue-600 text-white border-blue-600"
                          : opt === "b"
                          ? "bg-emerald-600 text-white border-emerald-600"
                          : "bg-gray-700 text-white border-gray-700"
                        : "bg-white text-gray-500 border-gray-200 hover:border-gray-300"
                    }`}
                  >
                    {opt === "a" ? "Output A" : opt === "b" ? "Output B" : "Tie"}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-sm font-semibold text-gray-700">Your Identifier</label>
              <input
                type="text"
                value={evaluatorId}
                onChange={(e) => setEvaluatorId(e.target.value)}
                placeholder="Your name or email"
                data-testid="input-evaluator-id"
                className="w-full px-4 py-2.5 rounded-lg border border-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              />
            </div>

            <div className="space-y-2">
              <label className="text-sm font-semibold text-gray-700">Notes (optional)</label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Any observations about the outputs..."
                data-testid="input-evaluation-notes"
                rows={3}
                className="w-full px-4 py-2.5 rounded-lg border border-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent resize-none"
              />
            </div>

            {submitMutation.error && (
              <p className="text-sm text-red-600" data-testid="text-submit-error">
                {submitMutation.error.message}
              </p>
            )}

            <Button
              onClick={() => submitMutation.mutate()}
              disabled={!winner || !evaluatorId || submitMutation.isPending}
              data-testid="button-submit-evaluation"
              className="w-full py-3 text-base font-semibold"
            >
              {submitMutation.isPending ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Submitting...
                </>
              ) : (
                "Submit Evaluation"
              )}
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
