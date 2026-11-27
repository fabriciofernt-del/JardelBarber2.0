import dotenv from 'dotenv';
dotenv.config({ path: '.env.local', override: true });
dotenv.config({ override: true });

import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';

import criarAgendamentoHandler from './api/criar-agendamento';
import webhookHandler from './api/webhook';

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json());

  // Log de requisições nas rotas de API para diagnóstico
  app.use('/api', (req, _res, next) => {
    console.log(`[API] ${new Date().toISOString()} ${req.method} ${req.originalUrl}`);
    next();
  });

  // API Routes
  app.all('/api/criar-agendamento', criarAgendamentoHandler);
  app.all('/api/webhook', webhookHandler);

  // Vite development middleware
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve('dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    const rawSupabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
    console.log(`Server running on http://localhost:${PORT}`);
    console.log('[Startup Env Check]', {
      nodeEnv: process.env.NODE_ENV || 'development',
      hasSupabaseUrl: Boolean(rawSupabaseUrl),
      supabaseUrlHadRestSuffix: /\/rest\/v1\/?$/i.test(rawSupabaseUrl.trim()),
      hasSupabaseKey: Boolean(
        process.env.SUPABASE_SERVICE_ROLE_KEY ||
          process.env.SUPABASE_SECRET_KEY ||
          process.env.SUPABASE_KEY ||
          process.env.VITE_SUPABASE_ANON_KEY
      ),
      hasResendApiKey: Boolean((process.env.RESEND_API_KEY || '').trim()),
      emailRemetenteRaw: process.env.EMAIL_REMETENTE || '(não definido)',
      emailRemetenteEfetivo:
        process.env.EMAIL_REMETENTE &&
        !/@(gmail|hotmail|outlook|live|yahoo|icloud|uol|bol)\./i.test(process.env.EMAIL_REMETENTE)
          ? process.env.EMAIL_REMETENTE
          : 'Barbearia do Jardel <contato@barbeariadojardel.com.br>',
      emailDestino: process.env.EMAIL_DESTINO || 'jardeldssbarbeiro@gmail.com',
    });
  });
}

startServer().catch(err => {
  console.error('Failed to start server:', err);
});
