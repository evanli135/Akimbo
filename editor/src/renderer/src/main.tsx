import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import './components/listFields';
import './styles.css';
import './theme-xp.css';
import './theme-linux.css';
import './theme-nintendo.css';
import './theme-ps4.css';
import { applyTheme, getTheme } from './theme';

applyTheme(getTheme());

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
