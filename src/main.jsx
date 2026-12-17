import React from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";

const assessment = /^\/assessment\/?$/.test(window.location.pathname);
const worksheet = /^\/assessment\/worksheet\/?$/.test(window.location.pathname);
const centre = /^\/assessment-centre(\/|$)/.test(window.location.pathname);
const page = centre ? import("./assessment-centre/AssessmentCentre.jsx") : worksheet ? import('./assessment/PublicWorksheet.jsx') : assessment ? import("./assessment/Assessment.jsx") : import("./App.jsx");
page.then(({ default: App }) => {
  createRoot(document.getElementById("root")).render(
    <React.StrictMode><App /></React.StrictMode>
  );
});
