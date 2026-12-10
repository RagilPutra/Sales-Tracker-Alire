import type { Change } from './input';
import type { AuditEntry, Dataset, Profile, Role, Settings, Slot, TargetPlan } from './types';

export type ImportMode = 'skip' | 'fill' | 'overwrite';
export interface ImportPayloadRow { date: string; closing: number | null; cp1: number | null; cp2: number | null; cp3: number | null }
export interface ImportResult { inserted: number; updated: number; skipped: number }
export interface NewUser { fullName: string; username: string; password: string; role: Role }
export type Connection = 'connecting' | 'connected' | 'disconnected';

/** Everything the UI needs from the backend. */
export interface Store {
  /** Set by hosts that cannot start file downloads (the sandboxed preview). */
  downloadsBlocked?: boolean;
  currentUser(): Promise<Profile | null>;
  signIn(username: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  load(): Promise<Dataset>;
  saveCheckpoints(date: string, changes: Change[], reason: string | null): Promise<void>;
  deleteCheckpoint(date: string, slot: Slot, reason: string): Promise<void>;
  /** An empty note removes it. `expected` is the note the user was editing (null = none). */
  saveNote(date: string, note: string, expected: string | null): Promise<void>;
  importRows(year: number, rows: ImportPayloadRow[], mode: ImportMode, reason: string | null, filename: string): Promise<ImportResult>;
  saveTargetPlan(plan: TargetPlan, confirmIncomplete: boolean): Promise<void>;
  saveSetting<K extends keyof Settings>(key: K, value: Settings[K]): Promise<void>;
  listAudit(page: number, entityType: string | null): Promise<AuditEntry[]>;
  createUser(user: NewUser): Promise<void>;
  updateUser(profile: Profile): Promise<void>;
  /** Master only: sets a new password for any account. */
  setPassword(userId: string, password: string): Promise<void>;
  subscribe(onChange: () => void, onStatus: (s: Connection) => void): () => void;
}

export const AUDIT_PAGE_SIZE = 50;
