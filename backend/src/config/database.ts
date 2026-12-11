import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { env } from './env';

let memoryServer: MongoMemoryServer | null = null;
let connectedMode: 'ATLAS_OR_URI' | 'IN_MEMORY_DEV' | 'DISCONNECTED' = 'DISCONNECTED';

export function getDatabaseMode() {
  return connectedMode;
}

export async function connectDatabase(): Promise<void> {
  if (mongoose.connection.readyState === 1) {
    return;
  }

  mongoose.set('strictQuery', true);

  if (!env.useInMemoryDb) {
    try {
      await mongoose.connect(env.mongodbUri, {
        serverSelectionTimeoutMS: 5000,
      });
      connectedMode = 'ATLAS_OR_URI';
      console.log('[DB] Connected to MongoDB via MONGODB_URI');
      return;
    } catch (err) {
      if (env.nodeEnv === 'production') {
        throw err;
      }
      console.warn('[DB] Could not connect to MONGODB_URI; falling back to in-memory MongoDB for local development.');
    }
  }

  memoryServer = await MongoMemoryServer.create();
  const uri = memoryServer.getUri('draincast_ai');
  await mongoose.connect(uri);
  connectedMode = 'IN_MEMORY_DEV';
  console.log('[DB] Connected to local MongoDB Memory Server (development/test runtime)');
}

export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  if (memoryServer) {
    await memoryServer.stop();
    memoryServer = null;
  }
  connectedMode = 'DISCONNECTED';
}
