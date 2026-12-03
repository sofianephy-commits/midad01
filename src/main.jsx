import React from "react";
import { createRoot } from "react-dom/client";
import { I18n } from "./i18n.jsx";
import { UIProvider } from "./ui.jsx";
import App from "./App.jsx";
import "./styles.css";
createRoot(document.getElementById("root")).render(<I18n><UIProvider><App /></UIProvider></I18n>);
