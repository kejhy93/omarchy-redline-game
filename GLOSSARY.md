# Redline

An idle game about growing a one-piston engine: power earns dollars, dollars buy parts, and heat holds it all back.

## Language

**Engine**:
The running machine: its RPM, gears, boost, coolant and power. It knows nothing of money.
_Avoid_: Motor, simulation (that is the whole game stepping)

**Part**:
Something the player buys and fits to the engine, at a level. The fitted parts decide what the engine can do.
_Avoid_: Upgrade, item

**Engine event**:
Something that happens to the engine at one moment: it catches, shifts, vents boost or flutters.

**Feel**:
Engine behaviour that is seen and heard but never changes what the engine earns, such as idle hunting, the flare on starting, or bouncing off the limiter.

**Hot line**:
The coolant temperature where the ECU starts cutting RPM.
_Avoid_: Overheat threshold

**ECU cut**:
The share of RPM the ECU takes away above the hot line.
_Avoid_: Throttling (that is the player's pedal)
