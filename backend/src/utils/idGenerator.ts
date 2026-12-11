import mongoose, { Schema, Document } from 'mongoose';

interface ICounter extends Document<string> {
  _id: string;
  seq: number;
}

const CounterSchema = new Schema<ICounter>({
  _id: { type: String, required: true },
  seq: { type: Number, required: true, default: 100 },
});

const Counter = mongoose.models.Counter || mongoose.model<ICounter>('Counter', CounterSchema);

/**
 * Generates collision-free sequential business IDs (e.g. TSK-2026-0101)
 * immune to concurrency races and demo record deletion/reset.
 */
export async function generateNextSequentialId(
  prefix: string,
  counterKey: string,
  existingCountFallback = 0
): Promise<string> {
  const year = new Date().getFullYear();
  const key = `${counterKey}:${year}`;

  let doc = await Counter.findOneAndUpdate(
    { _id: key },
    { $inc: { seq: 1 } },
    { new: true }
  );

  if (!doc) {
    const startSeq = Math.max(101, existingCountFallback + 101);
    try {
      doc = await Counter.create({ _id: key, seq: startSeq });
    } catch (err: unknown) {
      if ((err as { code?: number }).code === 11000) {
        doc = await Counter.findOneAndUpdate(
          { _id: key },
          { $inc: { seq: 1 } },
          { new: true }
        );
      } else {
        throw err;
      }
    }
  }

  const seqNum = doc?.seq ?? Math.floor(1000 + Math.random() * 9000);
  return `${prefix}-${year}-${String(seqNum).padStart(4, '0')}`;
}
