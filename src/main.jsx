import { createRoot } from 'react-dom/client';
import './styles.css';
import App from './App.jsx';

const fontStylesheet = document.getElementById('cairo-fonts');
if (fontStylesheet) {
  const applyFontStyles = () => { fontStylesheet.media = 'all'; };
  if (fontStylesheet.sheet) applyFontStyles();
  else fontStylesheet.addEventListener('load', applyFontStyles, { once: true });
}

createRoot(document.getElementById('root')).render(<App />);
