# Bar Room Buddies

A pool scorekeeping and statistics tracker for bars and pool halls. Track matches, player stats, head-to-head records, and leaderboards.

## Features

- Venues: a home, a shop or a bar, with owners, managers, players and guests
- QR check-in: scan a venue's sign, sign in, and be on its list of who is here
- Matches: singles, doubles and scotch doubles; one game, race to, or best of
- Open table: a line of players, with four ways to decide who stays on
- Tournaments: single or double elimination, singles or doubles
- Team round robin: 8-Ball for points between two random teams
- Tables: pick the tables an event uses, and the next game goes on whichever is free
- TV screen: open `/tv` on a TV and scan its code to show brackets, tables, scores and who is next
- Everyone at a venue can follow and score the same game on their own phone
- Player stats, head-to-head records, rankings and history for each venue
- Built-in games (8-Ball, 9-Ball, 10-Ball, Straight Pool) and a venue's own
- Venue logo and color, dark and light themes

The app needs a connection. If it drops for a moment, a score that was just
entered is kept on the phone and sent again until it is saved.

## Tech Stack

- **Frontend**: Next.js 14, React 18, TypeScript
- **Styling**: Tailwind CSS
- **Database**: Supabase (PostgreSQL), shared with Pool League Manager
- **State**: React Context
- **Authentication**: Supabase Auth
- **Icons**: Lucide React

## Getting Started

### Prerequisites

- Node.js 18+
- npm or yarn
- Supabase CLI (for local development)

### Installation

1. Clone the repository:
```bash
git clone https://github.com/WillisMcG/bar-room-buddies.git
cd bar-room-buddies
```

2. Install dependencies:
```bash
npm install
```

3. Set up environment variables:
```bash
cp .env.example .env.local
```

4. Point `.env.local` at a database that has the shared tables. They are in
   `supabase/shared`, and build on Pool League Manager's own migrations.

   For Google sign-in, turn on the Google provider in the database's
   Authentication settings, and add this app's address followed by `/**` to its
   redirect URLs. The button appears once the provider is on.

5. Run the development server:
```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) to view the app.

## Project Structure

```
/src
  /app/venues       - Every venue screen; the rest is sign-in and settings
  /components
    /auth          - Google sign-in button
    /events        - Setting up, scoring and showing games
    /venues        - Venue guests, branding and QR code
    /layout        - Header, navigation, page wrapper
    /ui            - Reusable controls
  /contexts         - Signed-in account, current venue, theme
  /hooks            - Loading data, and following a live game
  /lib/venues       - Database calls, stats and brackets
/supabase/shared     - Tables and rules in the shared database, with tests
/supabase/migrations - The original database, kept for reference
```

## Available Scripts

- `npm run dev` - Start development server
- `npm run build` - Build for production
- `npm run start` - Start production server
- `npm run lint` - Run ESLint
- `npm run test` - Run the unit tests

## License

MIT
