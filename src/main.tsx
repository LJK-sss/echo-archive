import { startMoodAnalysis } from './services/mood';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { restoreArchivedAudio } from './store/useMusicStore';
import './index.css';

import { ready } from './services/archiveStorage';
window.addEventListener('archive-write-error', () => {
  document.getElementById('save-warning')?.remove();
  const warning = document.createElement('div');
  warning.id = 'save-warning';
  warning.className = 'fixed top-0 left-0 z-[9999] bg-red-800 text-white p-3';
  warning.textContent = '归档写入失败，请保留页面并检查浏览器存储空间。';
  document.body.append(warning);
});
void ready()
  .then(restoreArchivedAudio)
  .then(() => {
    startMoodAnalysis();
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
  })
  .catch(() => {
    document.getElementById('root')!.textContent =
      '归档读取失败，已暂停启动以保护原有资料。请检查浏览器存储权限并刷新。';
  });
