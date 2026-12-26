import { expect, it } from 'vitest';
import { playersOf, type EventDetail } from './events';

const event = (kind: string) => ({
  kind,
  entries: [
    { entry: 1, name: 'The Sharks', players: [{ name: 'Will' }, { name: 'Gus' }] },
    { entry: 2, name: 'Dee & Moe', players: [{ name: 'Dee' }, { name: 'Moe' }] },
    { entry: 3, name: 'Zed', players: [{ name: 'Zed' }] },
  ],
}) as unknown as EventDetail;

it('says who is on a team only when its name does not', () => {
  expect([1, 2, 3, 4, null].map((entry) => playersOf(event('open_table'), entry))).toEqual(['Will & Gus', null, null, null, null]);
  expect(playersOf(event('team_round_robin'), 1)).toBeNull();
});
