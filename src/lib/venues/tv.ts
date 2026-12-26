import { createClient } from '@/lib/supabase/client';
import { unwrap, type VenueBranding } from './api';
import type { EventDetail, Sport, Table } from './events';

export interface TvScreen {
  venue: Omit<VenueBranding, 'id'>;
  /** For checking in. Null once the venue is closed. */
  code: string | null;
  /** Null: take turns. 'tables' or an event's id: stay on that. */
  pinned: string | null;
  tables: (Table & { sport: Sport })[];
  events: EventDetail[];
}

export interface Tv {
  id: string;
  name: string;
  pinned: string | null;
}

const TOKEN_KEY = 'brb_tv';
const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

/** This TV's secret, made the first time. Only its hash is ever shown. */
export async function tvIdentity(): Promise<{ token: string; hash: string }> {
  let token = localStorage.getItem(TOKEN_KEY);
  if (!token) {
    token = hex(crypto.getRandomValues(new Uint8Array(32)));
    localStorage.setItem(TOKEN_KEY, token);
  }
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return { token, hash: hex(new Uint8Array(digest)) };
}

/** Shown on both screens, so people can see they are connecting the right TV. */
export const tvLabel = (hash: string) => hash.slice(0, 4).toUpperCase();

/** Null until a manager connects this TV. */
export const getTvScreen = (token: string) =>
  unwrap<TvScreen | null>(createClient().rpc('tv_screen', { p_token: token }));

export const connectTv = (hash: string, placeId: string, name: string) =>
  unwrap<void>(createClient().rpc('connect_tv', { p_token_hash: hash, p_place_id: placeId, p_name: name }));

/** Empty for people who may not manage them. */
export const listTvs = (placeId: string) =>
  unwrap<Tv[]>(createClient().from('place_tvs').select('id, name, pinned').eq('place_id', placeId).order('name'));

export const pinTv = (id: string, pinned: string | null) =>
  unwrap(createClient().from('place_tvs').update({ pinned }).eq('id', id).select('id').single());

export const disconnectTv = (id: string) =>
  unwrap(createClient().from('place_tvs').delete().eq('id', id).select('id').single());
