# Ant Command

Lead an ant colony from above: https://superinstance.dev/ant-command/

The colony runs by itself. Each day every ant walks from the nest to every crumb once and back,
choosing each step with the Ant System rule of the [ant-colony](https://github.com/SuperInstance/ant-colony)
crate (version 0.2.0, ported line for line in `aco.js`): chance ∝ trail^α × closeness^β. Each night
rain takes ρ of every trail, and each ant adds 1 ÷ (its trip length) to the paths it walked.

The player commands. Every evening the field officer reads the colony's numbers (how many different
trips, how much of the scent lies on the shortest route, whether the best trip improved) and suggests
up to three orders. Each order changes one part of the rule:

| Order | Changes |
|---|---|
| Follow the trails | α + 0.5 (at most 3) |
| Go for the closest | β + 1 (at most 6) |
| Send rain / Stop the rain | ρ × 2 (at most 0.5) / ρ ÷ 2 (at least 0.02) |
| Send scouts / Call them back | a quarter of the ants use α = 0 |
| Mark the best path / Stop marking | 2 elitist ants deposit on the best trip so far |
| Hold steady | nothing |

The camera can watch the field, ride behind any ant, or look through its eyes; the feed shows what
the followed ant is thinking, built from the numbers it actually weighed. Voice orders and the
officer's spoken report go through `workers/ant-command-api`; without it the game uses taps, typed
orders and written reports.

| File | What |
|---|---|
| `aco.js` | the crate's algorithms, ported (checked bit for bit against the Rust crate in 216 runs) |
| `meadow.js` | meadows from a seed, and the exact shortest trip (Held and Karp) |
| `command-core.js` | the colony, the orders, the officer and the ants' thoughts; no drawing |
| `view.js` | the three cameras |
| `app.js` | the screen: feed, reports, push-to-talk, controls |

## Tests

```sh
node --test ant-command/tests/core.test.js
```

8 tests: each ant's trip is the crate's construction draw for draw; a night matches Ant System
(with elitist marking when ordered) value for value; orders change the rule as the table says;
voice phrases map to the right order; the officer offers at most three orders and names only facts
from the day's report; following the officer's advice alone holds the shortest route on 25 of 30
nine-crumb meadows (median day 15).

Checked here by drawing every screen with a canvas library at phone and iPad sizes; not yet played
on a real phone or tablet, and the voice path was tested with a recorded clip, not a person speaking.
