/// <reference types="vite/client" />
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { serverManager } from './api/serverManager';
import { ToastProvider } from './components/common/Toast';
import './index.css';

// 要在路由啟動前執行，轉址會清掉網址 # 後面的站點清單
void serverManager.initialize();

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('Failed to find the root element in index.html');
}

ReactDOM.createRoot(rootElement).render(
  <React.StrictMode>
    <ToastProvider>
      <App />
    </ToastProvider>
  </React.StrictMode>,
);

// Register PWA service worker for offline app shell caching
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Service worker registration failure should not block app usage
    });
  });
}
