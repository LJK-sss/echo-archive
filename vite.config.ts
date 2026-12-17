import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { createMoodHandler } from './src/server/moodApi';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', 'MOOD_');
  return {
    plugins: [
      react(),
      {
        name: 'mood-api',
        configureServer(server) {
          server.middlewares.use('/api/mood', createMoodHandler(env));
          server.middlewares.use('/api/organize', createMoodHandler(env, 'organize'));
          server.middlewares.use('/api/dj', createMoodHandler(env, 'dj'));
        },
        configurePreviewServer(server) {
          server.middlewares.use('/api/mood', createMoodHandler(env));
          server.middlewares.use('/api/organize', createMoodHandler(env, 'organize'));
          server.middlewares.use('/api/dj', createMoodHandler(env, 'dj'));
        },
      },
    ],
  };
});
