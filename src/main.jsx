import React from "react";
import ReactDOM from "react-dom/client";
import CrashBoundary from "./components/CrashBoundary";
import { CurationProvider } from "./utils/curation";
import { installGlobalErrorHooks } from "./utils/diagLog";
import { hydrateSharedSessionState } from "./utils/sessionSync";
import "./styles.css";

installGlobalErrorHooks();

hydrateSharedSessionState().finally(async () => {
  const { default: App } = await import("./App");
  ReactDOM.createRoot(document.getElementById("root")).render(
    <React.StrictMode>
      <CrashBoundary>
        <CurationProvider>
          <App />
        </CurationProvider>
      </CrashBoundary>
    </React.StrictMode>
  );
});
