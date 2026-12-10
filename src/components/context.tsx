'use client';
import { createContext, useContext } from 'react';
import type { Context } from '../lib/metrics';
import type { Connection, Store } from '../lib/store';
import type { Dataset, Profile } from '../lib/types';

export type Page = 'overview' | 'input' | 'tracker' | 'performance' | 'settings';
export type Params = Record<string, string>;

export interface Router {
  page: Page;
  params: Params;
  href(page: Page, params?: Params): string;
  go(page: Page, params?: Params): void;
}

export interface AppState extends Router {
  data: Dataset;
  metrics: Context;
  me: Profile;
  /** Master or Admin: may enter and correct sales. */
  canEdit: boolean;
  /** Master only: Settings, import, targets, users, change log. */
  isMaster: boolean;
  store: Store;
  today: string;
  connection: Connection;
  refresh(): Promise<void>;
  userName(id: string | null | undefined): string;
}

export const AppContext = createContext<AppState | null>(null);

export function useApp(): AppState {
  const app = useContext(AppContext);
  if (!app) throw new Error('AppContext belum tersedia');
  return app;
}
