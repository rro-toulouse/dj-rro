# Playing with a turntable

The game is played with the keyboard, the Xbox 360 turntable, the Wii turntable and the PS3 turntable. A single device drives the Performance: the one chosen in **Settings › Controls**. In "Automatic" mode, a connected turntable wins over the keyboard. Escape always pauses the Performance, whatever the device.

## In the menus

Every menu can be used from the turntable. The keyboard does the same with the keys set in **Settings › Controls**, under "Keyboard keys" (defaults below).

| Turntable | Keyboard | Menus |
|---|---|---|
| Platter | ↑ ↓ | Move to the next or previous Mix, button or setting |
| Crossfader | ← → | Change the Difficulty, or the selected setting |
| Green button | Enter, or A | Confirm |
| Red button | Escape, or S | Back |
| Blue button | D | Open the actions of the Mix |

The title screen needs a key or a click: the browser only allows sound after one, and a turntable button does not count.

## Xbox 360 turntable

This is the wireless DJ game turntable for Xbox 360: a rotating platter with three buttons (green, red, blue), a Crossfader, an effects dial and an Euphoria button, on a keyboard base. It goes through the Xbox 360 wireless receiver for PC, like a controller.

The game reads the turntable through the browser's Gamepad API (Chrome, Edge or Firefox).

### Connecting the turntable

1. Plug the **Xbox 360 wireless receiver for PC** into a USB port. Windows installs its driver by itself.
2. Turn the turntable on and pair it with the receiver: press the receiver's button, then the turntable's connect button. The turntable's light stops blinking.
3. Open the game, then **press a button on the turntable** (Green, for example). The browser only shows a controller after a first press, while the page is in the foreground.

### Declaring the turntable in the Settings

The browser sees the turntable as an ordinary Xbox 360 controller: it cannot tell them apart. So you have to tell it which controller is the turntable.

