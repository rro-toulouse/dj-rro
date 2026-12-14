//! Jugement minimal de `rro-cli play` (PRD M7a, #140) : Perfect, Good ou Miss, et la série, pour
//! régler les fenêtres en jouant sur la platine. Reprend les règles du Judge (`rro-judge`)
//! sans les Notes tenues, les appuis en trop, le score ni les jauges : c'est `rro-judge` qui fait
//! foi.

use rro_core::{
    CrossfadeTarget, CrossfaderZone, EngineEvent, EngineEventKind, Lane, PlatterMotion,
    PlayNoteKind, ScratchDirection, Timeline,
};

/// Fenêtres de jugement, en frames.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Fenetres {
    pub perfect: i64,
    pub good: i64,
}

impl Default for Fenetres {
    /// ±50 ms et ±100 ms à 48 kHz, comme `JudgeConfig`.
    fn default() -> Self {
        Self {
            perfect: 2_400,
            good: 4_800,
        }
    }
}

/// Jugement d'une Note.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Verdict {
    /// Réussie, avec l'écart en frames (négatif : en avance).
    Perfect(i64),
    Good(i64),
    Miss,
}

/// Ce qu'une Note attend du joueur.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Attendu {
    /// Un appui sur le bouton de la Lane.
    Tap(Lane),
    /// Un mouvement de platine dans ce sens, bouton de la Lane tenu.
    Scratch(Lane, ScratchDirection),
    /// La zone du Crossfader du joueur (crossfade ou spike).
    Zone(CrossfaderZone),
}

#[derive(Debug, Clone, Copy)]
struct Note {
    start: i64,
    attendu: Attendu,
    jugee: bool,
}

fn zone_de(target: CrossfadeTarget) -> CrossfaderZone {
    match target {
        CrossfadeTarget::Green => CrossfaderZone::Green,
        CrossfadeTarget::Centre => CrossfaderZone::Centre,
        CrossfadeTarget::Blue => CrossfaderZone::Blue,
    }
}

fn index_lane(lane: Lane) -> usize {
    match lane {
        Lane::Green => 0,
        Lane::Red => 1,
        Lane::Blue => 2,
    }
}

#[derive(Debug)]
pub struct Jugement {
    fenetres: Fenetres,
    /// Notes triées par position ; à position égale, les crossfades d'abord.
    notes: Vec<Note>,
    /// Boutons de Lane tenus (Green, Red, Blue).
    tenus: [bool; 3],
    zone: CrossfaderZone,
    serie: u32,
}

impl Jugement {
    pub fn new(timeline: &Timeline, fenetres: Fenetres) -> Self {
        let crossfades = timeline.crossfade_notes().iter().map(|n| Note {
            start: n.start,
            attendu: Attendu::Zone(zone_de(n.target)),
            jugee: false,
        });
        // Les repères freestyle ne sont pas jugés ici : leur score reste à définir.
        let jeu = timeline.play_notes().iter().filter_map(|n| {
            let attendu = match n.kind {
                PlayNoteKind::Tap(lane) => Attendu::Tap(lane),
                PlayNoteKind::Scratch { lane, direction } => Attendu::Scratch(lane, direction),
                PlayNoteKind::Spike(target) => Attendu::Zone(zone_de(target)),
                PlayNoteKind::FreestyleCue(_) => return None,
            };
            Some(Note {
                start: n.start,
                attendu,
                jugee: false,
            })
        });
        let mut notes: Vec<Note> = crossfades.chain(jeu).collect();
        notes.sort_by_key(|n| n.start);
        Self {
            fenetres,
            notes,
            tenus: [false; 3],
            zone: CrossfaderZone::Centre,
            serie: 0,
        }
    }

    /// Juge un Engine Event, après avoir clos ce qui est passé à sa position.
    pub fn evenement(&mut self, event: &EngineEvent) -> Vec<Verdict> {
        let mut verdicts = self.avancer(event.position);
        let p = event.position;
        match event.kind {
            EngineEventKind::ButtonDown(lane) => {
                self.tenus[index_lane(lane)] = true;
                verdicts.extend(self.frapper(p, |a| a == Attendu::Tap(lane)));
            }
            EngineEventKind::ButtonUp(lane) => self.tenus[index_lane(lane)] = false,
            EngineEventKind::ScratchMotion(motion) if motion != PlatterMotion::Still => {
                let tenus = self.tenus;
                verdicts.extend(self.frapper(p, |a| match a {
                    Attendu::Scratch(lane, direction) => {
                        tenus[index_lane(lane)]
                            && match direction {
                                ScratchDirection::Any => true,
                                ScratchDirection::Up => motion == PlatterMotion::Up,
                                ScratchDirection::Down => motion == PlatterMotion::Down,
                            }
                    }
                    _ => false,
                }));
            }
            EngineEventKind::CrossfaderZone(zone) => {
                self.zone = zone;
                verdicts.extend(self.frapper(p, |a| a == Attendu::Zone(zone)));
            }
            // Le passage rejoué se juge à nouveau.
            EngineEventKind::RewindDone(_) => {
                for n in self.notes.iter_mut().filter(|n| n.start >= p) {
                    n.jugee = false;
                }
            }
            _ => {}
        }
        verdicts
    }

