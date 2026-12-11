import { connectDatabase, disconnectDatabase } from '../config/database';
import { seedDemoData } from '../services/demoSeedService';

async function run() {
  await connectDatabase();
  const res = await seedDemoData(true);
  console.log('[SEED] Completed demo seed:', res.seeded);
  await disconnectDatabase();
}

run().catch((err) => {
  console.error('[SEED] Failed:', err);
  process.exit(1);
});
