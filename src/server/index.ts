import { freeKickApi } from './routes/freeKick';
import { playgroundApi } from './routes/playground';
import { telemetry } from '@devvit/analytics/server/reddit';
import { journeysEnabled } from '../shared/journeys';
import { createJourneyRoutes } from './core/journeys';
import { playMetrics } from './core/playMetrics';
import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import { createServer, getServerPort, context } from '@devvit/web/server';
import { api } from './routes/api';
import { forms } from './routes/forms';
import { menu } from './routes/menu';
import { triggers } from './routes/triggers';
import { cleanupDeletedAccounts } from './core/privacy';
import { tournamentApi } from './routes/tournament';
import { closeTournaments } from './core/tournament';

const app = new Hono();
const internal = new Hono();

internal.route('/menu', menu);
internal.route('/form', forms);
internal.route('/triggers', triggers);
internal.post('/scheduler/privacy-cleanup', async (c) => {
  await cleanupDeletedAccounts();
  return c.json({ status: 'success' });
});

internal.post('/scheduler/tournament-close', async (c) => {
  await closeTournaments();
  return c.json({ status: 'success' });
});

app.route(
  '/api/journeys',
  createJourneyRoutes(telemetry, journeysEnabled, () => Boolean(context.postId))
);
app.route('/api/freekick', freeKickApi);
app.route('/api/playground', playgroundApi);
app.route('/api/tournament', tournamentApi);
app.route('/api', api);
app.route('/api/play-metrics', playMetrics);
app.route('/internal', internal);

serve({
  fetch: app.fetch,
  createServer,
  port: getServerPort(),
});
