'use client';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useMemo } from 'react';
import { AlireApp } from '../components/app-shell';
import type { Page, Params, Router } from '../components/context';
import { createApiStore } from '../lib/api-store';
import type { Store } from '../lib/store';

let store: Store | null = null;

const path = (page: Page, params?: Params) => `${page === 'overview' ? '/' : `/${page}`}${params ? `?${new URLSearchParams(params)}` : ''}`;

export function Root() {
  const pathname = usePathname();
  const search = useSearchParams();
  const next = useRouter();
  const router = useMemo<Router>(() => ({
    page: (['input', 'tracker', 'performance', 'settings'].find((p) => pathname === `/${p}`) ?? 'overview') as Page,
    params: Object.fromEntries(search.entries()),
    href: path,
    go: (page, params) => next.push(path(page, params)),
  }), [pathname, search, next]);
  store ??= createApiStore();
  return <AlireApp store={store} router={router} />;
}
