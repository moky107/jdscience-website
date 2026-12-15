import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import "./styles.css";

if (/^\/assessments\/?$/.test(location.pathname)) {
  import("./assessment.js").catch(() => {
    document.getElementById("root").textContent = "Unable to load assessments. Please reload.";
  });
} else {
  createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
}
