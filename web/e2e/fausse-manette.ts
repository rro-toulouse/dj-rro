// Une fausse API Gamepad pour les tests Playwright (calibration-platines.e2e.ts, captures) : la
// platine Xbox 360 vue par Chrome comme la manette n°1.

/** Valeurs XInput brutes de la fausse manette n°1. */
export interface Brut {
  lx?: number;
  ry?: number;
  /** Les boutons enfoncés, par index (0 : A, le vert ; 1 : B, le rouge). */
  boutons?: number[];
}

/**
 * Une fausse API Gamepad avec une manette n°1, autonome pour `addInitScript`. Un nouvel échantillon
 * toutes les 8 ms ; `window.reglerManette` change ses axes (mapping standard de Chrome : axes Y
 * inversés, int16 ramenés dans [−1 ; 1]).
 */
export function installerFausseManette(): void {
  const axe = (brut: number) => (2 * (brut + 32768)) / 65535 - 1;
  const manette = {
    index: 0,
    id: "Xbox 360 Controller (XInput STANDARD GAMEPAD)",
    connected: true,
    axes: [axe(0), axe(0), axe(0), axe(0)],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
    timestamp: performance.now(),
    vibrationActuator: null,
  };
  let brut = { lx: 0, ry: 0, boutons: [] as number[] };
  setInterval(() => {
    manette.axes = [axe(brut.lx), axe(0), axe(0), axe(-brut.ry)];
    manette.buttons = manette.buttons.map((_, i) => {
      const pressed = brut.boutons.includes(i);
      return { pressed, touched: pressed, value: Number(pressed) };
    });
    manette.timestamp = performance.now();
  }, 8);
  Object.defineProperty(navigator, "getGamepads", { value: () => [manette, null, null, null] });
  (window as unknown as { reglerManette: (b: { lx?: number; ry?: number; boutons?: number[] }) => void }).reglerManette = (b) => {
    brut = { lx: b.lx ?? 0, ry: b.ry ?? 0, boutons: b.boutons ?? [] };
  };
}