    /// Clôt ce qui est passé à `position` : une Note sans geste est manquée à la fin de sa
    /// fenêtre ; un crossfade ou un spike vers la zone où est déjà le joueur est réussi.
    pub fn avancer(&mut self, position: i64) -> Vec<Verdict> {
        let mut verdicts = Vec::new();
        for i in 0..self.notes.len() {
            let n = self.notes[i];
            if n.jugee {
                continue;
            }
            if n.attendu == Attendu::Zone(self.zone) && n.start <= position {
                verdicts.push(self.reussir(i, n.start));
            } else if n.start + self.fenetres.good < position {
                self.notes[i].jugee = true;
                self.serie = 0;
                verdicts.push(Verdict::Miss);
            }
        }
        verdicts
    }

    /// Notes réussies d'affilée.
    pub fn serie(&self) -> u32 {
        self.serie
    }

    /// Réussit la Note non jugée la plus proche de `position`, dans la fenêtre, que `accepte`.
    fn frapper(&mut self, position: i64, accepte: impl Fn(Attendu) -> bool) -> Option<Verdict> {
        let i = self
            .notes
            .iter()
            .enumerate()
            .filter(|(_, n)| !n.jugee && accepte(n.attendu))
            .map(|(i, n)| (i, (position - n.start).abs()))
            .filter(|&(_, ecart)| ecart <= self.fenetres.good)
            .min_by_key(|&(i, ecart)| (ecart, i))
            .map(|(i, _)| i)?;
        Some(self.reussir(i, position))
    }

