import { useState, useEffect, useRef, useCallback } from "react";
import { useLocation } from "wouter";
import { Search, Terminal, FileText, Brain, Building2, Ticket, Users, Shield, Loader2, X, Globe } from "lucide-react";
import { adminFetch } from "@/lib/queryClient";

interface SearchResult {
  id: number;
  [key: string]: any;
}

interface SearchResults {
  sessions?: SearchResult[];
  auditLogs?: SearchResult[];
  patterns?: SearchResult[];
  organizations?: SearchResult[];
  inviteCodes?: SearchResult[];
  users?: SearchResult[];
  ips?: SearchResult[];
  evidence?: SearchResult[];
}

function safe(val: unknown): string {
  if (val == null) return "";
  if (typeof val === "string") return val;
  if (typeof val === "number" || typeof val === "boolean") return String(val);
  try { return JSON.stringify(val); } catch { return String(val); }
}

function safeDate(val: unknown): string {
  try {
    if (!val) return "-";
    const d = new Date(val as string | number);
    return isNaN(d.getTime()) ? "-" : d.toLocaleDateString();
  } catch { return "-"; }
}

const CATEGORY_CONFIG: Record<string, { label: string; icon: typeof Search; getPath: (r: SearchResult) => string; getTitle: (r: SearchResult) => string; getSubtitle: (r: SearchResult) => string }> = {
  sessions: {
    label: "Sessions",
    icon: Terminal,
    getPath: (r) => `/sessions/${r.id}`,
    getTitle: (r) => `Session #${r.id}`,
    getSubtitle: (r) => `${safe(r.status)} · ${safe(r.provider)} · ${safeDate(r.createdAt)}`,
  },
  auditLogs: {
    label: "Audit Logs",
    icon: FileText,
    getPath: (r) => r.sessionId ? `/sessions/${r.sessionId}` : `/sessions#activity`,
    getTitle: (r) => `${safe(r.action)}`,
    getSubtitle: (r) => `Session #${r.sessionId || "-"} · ${safeDate(r.createdAt)}`,
  },
  patterns: {
    label: "Patterns",
    icon: Brain,
    getPath: () => `/intelligence#patterns`,
    getTitle: (r) => safe(r.patternId),
    getSubtitle: (r) => `${safe(r.patternType)} · ${safe(r.canonizationStatus)} · ${safeDate(r.createdAt)}`,
  },
  organizations: {
    label: "Organizations",
    icon: Building2,
    getPath: () => `/billing`,
    getTitle: (r) => safe(r.name),
    getSubtitle: (r) => `${safe(r.contactEmail)} · ${safeDate(r.createdAt)}`,
  },
  inviteCodes: {
    label: "Invite Codes",
    icon: Ticket,
    getPath: () => `/requests#invites`,
    getTitle: (r) => safe(r.code),
    getSubtitle: (r) => `${safe(r.label) || "No label"} · ${safe(r.useCount)}/${safe(r.maxUses)} uses`,
  },
  users: {
    label: "User Sessions",
    icon: Users,
    getPath: (r) => `/requests`,
    getTitle: (r) => `User Session #${r.id}`,
    getSubtitle: (r) => `Invite #${safe(r.inviteCodeId)} · ${r.isAdmin ? "Admin" : "User"} · ${safeDate(r.createdAt)}`,
  },
  ips: {
    label: "IP Addresses",
    icon: Globe,
    getPath: (r) => `/sessions/${r.id}`,
    getTitle: (r) => `${safe(r.clientIp) || "Unknown IP"}`,
    getSubtitle: (r) => `Session #${r.id} · ${safe(r.status)} · ${safe(r.provider)} · ${safeDate(r.createdAt)}`,
  },
  evidence: {
    label: "Evidence Claims",
    icon: Shield,
    getPath: (r) => `/intelligence#evidence`,
    getTitle: (r) => { const t = safe(r.claimText); return t.length > 80 ? t.slice(0, 80) + "…" : t; },
    getSubtitle: (r) => `${safe(r.claimCategory)} · Session #${r.sessionId} · ${safeDate(r.createdAt)}`,
  },
};

