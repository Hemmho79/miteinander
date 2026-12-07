import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./fonts.css";
import "./theme.css";
import "./styles.css";
import "./i18n";
import { App } from "./App";
import { SoloProvider } from "./solo/SoloContext";
import { CoupleProvider } from "./couple/CoupleContext";

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <StrictMode>
      <SoloProvider>
        <CoupleProvider>
          <App />
        </CoupleProvider>
      </SoloProvider>
    </StrictMode>,
  );
}