1. Open **Settings › Controls**.
2. Under "Xbox 360 turntable", the controllers seen are listed: "Controller 1", "Controller 2", and so on. Tick **is a turntable** next to yours. If you only have one controller connected, it is number 1. The dongle of a PS3 turntable may be listed here too: leave it unticked, it has [its own section](#ps3-turntable).
3. The "Device" choice then switches to "Xbox 360 turntable (controller N)" in Automatic mode. You can also choose it explicitly.

The declaration is kept: on the next launch, the turntable is recognised as soon as it shows up. If the turntable gets another number (another controller connected before it), tick the right line again.

### What each control does

| Turntable | Game |
|---|---|
| Platter | Scratch (Platter Speed) |
| Green, red, blue buttons | Green, Red, Blue |
| Euphoria button | Euphoria |
| Crossfader | Crossfader |
| Effects dial | Effects dial |

The Euphoria button lights up as soon as you have at least one segment of Euphoria, and blinks during Euphoria. The browser lights this light through the controller's vibration: under Firefox, which does not offer it, it stays off.

### If it does not work

- **No controller listed**: press a button on the turntable with the game page in the foreground. Check that the receiver's light comes on when the turntable is on.
- **The scratch is too fast or too slow, the Crossfader does not reach its ends, or the disc moves by itself**: calibrate the turntable (see [Calibration](#calibration)).
- **Measuring the latency**: add `?debug` to the game's address. The overlay at the bottom left shows the age of the turntable's samples and the rate of its updates.

## Wii turntable

This is the DJ game turntable for Wii, the same shape as the Xbox 360 one, which connects by a cable to the extension port of a Wiimote. The Wiimote talks to the computer over Bluetooth (USB/HID identifiers `057E:0306` or `057E:0330`), and the turntable is recognised by its extension identifier `03 00 A4 20 01 03`. The game reads it directly in the browser.

### What you need

- **Google Chrome** or **Microsoft Edge**, on a computer. Firefox and Safari cannot read the Wiimote.
- Windows 11, with Bluetooth (built in or as a dongle). Only Windows 11 has been tried.
- An **original Wiimote** (RVL-CNT-01), with the turntable connected to it. The Wiimote Plus (RVL-CNT-01-TR) should work, but it has not been tried.
- **[Dolphin](https://dolphin-emu.org/)**, the Wii emulator, once only, for the pairing.
- The turntable mounted to the right or to the left of the Crossfader. The game assumes the right until the turntable is [calibrated](#calibration).

### Pairing the Wiimote (once only)

Windows cannot pair a Wiimote by itself: the Wiimote does not appear in Windows Settings > Bluetooth, and the other wizard asks for a code that cannot be typed. Dolphin can do it.

1. Install Dolphin, then open it.
2. Open **Controllers**.
3. In the Wii Remotes part, choose the **"Emulate the Wii's Bluetooth adapter"** mode.
   - Do **not** choose "Passthrough a Bluetooth adapter": this mode takes over the computer's whole Bluetooth adapter.
4. For **Wii Remote 1**, choose **"Real Wii Remote"**.
5. Tick **"Continuous Scanning"**.
6. Open the Wiimote's battery cover, then press the small red **SYNC** button **once**. The Wiimote's LEDs blink.
7. Wait without touching anything: it is done when **a single LED stays on**.
8. Untick "Continuous Scanning", then **close Dolphin**. As long as Dolphin is open, it keeps the Wiimote for itself.

Windows now lists "Nintendo RVL-CNT-01" among its Bluetooth devices. You will not need Dolphin any more.

Dolphin's "Refresh", "Sync" and "Reset" buttons are not used here: the pairing happens during the continuous scanning.

### Choosing the Wiimote in the game (once only)

1. Check that Dolphin is closed, and press a button on the Wiimote to wake it up.
2. In the game, open **Settings › Controls**. Under "Wii turntable", click **"Choose the Wii turntable…"**.
3. The browser opens a small window with the devices found. Choose **"Nintendo RVL-CNT-01"** (or a similar name), then **Connect**.
4. The setting shows "Wii turntable connected.", and "Active: Wii turntable".

The browser remembers it: on later visits, the turntable reconnects by itself when the game opens.

### During the Performance

- **Sleep**: the Wiimote turns off after a while without playing. The Performance then goes back to the keyboard, and the setting shows "Wii turntable disconnected". Press a button on the Wiimote: it reconnects by itself, without going back through the Settings.
- **Euphoria light**: the turntable's LED lights up when you have at least one segment of Euphoria, and blinks during Euphoria.

### If it does not work

- **The "Choose the Wii turntable…" button does not appear**: the browser does not know WebHID. Use Chrome or Edge.
- **The browser window shows no device**: Dolphin may still be open, or the Wiimote is asleep. Close Dolphin, press a button on the Wiimote, then try again. If it still does not appear, redo the pairing.
- **"unknown extension"**: the turntable is badly connected to the Wiimote. Unplug it, plug it back in fully, then choose the Wiimote again.
- **"no answer from the Wiimote"**: bring it closer to the computer, change its batteries, then press a button.

## PS3 turntable

This is the wireless DJ game turntable for PlayStation 3, the same shape as the two others. It comes with its own USB dongle (USB identifiers `12BA:0140`), which the game reads directly in the browser.

### What you need

- **Google Chrome** or **Microsoft Edge**, on a computer. Firefox and Safari cannot read the dongle. Only Chrome on Windows 11 has been tried.
- The turntable **and its own USB dongle**: the turntable does not talk to the computer without it.

### Connecting the turntable

1. Plug the dongle into a USB port, and turn the turntable on. If they do not find each other, pair them as the turntable's manual says.
2. In the game, open **Settings › Controls**. Under "PS3 turntable", click **"Choose the PS3 turntable…"**.
3. The browser opens a small window with the dongle, under the name its maker gave it. Choose it, then **Connect**.
4. The setting shows "PS3 turntable connected.", and "Active: PS3 turntable".
5. [Calibrate](#calibration) it: the default settings come from a single turntable.

**Each time the dongle is unplugged, you have to choose it again**: the browser forgets it, because it has no serial number. Click **"Reconnect the PS3 turntable"** in the same place. As long as the dongle stays plugged in, reloading the page is not a problem.

### During the Performance

- **Turntable turned off**: after half a second, the Performance goes back to the keyboard. Turn the turntable on again: it takes over by itself.
- **Buttons**: green, red, blue and Euphoria do the same as on the Xbox 360 turntable. The red button has never been checked, because it sends nothing on the turntable used for the trials.
- **Euphoria light**: it stays off. No way to turn it on has been found.

### If it does not work

- **The "Choose the PS3 turntable…" button does not appear**: the browser does not know WebHID. Use Chrome or Edge.
- **The browser window shows no device**: the dongle is not plugged in, or it is not the turntable's own. Try another USB port.
- **"PS3 turntable off"**: the dongle works, but it does not hear the turntable. Check the batteries, turn the turntable on, and pair them again if needed.
- **"the dongle does not open"**: another program may be using it. Close the other programs that read controllers, unplug the dongle, plug it back in, then choose it again.

## Calibration

Each turntable has its small differences: disc speed, Crossfader travel, slight jitter at rest. The calibration measures them once and for all. Without calibration, the game uses default settings: the turntable works, but the scratch may be too fast or too slow.

The calibration is kept with the other settings, and is included in the save export. It applies straight away, without reloading the page. There is one per type of turntable: one for the Xbox 360 turntable, one for the Wii turntable, one for the PS3 turntable.

### Calibrating

1. Connect the turntable as described above, and check that it drives the game: **Settings › Controls** shows "Active: Xbox 360 turntable (controller N)", "Active: Wii turntable" or "Active: PS3 turntable".
2. Below it, click **"Calibrate: …"**. The button calibrates the active device: to calibrate another turntable, choose it first in "Device".
3. The screen gives one step at a time. For each one: read the instruction, click **Start**, make the gesture, then click **Confirm**. Use the mouse or the keyboard: the turntable does not move around the menus during a calibration. During the gesture, a line shows what the game reads: if it does not move, the turntable is not responding.
4. At the end, the screen shows the saved calibration. Click **Done**. **Settings › Controls** shows it too, while that turntable is the active device.

**Cancel** (or Escape) leaves the screen without changing anything: the previous calibration stays.

### The steps

| Step | Turntable | What to do |
|---|---|---|
| Rest | Xbox 360, PS3 | Do not touch the disc for two seconds. The game measures its jitter at rest (the "dead zone"). |
| Crossfader | all | Push the Crossfader all the way left, then all the way right. Go right up to the end stops. |
| 5 turns | all | Make **exactly 5 full turns** of the disc **clockwise**, slowly and steadily. Mark a point on the disc to count. On the Wii, this step also finds the side the turntable is mounted on. |
| 5 turns, anticlockwise | PS3 | The same **anticlockwise**: this turntable does not measure both directions alike. |

For the 5 turns, stop exactly at the starting point: half a turn too many throws off the scratch speed by 10 %.

### What the screen may ask you to redo

- **"The turntable isn't responding"** (Xbox 360, PS3): the turntable sends nothing, or it is turned off. Press a button on the turntable, then start the step again.
- **"The platter moved"**: the disc turned during the Rest step. Start again without touching it.
- **"The Crossfader didn't travel its full range"** or **"didn't move"**: push it properly from one end stop to the other.
- **"The platter didn't turn"**: the disc did not turn, or the Wii turntable was unplugged. Redo the 5 turns.
- **"The platter turned the other way"** (PS3): the direction changes between the last two steps. Read the instruction again.

A step to redo does not erase those already confirmed.

### When to recalibrate

- After changing turntable, or mounting the Wii turntable on the other side.
- If the scratch seems too fast or too slow compared with the disc.
- After importing a save made with another turntable: the imported calibration is that of the other turntable.
