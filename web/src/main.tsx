import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./fonts.css";
import "./theme.css";
import "./styles.css";
import "./i18n";
import { App } from "./App";
import { SoloProvider } from "./solo/SoloContext";
import { CoupleProvider } from "./couple/CoupleContext";
import { guardQuickExit } from "./safety/quickExit";
import { LockGate } from "./safety/Pages";
import { loadHealth } from "./support/support";
import { loadOverlay } from "./content/overlay";

const root = document.getElementById("root");
// After a quick exit this tab goes straight back to the weather page (F-45).
if (root && !guardQuickExit()) {
  void loadHealth();
  loadOverlay();
  createRoot(root).render(
    <StrictMode>
      <LockGate>
        <SoloProvider>
          <CoupleProvider>
            <App />
          </CoupleProvider>
        </SoloProvider>
      </LockGate>
    </StrictMode>,
  );
}
