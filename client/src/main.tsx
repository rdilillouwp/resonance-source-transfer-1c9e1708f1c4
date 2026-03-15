import { createRoot } from "react-dom/client";
import App from "./App";
import { ContentProtectionProvider } from "./components/content-protection";
import "./index.css";

const isTouchDevice = () => "ontouchstart" in window || navigator.maxTouchPoints > 0 || matchMedia("(pointer: coarse)").matches;

const FOCUSABLE = ["INPUT", "TEXTAREA", "SELECT"];
document.addEventListener("focusin", (e) => {
  if (!isTouchDevice()) return;
  const el = e.target as HTMLElement;
  if (FOCUSABLE.includes(el.tagName) || el.isContentEditable || el.getAttribute("role") === "combobox") {
    const computed = window.getComputedStyle(el).fontSize;
    const px = parseFloat(computed);
    if (px < 16) {
      el.style.setProperty("font-size", "16px", "important");
    }
  }
});

createRoot(document.getElementById("root")!).render(
  <ContentProtectionProvider>
    <App />
  </ContentProtectionProvider>
);
