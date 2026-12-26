# Redline

An idle game about growing a one-piston engine: power earns dollars, dollars buy parts, and heat holds it all back.

## Language

**Engine**:
The running machine: its RPM, gears, boost, coolant and power. It knows nothing of money.
_Avoid_: Motor, simulation (that is the whole game stepping)

**Part**:
Something the player buys and fits to the engine, at a level. The fitted parts decide what the engine can do.
_Avoid_: Upgrade, item

**Bank**:
One row of cylinders. Up to eight make a single bank; more are a V of two, the even-numbered cylinders in the far one.

**Effect**:
What one level of a part changes, as a number the player is told: +6% torque, -4% heat.

**Milestone**:
A level at which a part takes a one-time step: its whole torque factor doubles, or its cooling factor grows by a quarter. It goes by the level fitted now, so it is lost while the part is below it. A run begun before there were milestones has none until it is rebuilt.
_Avoid_: Tier, breakpoint, upgrade

**Offer**:
What the shop says about one part right now: whether it can be bought, its price, and what buying now would do.
_Avoid_: Row (that is how the shop shows it)

**Buy step**:
How many levels one press asks for: ×1, ×10, ×100 or Max. The choice is made on a switch that comes with the first rebuild.
_Avoid_: Multiplier, mode

**Batch**:
The levels one press buys at once: as many of the buy step as the money and the part's maximum allow.
_Avoid_: Bundle, stack (velocity stacks are a part)

**Next in line**:
The locked parts the shop shows: in each group the first two that buying what is open now would unlock. The rest, and excluded parts, have no row.

**Engine event**:
Something that happens to the engine at one moment: it catches, shifts, vents boost or flutters.

**Condition**:
The shape the engine is in at a given moment, such as cold, boiling or knocking. What you see and what you hear both come from it.
_Avoid_: State, status

**Fault**:
Something that goes wrong when the build strains the engine, such as misfiring, and takes a share of the torque while it lasts. It never builds up, and it is what a part that fixes it eases.
_Avoid_: Problem, wear, damage

**Feel**:
Engine behaviour that is seen and heard but never changes what the engine earns, such as idle hunting, the flare on starting, or bouncing off the limiter.

**REV**:
Asking the engine for revs: holding the pedal (the REV button, Space or the mouse), or the REV toggle.
_Avoid_: Throttle (that is how far the pedal has got, after its lag)

**REV toggle**:
One press keeps REV on for 20 seconds (longer with its perk), past the hot line too; another press switches it off.
_Avoid_: Latch, auto-clicker

**REV bonus**:
What multiplies income while REV is on and the coolant is not past the hot line.
_Avoid_: Boost (that is the turbo's or supercharger's)

**Idle cap**:
Idle can never go above half the redline, so there is always somewhere to rev to.

**Income**:
The dollars the engine's power brings in each second, raised by the gear it is in, by the REV bonus and by know-how.
_Avoid_: Earned (that is the run's total so far)

**Idle income**:
The income the engine settles at when left alone: neutral, warmed up, at whatever RPM the ECU leaves it. It follows from the parts alone.
_Avoid_: Passive income

**Away**:
The time the game is hidden, closed or the computer asleep, even if it was paused before. A pause or a title screen left on show is not away.
_Avoid_: Offline, AFK

**Away pay**:
The share of idle income paid for time away, up to a number of hours. Both are perks, and without the first there is none.
_Avoid_: Offline earnings

**Payback time**:
How long the gain in idle income from a purchase, one level or a batch, takes to pay back its price. A gain that leaves the engine past the hot line has none.
_Avoid_: ETA (that is the wait for a rebuild), ROI

**Hot line**:
The coolant temperature where the ECU starts cutting RPM and the engine starts to wear.
_Avoid_: Overheat threshold

**ECU cut**:
The share of RPM the ECU takes away above the hot line.
_Avoid_: Throttling (that is the player's pedal)

**Wear**:
The lasting harm from running past the hot line, from 0 to 100%. It never heals by itself.
_Avoid_: Damage, health

**Explosion**:
What happens at 100% wear: every part loses a level, except the last cylinder, and the engine is dead until it is repaired.

**Repair**:
Paying a share of the money at hand to take all the wear away.
_Avoid_: Fix (that is what a part does to a fault), rebuild

**Run**:
One engine's life, from a single piston until it is rebuilt: its money, its fitted parts, its wear, the faults it has had and what it has earned.
_Avoid_: Round, game, session

**Earned**:
All the dollars a run has made, whatever was spent. It decides what a rebuild is worth, and it is the score.
_Avoid_: Money (that is what is left to spend)

**Rebuild**:
Trading the current run for know-how and starting a new one.
_Avoid_: Prestige, reset

**Know-how**:
What rebuilding gives, and what perks cost. Only unspent know-how raises income, and it carries over to every later run.
_Avoid_: Prestige points, skill points

**Workshop**:
The panel where know-how is spent on perks. It opens at any time.
_Avoid_: Shop (that is where parts are bought with money)

**Perk**:
A lasting improvement bought with know-how, at a level. It applies to every run until everything is scrapped, and it can't be sold back.
_Avoid_: Upgrade, part (those are bought with money and belong to a run)

**Crew chief**:
The workshop's three perks that act while the game runs: auto-repair, auto-cooling and auto-buy, each with its own switch. It does nothing for a blown engine.
_Avoid_: Autopilot, bot

**Best**:
The most ever earned in one run.

**Guide**:
The line saying what to do next, with a warning under it while the engine is hot. It lasts until the first rebuild, and a switch in Settings turns it off or on.
_Avoid_: Tutorial, hint

**Save code**:
The run, know-how, perks, crew settings and Best as one piece of text, copied or kept in a file, to back a save up or move it to another browser. Importing one replaces them all, and pays nothing for the time since it was made; the settings in Settings are not in it.
_Avoid_: Backup (the game keeps none), export file

**Seeded game**:
A game started with a fixed seed, to replay the same one. It starts from nothing and never touches the player's save.
