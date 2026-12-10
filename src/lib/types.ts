/** 1 = lunch (13:00), 2 = evening (18:00), 3 = closing (21:00). Labels come from settings. */
export type Slot = 1 | 2 | 3;
export const SLOTS: readonly Slot[] = [1, 2, 3];

export interface Checkpoint {
  value: number;
  recordedAt: string;
  updatedAt: string;
  createdBy: string | null;
  updatedBy: string | null;
  decreaseReason: string | null;
}

export interface DayRecord {
  date: string; // YYYY-MM-DD (business date, Asia/Jakarta)
  closing: number | null; // null = missing. Never use 0 for missing.
  checkpoints: Partial<Record<Slot, Checkpoint>>;
  source: 'manual' | 'import';
  updatedAt: string;
  updatedBy: string | null;
}

export type Records = Map<string, DayRecord>;

export interface Settings {
  businessName: string;
  currency: 'IDR';
  timezone: string;
  netSalesDefinition: string;
  checkpointTimes: [string, string, string];
  weekendDays: number[]; // 0 = Sunday
  minSegmentSamples: number;
  minOverallSamples: number;
  nearTargetPct: number; // yellow threshold
  defaultGrowthPct: number;
  businessYear: number;
}

export const DEFAULT_SETTINGS: Settings = {
  businessName: 'Alire',
  currency: 'IDR',
  timezone: 'Asia/Jakarta',
  netSalesDefinition:
    'Net Sales setelah diskon, sesuai laporan penjualan POS Alire. Gunakan kolom yang sama untuk data historis dan input harian.',
  checkpointTimes: ['13:00', '18:00', '21:00'],
  weekendDays: [0, 6],
  minSegmentSamples: 20,
  minOverallSamples: 30,
  nearTargetPct: 85,
  defaultGrowthPct: 15,
  businessYear: 2027,
};

export type AllocationMethod = 'same_date' | 'weekday_aligned';
export type BaselineMethod = 'recorded_only' | 'include_estimates';
export type WeightSource =
  | 'historical'
  | 'fallback_month_weekday'
  | 'fallback_year_weekday'
  | 'fallback_year_average';

export interface TargetDay {
  date: string;
  mappedDate: string | null;
  monthTarget: number;
  dailyTarget: number;
  weightValue: number; // rupiah value used as the allocation weight
  weight: number; // share of the month, 0..1
  source: WeightSource;
}

export interface TargetPlan {
  year: number;
  baselineYear: number;
  growthPct: number;
  allocationMethod: AllocationMethod;
  baselineMethod: BaselineMethod;
  baselineTotal: number;
  recordedTotal: number;
  annualTarget: number;
  months: number[]; // 12 monthly targets
  monthBaselines: number[]; // 12 baseline values used as month weights
  baselineIncomplete: boolean;
  missingDays: number;
  generatedAt: string;
  confirmedBy: string | null;
  days: TargetDay[];
}

export type Role = 'master' | 'admin' | 'viewer';
export const ROLE_LABEL: Record<Role, string> = { master: 'Master', admin: 'Admin', viewer: 'Viewer' };

export interface Profile {
  id: string;
  fullName: string;
  /** Typed at login (lowercase). */
  username: string;
  role: Role;
  isActive: boolean;
  createdAt: string;
}

export interface AuditEntry {
  id: number;
  userId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  previousValue: Record<string, unknown> | null;
  newValue: Record<string, unknown> | null;
  reason: string | null;
  createdAt: string;
}

/** Free-text remark about a business day, e.g. a buffet or heavy rain. */
export interface DayNote {
  text: string;
  updatedAt: string;
  updatedBy: string | null;
}

export const NOTE_MAX = 300;

export interface Dataset {
  records: Records;
  notes: Map<string, DayNote>;
  plans: TargetPlan[];
  settings: Settings;
  profiles: Profile[];
}
