import { createClient } from '@/lib/supabase/client';

/** Where this device keeps the venue it last opened. */
export const CURRENT_VENUE_KEY = 'brb_current_venue';

export type VenueRole = 'owner' | 'manager' | 'player';
export type VenueKind = 'private' | 'business';

export interface Venue {
  id: string;
  name: string;
  kind: VenueKind;
  leaderboard_visibility: 'members' | 'public';
  accent_color: string | null;
  /** The image itself, as a data URL. */
  logo_url: string | null;
  closed_at: string | null;
}

export interface VenueMember {
  profile_id: string;
  name: string;
  role: VenueRole;
  status: 'active' | 'left' | 'removed';
}

export interface VenueGuest {
  id: string;
  name: string;
  linked_profile_id: string | null;
}

export interface VenueDetails {
  venue: Venue;
  role: VenueRole;
  code: string | null;
  members: VenueMember[];
  guests: VenueGuest[];
  /** Profile ids of the members checked in now. */
  here: string[];
}

const VENUE_COLUMNS = 'id, name, kind, leaderboard_visibility, accent_color, logo_url, closed_at';

type Result<T> = { data: T | null; error: { code?: string; message: string } | null };

/** The request never got an answer, so it is worth sending again. */
export class ConnectionError extends Error {}

/** Returns the data, or throws an error whose message can be shown to people. */
export async function unwrap<T>(request: PromiseLike<Result<T>>): Promise<T> {
  const { data, error } = await request;
  if (!error) return data as T;
  // P0001: raised on purpose by our own functions, in plain words
  if (error.code === 'P0001') throw new Error(error.message);
  console.error('Venue request failed:', error);
  // 23503: something else still refers to the row
  if (error.code === '23503') throw new Error('This has been used in games, so it cannot be deleted.');
  if (error.code === '23505') throw new Error('That already exists.');
  if (!error.code) throw new ConnectionError('That did not work. Check your connection and try again.');
  throw new Error('Something went wrong. Please try again.');
}

export async function listVenues(profileId: string): Promise<{ venue: Venue; role: VenueRole }[]> {
  const rows = await unwrap(
    createClient()
      .from('place_members')
      .select(`role, place:places(${VENUE_COLUMNS})`)
      .eq('profile_id', profileId)
      .eq('status', 'active')
  );
  return (rows as unknown as { role: VenueRole; place: Venue }[])
    .map(({ role, place }) => ({ role, venue: place }))
    .sort((a, b) => a.venue.name.localeCompare(b.venue.name));
}

export type VenueBranding = Pick<Venue, 'id' | 'name' | 'accent_color' | 'logo_url'>;

/** Null when the person is not a member. */
export const getVenueBranding = (id: string) =>
  unwrap<VenueBranding | null>(
    createClient().from('places').select('id, name, accent_color, logo_url').eq('id', id).maybeSingle()
  );

/** Everyone who can be picked for a game. A guest linked to a member appears only as that member. */
export function peopleIn({ members, guests, here }: Pick<VenueDetails, 'members' | 'guests' | 'here'>) {
  const active = members.filter((m) => m.status === 'active');
  const ids = new Set(active.map((m) => m.profile_id));
  return [
    ...active.map((m) => ({ kind: 'member' as const, id: m.profile_id, name: m.name, here: here.includes(m.profile_id) })),
    ...guests
      .filter((g) => !g.linked_profile_id || !ids.has(g.linked_profile_id))
      .map((g) => ({ kind: 'guest' as const, id: g.id, name: g.name, here: false })),
  ].sort((a, b) => a.name.localeCompare(b.name));
}

/** Null when the venue does not exist or the person is not a member. */
export async function getVenue(id: string): Promise<VenueDetails | null> {
  const supabase = createClient();
  const role = await unwrap<VenueRole | null>(supabase.rpc('place_role', { p_place_id: id }));
  if (!role) return null;

  const [venue, members, guests, code, here] = await Promise.all([
    unwrap<Venue>(supabase.from('places').select(VENUE_COLUMNS).eq('id', id).single()),
    unwrap<VenueMember[]>(supabase.rpc('place_roster', { p_place_id: id })),
    unwrap<VenueGuest[]>(
      supabase.from('place_guests').select('id, name, linked_profile_id').eq('place_id', id).order('name')
    ),
    // Players get no row here
    unwrap<{ code: string } | null>(
      supabase.from('place_codes').select('code').eq('place_id', id).maybeSingle()
    ),
    unwrap<{ profile_id: string }[]>(supabase.from('check_ins').select('profile_id').eq('place_id', id)),
  ]);
  return { venue, role, members, guests, code: code?.code ?? null, here: here.map((c) => c.profile_id) };
}

export const createVenue = (name: string, kind: VenueKind) =>
  unwrap<string>(createClient().rpc('create_place', { p_name: name, p_kind: kind }));

/** Easier to read out and type. */
export const formatCode = (code: string) => `${code.slice(0, 5)} ${code.slice(5)}`;

/** Joins if needed, and checks in. Safe to repeat. */
export async function joinVenue(code: string): Promise<string> {
  const id = await unwrap<string>(createClient().rpc('join_place', { p_code: code.replace(/[\s-]/g, '') }));
  await checkIn(id);
  return id;
}

export const checkIn = (id: string) => unwrap<void>(createClient().rpc('check_in', { p_place_id: id }));

export const checkOut = (id: string) => unwrap<void>(createClient().rpc('check_out', { p_place_id: id }));

/** What a scanned code may show before signing in. Null when the code does not work. */
export const getVenueForCode = (code: string) =>
  unwrap<Omit<VenueBranding, 'id'> | null>(createClient().rpc('place_for_code', { p_code: code }));

export const resetVenueCode = (id: string) =>
  unwrap<string>(createClient().rpc('reset_place_code', { p_place_id: id }));

export const setMemberRole = (id: string, profileId: string, role: VenueRole) =>
  unwrap<void>(createClient().rpc('set_place_role', { p_place_id: id, p_profile_id: profileId, p_role: role }));

/** Removes a member, or leaves when it is yourself. */
export const removeMember = (id: string, profileId: string) =>
  unwrap<void>(createClient().rpc('remove_place_member', { p_place_id: id, p_profile_id: profileId }));

export const allowMember = (id: string, profileId: string) =>
  unwrap<void>(createClient().rpc('allow_place_member', { p_place_id: id, p_profile_id: profileId }));

export const closeVenue = (id: string) =>
  unwrap<void>(createClient().rpc('close_place', { p_place_id: id }));

export const updateVenue = (
  id: string,
  changes: Partial<Pick<Venue, 'name' | 'leaderboard_visibility' | 'accent_color' | 'logo_url'>>
) => unwrap(createClient().from('places').update(changes).eq('id', id).select('id').single());

export const addGuest = (id: string, name: string) =>
  unwrap<{ id: string }>(createClient().from('place_guests').insert({ place_id: id, name }).select('id').single());

export const renameGuest = (guestId: string, name: string) =>
  unwrap(createClient().from('place_guests').update({ name }).eq('id', guestId).select('id').single());

export const deleteGuest = (guestId: string) =>
  unwrap(createClient().from('place_guests').delete().eq('id', guestId).select('id').single());

export const linkGuest = (guestId: string, profileId: string | null) =>
  unwrap<void>(createClient().rpc('link_place_guest', { p_guest_id: guestId, p_profile_id: profileId }));
