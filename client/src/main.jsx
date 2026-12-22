import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// index.css declares the layer order, so it must load before theme.css.
import './index.css';
import './styles/theme.css';
import App from './App.jsx';

createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>);
