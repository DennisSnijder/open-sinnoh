import { bySource } from '@opensinnoh/core';
import { engineSequence, type AudioHost, type Registries, type StubLog } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';

/**
 * Native field tasks address the engine's own sounds by Platinum's sequence numbers or names (contracts
 * `engineSequence`: a base maps them to its own); the existing AudioHost owns players and waits.
 */
export class FieldSound {
  constructor(readonly audio: AudioHost, private readonly reg: Registries, private readonly log: StubLog) {}
  /** A sequence by its decomp name (`SEQ_SE_PL_SYUWA3`), or undefined (logged) when the packs have none. */
  private named(name: string): Id | undefined {
    const id = engineSequence(this.reg, name);
    if (!id) this.log.stub('audio:sequence-missing', `no sequence ${name} in the packs: not played`);
    return id;
  }
  /** Sound_PlayEffect by name; `ifIdle`: unless it plays already (the Distortion World's PlaySoundIfNotActive). */
  playNamed(name: string, ifIdle = false): void {
    const id = this.named(name);
    if (id && !(ifIdle && this.audio.sePlaying(id))) this.audio.playSe(id);
  }
  /** Sound_PlayFanfare by name. */
  fanfareNamed(name: string): void {
    const id = this.named(name);
    if (id) this.audio.playFanfare(id);
  }
  stopNamed(name: string): void {
    const id = this.named(name);
    if (id) this.audio.stopSe(id);
  }
  /** Sound_PlayPokemonCry(species, 0) by the species' decomp name. */
  cry(species: string): void {
    const sp = [...this.reg.species.values()].find((s) => s.id.endsWith(`:${species}`));
    if (!sp) throw new Error(`world: no species ${species} for its cry`);
    this.audio.playCry(sp.id);
  }
  private sequence(source: number): Id | undefined {
    if (source === 0) return;
    const id = engineSequence(this.reg, source);
    if (!id) this.log.stub('audio:sequence-missing', `no sequence with sourceIndex ${source} in the packs (the engine's own sound): not played`);
    return id;
  }
  /** Sound_PlayEffect of a record's sequence number in its game (`sourceIndex`: a door's sounds, numbered in its prop's game; a HeartGold Gym's); 0 is silence. */
  playNative(source: number, ns: string): void {
    if (source === 0) return;
    const id = bySource(this.reg.sequences, source, ns)?.id;
    if (id) this.audio.playSe(id);
    else this.log.stub('audio:sequence-missing', `no sequence with sourceIndex ${source} in the packs: not played`);
  }
  stopNative(source: number, ns: string): void {
    const id = bySource(this.reg.sequences, source, ns)?.id;
    if (id) this.audio.stopSe(id);
  }
  playingNative(source: number, ns: string): boolean {
    const id = bySource(this.reg.sequences, source, ns)?.id;
    return id !== undefined && this.audio.sePlaying(id);
  }
  play(source: number): void {
    const id = this.sequence(source);
    if (id) this.audio.playSe(id);
  }
  stop(source: number): void {
    const id = this.sequence(source);
    if (id) this.audio.stopSe(id);
  }
  playing(source: number): boolean {
    const id = this.sequence(source);
    return id !== undefined && this.audio.sePlaying(id);
  }
}
