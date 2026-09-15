# Wrench profile personalization

Self-Wrench now offers Personalize Wrench Menu. Local account age and the home
world are hidden from other players by default. The page supports Preview,
Save Changes and Discard Changes. Preview displays the draft without saving it;
Back retains that draft for editing. Closing or discarding leaves saved settings
unchanged. Home sharing can be edited when a home exists. Removing a home hides
it from inspection while retaining the sharing preference for a later home.

Each local profile stores strict `profile-sharing.json` settings alongside its
other saves. Atomic writes finish before the server acknowledges saving. Corrupt
settings reject login; a failed write stops the server and preserves the previous
complete record. Dialog tokens expire after submission, travel, disconnect or a
new Wrench action. Invalid checkbox values and forged tokens cannot save changes.

Other-player Wrench displays only enabled fields. Its home visit uses ordinary
world entry. The server checks that the inspected player is still present, still
shares their home, and still has the home offered in the menu. Account age is
explicitly local; legacy profiles with no creation timestamp display Unknown.
Preview contains informational fields with Back and Close, without live trade,
friend, message or home-visit actions.

The pinned GTPS3 reference defines both defaults as false in
[Player.h](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/Player.h#L255),
defines the personalization page in
[World.h](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L1597),
and adds selected age/home fields to other-player Wrench in
[Source.cpp](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/Source.cpp#L3758).
World.h lines 2551–2552 persist the preferences. The reference's page advertises
preview/save/discard, but its submission implementation has not been located;
the local draft and validation handling implements those advertised behaviors.
Original-client rendering remains unverified.

Three unit tests cover storage isolation and failures, draft/save/discard and
invalid/stale requests, and conditional public fields. The native
`--profile-sharing-only` group verifies two clients, hidden defaults, unsaved
preview, save/discard, home-visit privacy rechecks, restart persistence,
failed-save preservation and corrupt-profile login rejection. All 975 unit tests
and that focused native group passed. No GUI was launched and no audio played.
