/** @type {import('next').NextConfig} */
const nextConfig = {
  // Pages from before venues, which people may have bookmarked
  redirects: async () =>
    ['play', 'match', 'matches', 'session', 'tournament', 'players', 'leaderboard', 'game-types', 'venue'].map((path) => ({
      source: `/${path}/:rest*`,
      destination: '/',
      permanent: false,
    })),
};

module.exports = nextConfig;
