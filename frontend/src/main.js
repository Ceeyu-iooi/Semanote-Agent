import { createApp } from "vue";
import "bootstrap/dist/css/bootstrap.min.css";
import "../../docs/design/tokens.css";
import "./style.css";
import "./styles/workspace.css";
import "./styles/settings.css";
import "./styles/developer.css";
import "./styles/git.css";
import App from "./App.vue";
import SessionGate from "./components/SessionGate.vue";
import "./styles/collaboration.css";
import DeveloperCenter from "./components/DeveloperCenter.vue";
import { reveal } from "./motion.js";
import "./styles/interaction.css";
import "./styles/review-workspace.css";
import "./styles/papilot/shell.css";
import "./styles/papilot/settings.css";
import "./styles/papilot/appearance-settings.css";
import "./styles/papilot/library-panel.css";
import "./styles/lingxi-charts.css";
import "./styles/evidence-charts.css";
import "./styles/papilot-workspace.css";
import "./styles/papilot-refinement.css";
import "./styles/paper.css";
import "./styles/studio.css";
import "./styles/team.css";

try {
  const followsSystem = localStorage.getItem('semanote.themeMode') === 'system';
  document.documentElement.dataset.theme = (followsSystem ? matchMedia('(prefers-color-scheme: dark)').matches : localStorage.getItem("semanote.theme") === "dark") ? "dark" : "light";
  const preferences = JSON.parse(
    localStorage.getItem("semanote.preferences") || "{}",
  );
  document.documentElement.dataset.motion = preferences.reduceMotion
    ? "reduced"
    : "full";
} catch {
  /* Ignore corrupt reading preferences. */
}

createApp(SessionGate).directive("reveal", reveal).mount("#app");
