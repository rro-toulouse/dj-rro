// Ce que les platines Wii et PS3 lisent de WebHID : le sous-ensemble de `navigator.hid` et de
// `HIDDevice` dont elles se servent (la lib DOM de TypeScript n'a pas WebHID). Les tests le donnent
// par un faux (e2e/faux-hid.ts, e2e/faux-hid-ps3.ts).

export interface FiltreHid {
  vendorId: number;
  productId: number;
}

/** Un `HIDInputReportEvent`. */
export interface RapportHid extends Event {
  readonly reportId: number;
  readonly data: DataView;
}

export interface AppareilHid extends EventTarget {
  readonly vendorId: number;
  readonly productId: number;
  readonly productName: string;
  readonly opened: boolean;
  open(): Promise<void>;
  sendReport(reportId: number, data: Uint8Array<ArrayBuffer>): Promise<void>;
}

/** Un `HIDConnectionEvent`. */
export interface ConnexionHid extends Event {
  readonly device: AppareilHid;
}

/** `navigator.hid`. */
export interface Hid extends EventTarget {
  getDevices(): Promise<AppareilHid[]>;
  requestDevice(options: { filters: FiltreHid[] }): Promise<AppareilHid[]>;
}

/** `navigator.hid`, ou `undefined` hors de Chrome et d'Edge. */
export function hidDuNavigateur(): Hid | undefined {
  return (navigator as Navigator & { hid?: Hid }).hid;
}
