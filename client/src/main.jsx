import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// index.css declares the layer order, so it must load before the others.
import './index.css';
import './styles/theme.css';
import './core/core.css';
import App from './App.jsx';

createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>);
