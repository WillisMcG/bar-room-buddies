# Shared database

Changes for the database Bar Room Buddies shares with Pool League Manager.
They are kept apart from `supabase/migrations`, which belongs to the original
Bar Room Buddies database and must not receive them.

In the database a venue is a `place`, because Pool League Manager already has a
`venues` table (each league's address list). The apps always say "venue".

Run the tests against a local copy of the shared database, never the live one:

    for t in supabase/shared/tests/*.test.sql; do
      psql "$LOCAL_DB_URL" -v ON_ERROR_STOP=1 -f "$t"
    done

The tests roll back everything they create.
