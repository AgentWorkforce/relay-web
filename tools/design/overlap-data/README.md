# Overlap views on a local file

The Overlaps page at `/operator/busy/?gen=2&page=overlaps` has two file-backed sources in the review bar.

- **Sample** is the synthetic `sample.json`.
- **Real** asks the dev server for the file named by `OVERLAP_DATA_FILE`:

      OVERLAP_DATA_FILE=/absolute/path/overlaps.json npm run design

Never commit a real file or a screenshot of one: this repository is public. The server refuses a file that is
inside the repository, readable by anyone but you, past its `deleteBy`, or not `design-overlaps/2`
(`contract.ts`). Names, titles, repos and
files are masked on the server until you press Show names. It answers only this page, on loopback, and sends no-store.
