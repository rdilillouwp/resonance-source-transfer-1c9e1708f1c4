import { PublicMobileBottomNav } from "@/components/home/public-mobile-nav";
import { SystemStatusBar } from "@/components/home/status-bar";
import type { Section } from "./types";
import { useLocation } from "wouter";

const ROUTE_TO_SECTION: Record<string, Section> = {
  "/": "runtime",
};

export function PublicLayoutWrapper({ children }: { children: React.ReactNode }) {
  const [location, setLocation] = useLocation();

  const activeSection = ROUTE_TO_SECTION[location] ?? "runtime";

  const handleSelect = (s: Section) => {
    if (s === "execution") {
      setLocation("/?mode=analyze");
    } else {
      setLocation("/");
    }
  };

  return (
    <>
      <SystemStatusBar />
      {children}
      <PublicMobileBottomNav activeSection={activeSection} onSelect={handleSelect} />
    </>
  );
}