export function AdminSearch() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResults>({});
  const [loading, setLoading] = useState(false);
  const [, setLocation] = useLocation();
  const inputRef = useRef<HTMLInputElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout>>();
  const [selectedIndex, setSelectedIndex] = useState(-1);

  const allResults = Object.entries(results).flatMap(([category, items]) =>
    (items || []).map((item: SearchResult) => ({ category, item }))
  );

  const totalCount = allResults.length;

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setOpen(prev => !prev);
      }
      if (e.key === "Escape" && open) {
        setOpen(false);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open]);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 50);
    } else {
      setQuery("");
      setResults({});
      setSelectedIndex(-1);
    }
  }, [open]);

  const doSearch = useCallback(async (q: string) => {
    if (q.length < 2) {
      setResults({});
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await adminFetch(`/api/admin/search?q=${encodeURIComponent(q)}`);
      if (res.ok) {
        const data = await res.json();
        setResults(data.results || {});
      }
    } catch {
    } finally {
      setLoading(false);
    }
  }, []);

  const handleInputChange = useCallback((val: string) => {
    setQuery(val);
    setSelectedIndex(-1);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => doSearch(val), 300);
  }, [doSearch]);

  const navigateToResult = useCallback((category: string, item: SearchResult) => {
    const config = CATEGORY_CONFIG[category];
    if (config) {
      setOpen(false);
      setLocation(config.getPath(item));
    }
  }, [setLocation]);

  const handleKeyDownInInput = useCallback((e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex(prev => Math.min(prev + 1, totalCount - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex(prev => Math.max(prev - 1, -1));
    } else if (e.key === "Enter" && selectedIndex >= 0 && selectedIndex < totalCount) {
      e.preventDefault();
      const selected = allResults[selectedIndex];
      if (selected) navigateToResult(selected.category, selected.item);
    }
  }, [selectedIndex, totalCount, allResults, navigateToResult]);

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="flex items-center gap-1.5 px-2 py-1 rounded transition-all hover-elevate"
        style={{
          background: "rgba(207,164,92,0.06)",
          border: "1px solid rgba(207,164,92,0.15)",
          color: "rgba(207,164,92,0.60)",
        }}
        data-testid="button-global-search"
        title="Search (Ctrl+K)"
      >
        <Search className="w-3.5 h-3.5" />
        <span className="font-mono text-[10px] tracking-wider hidden sm:inline">SEARCH</span>
        <kbd className="hidden md:inline font-mono text-[9px] px-1 py-0.5 rounded ml-1"
          style={{ background: "rgba(207,164,92,0.08)", border: "1px solid rgba(207,164,92,0.15)", color: "rgba(207,164,92,0.40)" }}>
          ⌘K
        </kbd>
      </button>
    );
  }

  const hasResults = Object.values(results).some(arr => arr && arr.length > 0);
  let flatIndex = 0;

  return (
    <div
      ref={overlayRef}
      className="fixed inset-0 z-50 flex items-start justify-center pt-[15vh]"
      style={{ background: "rgba(0,0,0,0.70)", backdropFilter: "blur(4px)" }}
      onClick={(e) => { if (e.target === overlayRef.current) setOpen(false); }}
      data-testid="search-overlay"
    >
      <div className="w-full max-w-xl mx-4 rounded-xl overflow-hidden"
        style={{
          background: "linear-gradient(180deg, #0c1118 0%, #0a0e14 100%)",
          border: "1px solid rgba(207,164,92,0.25)",
          boxShadow: "0 0 40px rgba(207,164,92,0.08), 0 20px 60px rgba(0,0,0,0.60)",
        }}>
        <div className="flex items-center gap-3 px-4 py-3"
          style={{ borderBottom: "1px solid rgba(207,164,92,0.12)" }}>
          <Search className="w-4 h-4 shrink-0" style={{ color: "rgba(207,164,92,0.50)" }} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => handleInputChange(e.target.value)}
            onKeyDown={handleKeyDownInInput}
            placeholder="Search sessions, logs, patterns, orgs..."
            className="flex-1 bg-transparent outline-none font-mono text-sm"
            style={{ color: "rgba(229,233,240,0.90)", caretColor: "rgba(207,164,92,0.70)" }}
            data-testid="input-global-search"
          />
          {loading && <Loader2 className="w-4 h-4 animate-spin" style={{ color: "rgba(207,164,92,0.50)" }} />}
          <button onClick={() => setOpen(false)} className="p-1 rounded hover:bg-white/5" data-testid="button-close-search">
            <X className="w-4 h-4" style={{ color: "rgba(229,233,240,0.40)" }} />
          </button>
        </div>

        <div className="max-h-[50vh] overflow-y-auto" data-testid="search-results">
          {query.length < 2 && (
            <div className="px-4 py-8 text-center">
              <span className="font-mono text-xs" style={{ color: "rgba(207,164,92,0.30)" }}>
                Type at least 2 characters to search…
              </span>
            </div>
          )}

          {query.length >= 2 && !loading && !hasResults && (
            <div className="px-4 py-8 text-center" data-testid="search-no-results">
              <span className="font-mono text-xs" style={{ color: "rgba(229,233,240,0.35)" }}>
                No results for "{query}"
              </span>
            </div>
          )}

          {Object.entries(CATEGORY_CONFIG).map(([key, config]) => {
            const items = results[key as keyof SearchResults];
            if (!items || items.length === 0) return null;
            const Icon = config.icon;
            return (
              <div key={key} data-testid={`search-category-${key}`}>
                <div className="flex items-center gap-2 px-4 py-2"
                  style={{ background: "rgba(207,164,92,0.03)" }}>
                  <Icon className="w-3 h-3" style={{ color: "rgba(207,164,92,0.45)" }} />
                  <span className="font-mono text-[10px] tracking-[0.14em] uppercase"
                    style={{ color: "rgba(207,164,92,0.55)" }}>
                    {config.label}
                  </span>
                  <span className="font-mono text-[10px]" style={{ color: "rgba(207,164,92,0.30)" }}>
                    ({items.length})
                  </span>
                </div>
                {items.map((item: SearchResult) => {
                  const idx = flatIndex++;
                  const isSelected = idx === selectedIndex;
                  return (
                    <button
                      key={`${key}-${item.id}`}
                      className="w-full text-left px-4 py-2.5 flex flex-col gap-0.5 transition-colors cursor-pointer"
                      style={{
                        background: isSelected ? "rgba(207,164,92,0.08)" : "transparent",
                        borderLeft: isSelected ? "2px solid rgba(207,164,92,0.50)" : "2px solid transparent",
                      }}
                      onMouseEnter={() => setSelectedIndex(idx)}
                      onClick={() => navigateToResult(key, item)}
                      data-testid={`search-result-${key}-${item.id}`}
                    >
                      <span className="font-mono text-xs truncate"
                        style={{ color: "rgba(229,233,240,0.85)" }}>
                        {config.getTitle(item)}
                      </span>
                      <span className="font-mono text-[10px] truncate"
                        style={{ color: "rgba(229,233,240,0.40)" }}>
                        {config.getSubtitle(item)}
                      </span>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>

        <div className="flex items-center gap-4 px-4 py-2"
          style={{ borderTop: "1px solid rgba(207,164,92,0.08)", background: "rgba(0,0,0,0.20)" }}>
          <span className="font-mono text-[9px]" style={{ color: "rgba(229,233,240,0.25)" }}>
            ↑↓ navigate
          </span>
          <span className="font-mono text-[9px]" style={{ color: "rgba(229,233,240,0.25)" }}>
            ↵ select
          </span>
          <span className="font-mono text-[9px]" style={{ color: "rgba(229,233,240,0.25)" }}>
            esc close
          </span>
        </div>
      </div>
    </div>
  );
}