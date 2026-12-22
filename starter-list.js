// Míša's starting watchlist.
// q = what to search for, year = helps find the right one,
// hint = 'movie' or 'tv' if we know, label = how Míša wrote it.
// Titles are matched on TMDB the first time the site runs with a key.
// Wrong match? Fix it in the site with the "Wrong match?" button.

window.STARTER_LIST = [
  // TV shows
  { q: 'Miss Austen', hint: 'tv' },
  { q: 'The Patient', year: 2022, hint: 'tv' },
  { q: 'The Mentalist', year: 2008, hint: 'tv' },
  { q: 'Friday Night Dinner', hint: 'tv' },
  { q: 'Downton Abbey', hint: 'tv' },
  { q: 'The Mysterious Benedict Society', hint: 'tv' },
  { q: 'A Small Light', year: 2023, hint: 'tv' },
  { q: 'Nobody Wants This', hint: 'tv' },
  { q: 'The Four Seasons', year: 2025, hint: 'tv' },
  { q: '3 Body Problem', hint: 'tv' },
  { q: 'All Her Fault', hint: 'tv' },
  { q: 'Off Campus', hint: 'tv' },
  { q: 'The Secret Lives of Mormon Wives', hint: 'tv', label: 'SLOMW OC' },
  { q: 'Eternally Yours', year: 2026, hint: 'tv' },
  { q: 'We Were Liars', hint: 'tv' },
  { q: 'Life After Life', year: 2022, hint: 'tv' },

  // Movies
  { q: 'One Night Only', year: 2026, hint: 'movie' },
  { q: 'The Love Hypothesis', year: 2026, hint: 'movie' },
  { q: 'Anniversary', year: 2025, hint: 'movie' },
  { q: '1984', year: 1984, hint: 'movie' },
  { q: 'The Godfather', year: 1972, hint: 'movie' },
  { q: 'Obsession', year: 2025, hint: 'movie' },
  { q: 'How to Make a Killing', year: 2026, hint: 'movie' },
  { q: 'The Cuckoo', year: 2002, hint: 'movie' },
  { q: 'Roommates', year: 2026, hint: 'movie' },
  { q: 'The Girlfriend', year: 2025, label: 'The girlfriend' },
  { q: 'Skyking', year: 2026, hint: 'movie' },
  { q: 'Tomb Raider', year: 2018, hint: 'movie' },
  { q: 'Finding Emily', year: 2026, hint: 'movie' },
  { q: 'Damsel', year: 2024, hint: 'movie' },
  { q: 'The Social Reckoning', year: 2026, hint: 'movie' },
  { q: 'Kara', year: 2023, label: 'Kara the escape 2023' },
  { q: 'Sunny Dancer', year: 2026, hint: 'movie' },
  { q: 'Say Nothing', year: 2024 },
  { q: 'Thirteen Lives', hint: 'movie' },
  { q: 'Marriage Story', year: 2019, hint: 'movie' },
  { q: 'The Invite', year: 2026, hint: 'movie' },
  { q: 'Together', year: 2025, hint: 'movie' },
  { q: 'Die My Love', year: 2025, hint: 'movie' },
  { q: 'The Roses', year: 2025, hint: 'movie' },
  { q: 'Kramer vs. Kramer', year: 1979, hint: 'movie' },
  { q: 'Anatomy of a Fall', year: 2023, hint: 'movie' },
  { q: 'Revolutionary Road', year: 2008, hint: 'movie' },
  { q: 'The Hunger Games', year: 2012, hint: 'movie' },
  { q: 'The Matrix', year: 1999, hint: 'movie' },
  { q: 'All for Christmas', year: 2026, label: 'All for Christmas 2026 (Whitney)' },
  { q: 'Conclave', year: 2024, hint: 'movie' },
  { q: 'Focker-in-Law', year: 2026, hint: 'movie' },
  { q: 'Uptown Girls', year: 2003, hint: 'movie' },
  { q: 'While You Were Sleeping', year: 1995, hint: 'movie' },

  // Czech
  { q: 'Samotáři', year: 2000, hint: 'movie', czech: true },
  { q: 'Vlastníci', year: 2019, hint: 'movie', czech: true },
  { q: 'Pelíšky', year: 1999, hint: 'movie', czech: true },
  { q: 'Rebelové', year: 2001, hint: 'movie', czech: true }
];
