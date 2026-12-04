import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { applyModeAttribute, applyTouchOnlyAttribute, getTouchOnly, initMode } from './mode';
import { applyLightsOnAttribute, clientSettings } from './settings';
import { applyPaletteVariables } from './ui/palette-vars';
import './styles.css';

const container = document.getElementById('root');
if (!container) throw new Error('Missing #root element');

// Stylesheets read colors only from these Hollowmere_Palette variables.
applyPaletteVariables(document.documentElement.style);

// Lights_On_Mode is applied before React renders, so the loader's first frame respects it,
// and follows live changes with no reload (Req 27.1, 27.5, 27.7).
applyLightsOnAttribute(document.documentElement, clientSettings.getSnapshot().lightsOnMode);
clientSettings.subscribe(() =>
  applyLightsOnAttribute(document.documentElement, clientSettings.getSnapshot().lightsOnMode),
);

// Mobile basic mode is chosen once here and kept until the page reloads (Req 33.3).
applyModeAttribute(document.documentElement, initMode());
// Touch-only devices get smaller Portrait_Bar frames (Req 58.5).
applyTouchOnlyAttribute(document.documentElement, getTouchOnly());

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
