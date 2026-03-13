import { createRoot } from "react-dom/client";
import App from "./App";
import { ContentProtectionProvider } from "./components/content-protection";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <ContentProtectionProvider>
    <App />
  </ContentProtectionProvider>
);
