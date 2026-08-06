import React from "react";
import { createRoot } from "react-dom/client";
import "./app.css";
import App from "./App.jsx";
import { SessionProvider } from "./state/session.jsx";
import { ToastProvider } from "./components/ToastHost.jsx";

/* No StrictMode: its double-invoked effects start two pdf.js render tasks on the
   same canvas, which pdf.js rejects. Everything here cleans up on unmount. */
createRoot(document.getElementById("root")).render(
  <SessionProvider>
    <ToastProvider>
      <App />
    </ToastProvider>
  </SessionProvider>
);
