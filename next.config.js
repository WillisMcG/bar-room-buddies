const { NEW_SITE } = require('./src/new-site');

const to = (source, destination) => ({ source, destination: NEW_SITE + destination, permanent: false });

/** @type {import('next').NextConfig} */
module.exports = {
  // Printed QR codes, bookmarks and home screen icons keep working.
  // A TV first picks up its connection on this address, so /tv is a page here.
  redirects: async () => [
    to('/', '/play'),
    to('/settings', '/play/settings'),
    to('/:page(play|match|matches|session|tournament|players|leaderboard|game-types|venue)/:rest*', '/play'),
    to('/:path((?!tv$|tv/version$|_next/).*)', '/:path'),
  ],
};
