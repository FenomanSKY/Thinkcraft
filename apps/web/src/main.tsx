import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/tokens.css";
import "./styles/app.css";
import "./styles/shell.css";
import "./styles/circuit.css";
import "./styles/inspector.css";
import "./components/monacoSetup";
import { App } from "./App";
import { useStudio } from "./store/store";

// Dev-only handle for the browser e2e tests (apps/web/e2e).
if (import.meta.env.DEV) (window as unknown as { __rakit: typeof useStudio }).__rakit = useStudio;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
