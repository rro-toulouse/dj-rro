// La rémanence (ADR 0022) : les Fils, les ondes et les étincelles (la couche TRAINE) sont rendus
// d'abord, mêlés à la frame d'avant par AfterimagePass ; les Notes, les Zones, la ligne de frappe
// et ses anneaux (la couche par défaut) sont dessinés par-dessus, et restent nets.

import { Color, type Camera, type MeshBasicMaterial, type Scene, type WebGLRenderer, type WebGLRenderTarget } from "three";
import { Pass } from "three/addons/postprocessing/Pass.js";
import type { Toile } from "./toile";

/** La couche de ce qui laisse une rémanence. */
export const TRAINE = 1;

/** Le rendu de la couche TRAINE, sur le fond de la scène. */
export class RenduTraine extends Pass {
  constructor(
    private readonly scene: Scene,
    private readonly camera: Camera,
    private readonly toile: Toile,
  ) {
    super();
    this.needsSwap = false;
  }

  render(renderer: WebGLRenderer, _ecriture: WebGLRenderTarget, lecture: WebGLRenderTarget): void {
    this.camera.layers.set(TRAINE);
    this.toile.dessiner(renderer, lecture, false, () => renderer.render(this.scene, this.camera));
    this.camera.layers.enableAll();
  }
}

/** Ce qui reste net, par-dessus la rémanence ; seul (`apresTraine` faux), toute la scène. */
export class RenduNet extends Pass {
  apresTraine = true;

  constructor(
    private readonly scene: Scene,
    private readonly camera: Camera,
    private readonly traine: () => MeshBasicMaterial | null,
    private readonly toile: Toile,
  ) {
    super();
    this.needsSwap = false;
  }

  render(renderer: WebGLRenderer, _ecriture: WebGLRenderTarget, lecture: WebGLRenderTarget): void {
    const materiau = this.apresTraine ? this.traine() : null;
    this.toile.dessiner(renderer, lecture, materiau !== null, () => this.dessiner(renderer, materiau));
  }

  /** EffectComposer donne la taille à toutes ses passes ; cette passe, toujours active, la donne à la toile. */
  override setSize(largeur: number, hauteur: number): void {
    this.toile.setSize(largeur, hauteur);
  }

  private dessiner(renderer: WebGLRenderer, materiau: MeshBasicMaterial | null): void {
    if (!materiau) {
      this.camera.layers.enableAll();
      renderer.render(this.scene, this.camera);
      return;
    }
    const { autoClear } = renderer;
    const fond = this.scene.background;
    renderer.autoClear = false;
    // Un fond de couleur effacerait la rémanence.
    this.scene.background = fond instanceof Color ? null : fond;
    renderer.clearDepth();
    // La profondeur des Fils d'abord, sans couleur : ce qui est posé dessous ne les couvre pas.
    materiau.colorWrite = false;
    this.camera.layers.set(TRAINE);
    renderer.render(this.scene, this.camera);
    materiau.colorWrite = true;
    this.camera.layers.set(0);
    renderer.render(this.scene, this.camera);
    this.camera.layers.enableAll();
    this.scene.background = fond;
    renderer.autoClear = autoClear;
  }
}
