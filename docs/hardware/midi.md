# MIDI controller: connection, learning and mapping

Hardware sheet for milestone M7b (CA-10). It applies to any USB turntable, mixer or instrument that speaks MIDI: each controller has its own JSON mapping, learnt with `rro-cli midi-learn` and then corrected by hand if needed.

The controller becomes an **Input Device** like the keyboard or the Wii turntable: it produces Turntable States (buttons, Crossfader, Platter Speed, effects dial). The engine does not see the difference.

## What the controller must send

| Control | Expected MIDI message |
|---|---|
| Green, Red, Blue, Euphoria, +, − buttons | **Note On** on press, Note Off (or Note On with velocity 0) on release |
| Crossfader | **Absolute CC**, from 0 (fully left) to 127 (fully right) |
| Jog (turntable) | **Relative CC**: each message gives a signed number of steps |
| Effects dial | **Absolute CC**, from 0 to 127 |

A button that sends a CC instead of a note is not supported: most controllers let you choose in their editing software. Each control is optional, but at least one is needed.

## 1. Connect the controller and find its port

1. Connect the controller over USB. Windows installs it as a USB audio device (generic driver), unless it asks for its manufacturer's driver.
2. **Close any software that uses it** (DJ software, DAW, manufacturer's editor): on Windows, a MIDI port can only be opened by one application at a time.
3. List the input ports:

   ```
   cargo run -p rro-cli -- midi-list
   ```

   Each line is the name of a port, for example `DJ Control Mix`. With no line at all, the message `aucun port d'entrée MIDI` is shown: check the cable and the Device Manager.

Wherever a port is asked for (`--port`, `--midi`), you can give its exact name, or part of the name if it matches only one port, ignoring case (`--port mix`). An unknown name gives the list of available ports.

## 2. Start learning

```
cargo run -p rro-cli -- midi-learn --port "DJ Control Mix" -o mixette.json
```

The wizard asks for each control in turn, in this order:

1. the **Green**, **Red**, **Blue**, **Euphoria**, **+** and **−** buttons: press the requested button once;
2. the **Crossfader**: move it;
3. the **jog**: make **one full turn clockwise**, then let go;
4. the **effects dial**: turn it.

For each control, it keeps the first message received (`→ note 36, canal 1`). It ignores releases and messages already bound to a previous control: a Crossfader that is still moving while the jog is being asked for does not replace it.

- **Missing control**: touch nothing. With no message for 10 s, the control is skipped (`--attente <s>` changes this delay).
- **Jog**: the turn ends after 1 s without a message. The wizard deduces three things from it:
  - the **encoding**: values close to 0 or 127 give `twos_complement`, values close to 64 give `offset_64`;
  - the **direction**: if the clockwise turn counts negative steps, `inverted` becomes `true`;
  - the **number of steps per turn**: the sum of the steps of the turn. A turn made by hand is not exact; correct it afterwards if needed (see below).
- **The mapping is written** to the `-o` file. Without `-o`, it is saved in `%APPDATA%\rro\settings.json`, section `"midi"`, under the exact name of the port, next to the mappings of the other controllers.

## 3. Play with the controller

```
cargo run -p rro-cli -- play <mix> --difficulty expert --midi "DJ Control Mix" --midi-mapping mixette.json
```

Without `--midi-mapping`, `play` takes the mapping saved for this port in `settings.json` by `midi-learn`. The keyboard stays active alongside (pause, quit), and `--wii` can be added too. An invalid mapping is rejected before the Mix is loaded, naming the faulty field. A port that cannot be found or a missing mapping does not stop playback: `play` says so and carries on without the controller.

**In Unity** (M7b), the port and the mapping are set in `settings.json`, section `"controller"`:

```jsonc
{
  "controller": { "midi_port": "DJ Control Mix", "midi_mapping": "C:\\chemin\\vers\\mixette.json" }
}
```

The menu then offers the « MIDI » entry next to the keyboard and the Wii turntable. `midi_mapping` is the path of a mapping file; it is optional: without it, the Performance takes the mapping learnt by `midi-learn` for this port in the `"midi"` section, like `play` (#176). While the controller is open, the keyboard is no longer read, except Escape for pause. If the port or the mapping is missing, the HUD shows the error and the Performance is played with the keyboard.

## 4. Edit the mapping by hand

The mapping is a JSON object. An unknown field, an out-of-range value or two controls on the same message are rejected, and the error message names the field by its path (`jog.steps_per_turn`).

| Field | Meaning | Values |
|---|---|---|
| `buttons.<bouton>.note` | Note number of the button. `<bouton>` is `green`, `red`, `blue`, `euphoria`, `plus` or `minus` | 0 to 127 |
| `buttons.<bouton>.channel` | MIDI channel of the button. **Absent: all channels** | 1 to 16 |
| `crossfader.cc` | CC number of the Crossfader | 0 to 127 |
| `crossfader.channel` | Channel, absent for all | 1 to 16 |
| `crossfader.inverted` | Reverses the direction (see below) | `true` / `false` (default) |
| `effects_dial.cc` | CC number of the effects dial: 0 → 0, 127 → 1 | 0 to 127 |
| `effects_dial.channel` | Channel, absent for all | 1 to 16 |
| `jog.cc` | Number of the jog's relative CC | 0 to 127 |
| `jog.channel` | Channel, absent for all | 1 to 16 |
| `jog.encoding` | Encoding of the relative CC (see below) | `"twos_complement"` or `"offset_64"` |
| `jog.steps_per_turn` | Steps per jog turn | 1 to 65,535 |
| `jog.inverted` | Reverses the direction of rotation | `true` / `false` (default) |
| `jog.window_ms` | Sliding window of the Platter Speed, in ms (like the Wii turntable) | 1 to 60,000, 80 by default |

A control absent from the JSON is not played by this controller. `midi-learn` always writes the channel of the message received: remove `channel` to accept all channels.

### Crossfader direction

The Crossfader goes from the Green Deck (−1) to the Blue Deck (+1): without inversion, a CC at 0 gives −1 (Green), 64 gives the centre and 127 gives +1 (Blue). `midi-learn` does not set the direction. If pushing the Crossfader to the left makes the Blue Deck heard, set `"inverted": true`.

### Jog encoding and steps

- **`twos_complement`** (7-bit two's complement): 1 to 63 = +1 to +63 steps, 127 to 64 = −1 to −64 steps.
- **`offset_64`** (centred on 64): 65 = +1, 63 = −1, 0 = −64, 127 = +63.

The Platter Speed, in turns per second, is the sum of the steps received in the `window_ms` window, divided by `steps_per_turn` and by the duration of the window. It is positive clockwise.

- **The turntable turns too fast or too slow on screen** (status line of `play`, `platine … t/s`): correct `steps_per_turn`. The larger it is, the lower the speed shown. To measure it better than over one turn, run `midi-learn` again making 5 slow turns and divide the number found by 5.
- **The speed is negative when turning clockwise**: flip `jog.inverted`.
- **Absurd speeds at the slightest rotation** (tens of turns/s): the encoding is wrong, change `encoding`.
- **The speed is jerky**: lengthen `window_ms` (120 or 160). A short window reacts faster but smooths less.

## Full example: a generic mixer

A two-channel mixer that sends its play and cue buttons as notes on channel 1, its crossfader on CC 8, its filter knob on CC 17 and its relative jog in two's complement on CC 22, with 128 steps per turn. Its crossfader is wired backwards.

```json
{
  "buttons": {
    "green": { "note": 36, "channel": 1 },
    "red": { "note": 37, "channel": 1 },
    "blue": { "note": 38, "channel": 1 },
    "euphoria": { "note": 39, "channel": 1 },
    "plus": { "note": 40 },
    "minus": { "note": 41 }
  },
  "crossfader": { "cc": 8, "channel": 1, "inverted": true },
  "effects_dial": { "cc": 17, "channel": 1 },
  "jog": {
    "cc": 22,
    "channel": 1,
    "encoding": "twos_complement",
    "steps_per_turn": 128,
    "inverted": false,
    "window_ms": 80
  }
}
```

Here, `plus` and `minus` have no channel: they respond on all channels. For a mixer without a Euphoria button, just remove the `euphoria` line; Euphoria then stays on the keyboard in `rro-cli play`, but not in Unity, which no longer reads the keyboard while the controller is open.

The same mapping, saved in `settings.json` for the `DJ Control Mix` port, goes under the `"midi"` section:

```json
{
  "midi": {
    "DJ Control Mix": { "buttons": { "green": { "note": 36, "channel": 1 } } }
  }
}
```
