export type CognitiveWinner = "pipeline" | "timeout" | null;

export interface CognitiveCommitToken {
  readonly winner: CognitiveWinner;
  readonly timedOut: boolean;
  claim(who: "pipeline" | "timeout"): boolean;
  markTimedOut(): void;
}

export function createCognitiveCommitToken(): CognitiveCommitToken {
  let winner: CognitiveWinner = null;
  let timedOut = false;

  return {
    get winner() { return winner; },
    get timedOut() { return timedOut; },
    claim(who: "pipeline" | "timeout"): boolean {
      if (winner !== null) return false;
      winner = who;
      return true;
    },
    markTimedOut() { timedOut = true; },
  };
}
