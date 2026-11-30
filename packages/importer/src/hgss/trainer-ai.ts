/**
 * HeartGold's trainer AI (`heartgold:TRAINER_AI`): the script and the three helper tables from its `trainer_ai`
 * overlay (10). They are Platinum's byte for byte (the SHA-1s are Platinum's pins), so Platinum's reader builds the
 * record, with HeartGold's names for the effect orders; only the item-use routine differs (`AiScript.itemAi`).
 */
import type { AiScript } from '@opensinnoh/contracts';
import { sha1Hex, type NitroFs } from '@opensinnoh/nds';
import { readTrainerAi, type TrainerAiNames } from '../trainer-ai.ts';

const OVERLAY = 10;
/** RAM addresses in the trainer_ai overlay (measured on HeartGold US 1.0). */
const TABLES = {
  /** gTrainerAITable: the 32 flag entries, then the bytecode (10,607 words). */
  script: { at: 0x02220aac, size: 10607 * 4, sha1: '981183191070373d80362e94c09f8456f7f4f793' },
  /** sWeightToPower: {weight limit, power} rows, 0xFFFF end. */
  weightToPower: { at: 0x0222b068, size: 6 * 4, sha1: '553b95d575fcc69a758f22f2ba4d4332e5939595' },
  /** sAltPowerMoveEffects, 0xFFFF end. */
  altPowerEffects: { at: 0x0222b080, size: 12 * 2, sha1: '5e4992e0125cb85fb014522edea153ba9ac10550' },
  /** sNoDamageCalcMoveEffects, 0xFFFF end. */
  noDamageCalcEffects: { at: 0x0222b098, size: 14 * 2, sha1: '44b093682184425b247b780acfc73c0bf5e7c06b' },
} as const;

export async function readHgssTrainerAi(fs: NitroFs, names: TrainerAiNames & { ns: string }): Promise<AiScript> {
  const ov = fs.overlays().find((o) => o.id === OVERLAY);
  if (!ov) throw new Error(`no overlay ${OVERLAY}`);
  const code = fs.overlayCode(OVERLAY);
  const table = async (key: keyof typeof TABLES): Promise<Uint8Array> => {
    const t = TABLES[key];
    const bytes = code.subarray(t.at - ov.ramAddress, t.at - ov.ramAddress + t.size);
    const got = await sha1Hex(bytes);
    if (got !== t.sha1) throw new Error(`ROM table trainer AI ${key} has SHA1 ${got}, expected ${t.sha1}`);
    return bytes;
  };
  return readTrainerAi(
    { script: await table('script'), noDamageCalcEffects: await table('noDamageCalcEffects'), altPowerEffects: await table('altPowerEffects'), weightToPower: await table('weightToPower') },
    names,
    names.ns,
    { itemAi: 'heartgold' },
  );
}
