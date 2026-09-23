# Challenge object progress

Challenge Timer (3804), Challenge Start Flag (3806) and Challenge End Flag
(3808) now have their exact v5.55 tile framing, safe placement, save
normalization and reload support. They remain substituted in the imported saves
until the gameplay adapter is complete.

The pinned native client maps catalogue type 85 to TileExtra discriminator 45.
Its network record is a u16-length ID string followed by four u32 fields. Type
86 maps both flags to discriminator 33 and the same u16-length ID-string codec
used by Country Flag. Default records contain an empty ID and zero timer fields.
Tests pin the constructor and codec jump-table targets against the exact client
hash and assert complete tile bytes.

The [Challenge Timer reference](https://growtopia.fandom.com/wiki/Challenge_Timer)
describes the required loop: a Supporter inspects/starts a configured timer,
teleports to its linked start flag, reaches the linked end flag before the
deadline, receives one stocked prize and returns to the timer. Timeout also
returns the player. The owner can set the time and stock prizes.

Nonzero meanings and server presentation for the timer's four wire fields still
need a native capture. They are therefore retained as bounded opaque values
instead of being given speculative meanings. The next adapter checkpoint must
add owner-only configuration, transactional prize deposits/withdrawals and
awards, Supporter admission, unique flag linking, teleport/death/timeout rules,
multiplayer state, and native countdown/feedback packets. Only after those
tests pass should the four Start Flags, four End Flags and four Timers be
restored in the preset saves. GUI and audio playback remain paused.