    fn reussir(&mut self, i: usize, position: i64) -> Verdict {
        self.notes[i].jugee = true;
        self.serie += 1;
        let ecart = position - self.notes[i].start;
        if ecart.abs() <= self.fenetres.perfect {
            Verdict::Perfect(ecart)
        } else {
            Verdict::Good(ecart)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use rro_core::{CrossfadeNote, PlayNote};

    const T: i64 = 48_000;

    fn tap(lane: Lane, start: i64) -> PlayNote {
        PlayNote {
            kind: PlayNoteKind::Tap(lane),
            start,
            end: None,
        }
    }

    fn ev(kind: EngineEventKind, position: i64) -> EngineEvent {
        EngineEvent { kind, position }
    }

    fn jugement(notes: Vec<PlayNote>, crossfades: Vec<CrossfadeNote>) -> Jugement {
        Jugement::new(
            &Timeline::default()
                .with_play_notes(notes)
                .with_crossfade_notes(crossfades),
            Fenetres::default(),
        )
    }

    #[test]
    fn un_tap_est_perfect_good_ou_miss_selon_son_ecart() {
        let mut j = jugement(
            vec![
                tap(Lane::Green, T),
                tap(Lane::Green, 2 * T),
                tap(Lane::Green, 3 * T),
            ],
            vec![],
        );

        let a = j.evenement(&ev(EngineEventKind::ButtonDown(Lane::Green), T + 2_400));
        let b = j.evenement(&ev(EngineEventKind::ButtonDown(Lane::Green), 2 * T - 4_800));
        // Une autre Lane ne juge rien.
        let c = j.evenement(&ev(EngineEventKind::ButtonDown(Lane::Red), 3 * T));
        // La fenêtre de la troisième se ferme après 3 T + 4 800.
        let avant = j.avancer(3 * T + 4_800);
        let apres = j.avancer(3 * T + 4_801);

        assert_eq!(a, [Verdict::Perfect(2_400)]);
        assert_eq!(b, [Verdict::Good(-4_800)]);
        assert_eq!(c, []);
        assert_eq!(avant, []);
        assert_eq!(apres, [Verdict::Miss]);
    }

    fn scratch(lane: Lane, direction: ScratchDirection, start: i64) -> PlayNote {
        PlayNote {
            kind: PlayNoteKind::Scratch { lane, direction },
            start,
            end: None,
        }
    }

    #[test]
    fn un_scratch_demande_le_bouton_de_sa_lane_tenu_et_le_bon_sens() {
        let mut j = jugement(
            vec![
                scratch(Lane::Green, ScratchDirection::Up, T),
                scratch(Lane::Blue, ScratchDirection::Any, 2 * T),
            ],
            vec![],
        );

        // Bouton Green tenu, mauvais sens puis bon sens.
        j.evenement(&ev(EngineEventKind::ButtonDown(Lane::Green), T - 3_000));
        let mauvais = j.evenement(&ev(
            EngineEventKind::ScratchMotion(PlatterMotion::Down),
            T - 100,
        ));
        let bon = j.evenement(&ev(EngineEventKind::ScratchMotion(PlatterMotion::Up), T));
        // Bouton Blue relâché : la platine ne juge pas la Note Blue.
        j.evenement(&ev(EngineEventKind::ButtonDown(Lane::Blue), 2 * T - 2_000));
        j.evenement(&ev(EngineEventKind::ButtonUp(Lane::Blue), 2 * T - 1_000));
        let sans_bouton = j.evenement(&ev(
            EngineEventKind::ScratchMotion(PlatterMotion::Down),
            2 * T,
        ));

        assert_eq!(mauvais, []);
        assert_eq!(bon, [Verdict::Perfect(0)]);
        assert_eq!(sans_bouton, []);
        assert_eq!(j.avancer(3 * T), [Verdict::Miss]);
    }

    fn crossfade(target: CrossfadeTarget, start: i64) -> CrossfadeNote {
        CrossfadeNote { start, target }
    }

    #[test]
    fn un_crossfade_ou_un_spike_se_juge_sur_la_zone_du_joueur() {
        let spike = PlayNote {
            kind: PlayNoteKind::Spike(CrossfadeTarget::Green),
            start: 2 * T,
            end: None,
        };
        let mut j = jugement(
            vec![spike],
            vec![
                // Le joueur est déjà au centre : réussi au passage de la Note.
                crossfade(CrossfadeTarget::Centre, T / 2),
                crossfade(CrossfadeTarget::Blue, T),
                // Le joueur sera déjà à Green, après le spike.
                crossfade(CrossfadeTarget::Green, 3 * T),
            ],
        );

        let centre = j.avancer(T / 2);
        // La mauvaise zone, dans la fenêtre du crossfade Blue, ne juge rien.
        let mauvaise = j.evenement(&ev(
            EngineEventKind::CrossfaderZone(CrossfaderZone::Centre),
            T - 1_000,
        ));
        let bleu = j.evenement(&ev(
            EngineEventKind::CrossfaderZone(CrossfaderZone::Blue),
            T + 3_000,
        ));
        let vert = j.evenement(&ev(
            EngineEventKind::CrossfaderZone(CrossfaderZone::Green),
            2 * T - 1_000,
        ));
        let deja = j.avancer(3 * T);

        assert_eq!(centre, [Verdict::Perfect(0)]);
        assert_eq!(mauvaise, []);
        assert_eq!(bleu, [Verdict::Good(3_000)]);
        assert_eq!(vert, [Verdict::Perfect(-1_000)]);
        assert_eq!(deja, [Verdict::Perfect(0)]);
    }

    #[test]
    fn un_repere_freestyle_n_est_pas_juge() {
        let repere = PlayNote {
            kind: PlayNoteKind::FreestyleCue(CrossfadeTarget::Green),
            start: T,
            end: None,
        };
        let mut j = jugement(vec![repere], vec![]);
        assert_eq!(j.avancer(10 * T), []);
    }

    #[test]
    fn un_evenement_rend_d_abord_les_miss_passes() {
        let mut j = jugement(vec![tap(Lane::Green, T), tap(Lane::Green, 3 * T)], vec![]);

        let v = j.evenement(&ev(EngineEventKind::ButtonDown(Lane::Green), 3 * T));

        assert_eq!(v, [Verdict::Miss, Verdict::Perfect(0)]);
    }

    #[test]
    fn la_serie_compte_les_notes_reussies_et_repart_de_zero_au_miss() {
        let mut j = jugement(
            vec![
                tap(Lane::Red, T),
                tap(Lane::Red, 2 * T),
                tap(Lane::Red, 3 * T),
            ],
            vec![],
        );
        j.evenement(&ev(EngineEventKind::ButtonDown(Lane::Red), T));
        j.evenement(&ev(EngineEventKind::ButtonDown(Lane::Red), 2 * T));
        assert_eq!(j.serie(), 2);

        j.avancer(4 * T);

        assert_eq!(j.serie(), 0);
    }

    #[test]
    fn apres_un_rewind_le_passage_rejoue_se_juge_a_nouveau() {
        let mut j = jugement(
            vec![
                tap(Lane::Blue, T / 4),
                tap(Lane::Blue, T),
                tap(Lane::Blue, 3 * T),
            ],
            vec![],
        );
        j.evenement(&ev(EngineEventKind::ButtonDown(Lane::Blue), T / 4));
        j.evenement(&ev(EngineEventKind::ButtonDown(Lane::Blue), T));
        j.avancer(2 * T);

        // Retour au Checkpoint de 0,5 s : le tap de 1 s se rejoue, celui de 3 s est intact, et
        // celui de 0,25 s, avant le Checkpoint, reste jugé (pas de second Miss).
        j.evenement(&ev(EngineEventKind::RewindDone(Some(0)), T / 2));
        let rejoue = j.evenement(&ev(EngineEventKind::ButtonDown(Lane::Blue), T + 500));

        assert_eq!(rejoue, [Verdict::Perfect(500)]);
        assert_eq!(j.avancer(3 * T + 4_801), [Verdict::Miss]);
    }

    #[test]
    fn un_appui_juge_la_note_la_plus_proche() {
        let mut j = jugement(
            vec![tap(Lane::Green, T), tap(Lane::Green, T + 2_880)],
            vec![],
        );

        let v = j.evenement(&ev(EngineEventKind::ButtonDown(Lane::Green), T + 2_000));

        assert_eq!(v, [Verdict::Perfect(-880)]);
    }
}
