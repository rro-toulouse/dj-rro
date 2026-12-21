//! De l'analyse d'un Mix au Chart d'une Difficulté : Sections, Crossfader, taps, scratchs, Zones.

use std::collections::{BTreeMap, BTreeSet, HashMap};

use rro_core::Difficulty;

use super::{suite, Analyse, ParLane};
use crate::chart::{ChartJson, MarkerJson, NoteJson, ZoneJson};

/// Le motif des scratchs d'une Scratch Zone d'une mesure.
#[derive(Clone, Copy)]
enum Motif {
    /// `n` scratchs tenus, dans n'importe quel sens.
    Tenus(u32),
    /// Des scratchs courts, un par `1/n` de temps, alternés up / down.
    Alternes(u32),
}

/// Ce qui change d'une Difficulté à l'autre.
struct Reglage {
    /// Taps par temps.
    taps: f64,
    /// Croches permises, au lieu des seules noires.
    croches: bool,
    /// Une Scratch Zone toutes les N mesures d'une Section.
    mesures_par_scratch: usize,
    motif: Motif,
    centre_force: CentreForce,
    /// Filter aussi à la fin des Refrains.
    filter_refrain: bool,
}

/// Les sorties du centre couvertes par un centre forcé.
#[derive(Clone, Copy)]
enum CentreForce {
    Toutes,
    DeuxSurTrois,
    Aucune,
}

impl Reglage {
    fn de(difficulte: Difficulty) -> Self {
        let base = Self {
            taps: 0.18,
            croches: false,
            mesures_par_scratch: 16,
            motif: Motif::Tenus(1),
            centre_force: CentreForce::Toutes,
            filter_refrain: false,
        };
        match difficulte {
            Difficulty::Beginner => base,
            Difficulty::Easy => Self {
                taps: 0.20,
                mesures_par_scratch: 8,
                motif: Motif::Tenus(2),
                ..base
            },
            Difficulty::Medium => Self {
                taps: 0.24,
                croches: true,
                mesures_par_scratch: 8,
                motif: Motif::Tenus(2),
                centre_force: CentreForce::DeuxSurTrois,
                ..base
            },
            Difficulty::Hard => Self {
                taps: 0.42,
                croches: true,
                mesures_par_scratch: 4,
                motif: Motif::Alternes(1),
                centre_force: CentreForce::Aucune,
                filter_refrain: true,
            },
            Difficulty::Expert => Self {
                taps: 0.48,
                croches: true,
                mesures_par_scratch: 4,
                motif: Motif::Alternes(2),
                centre_force: CentreForce::Aucune,
                filter_refrain: true,
            },
        }
    }
}

/// Les mesures d'une Section.
const MESURES_PAR_SECTION: usize = 8;

/// Le genre d'une Section, qui la nomme. Les noms sont ceux de `tools/auto-chart.py`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
enum Genre {
    Intro,
    Couplet,
    Refrain,
    Instru,
    Outro,
}

impl Genre {
    fn nom(self) -> &'static str {
        match self {
            Self::Intro => "Intro",
            Self::Couplet => "Couplet",
            Self::Refrain => "Refrain",
            Self::Instru => "Instru",
            Self::Outro => "Outro",
        }
    }
}

/// Ce que joue chaque mesure, et les Sections.
struct Structure {
    /// Le niveau de chaque Stem par mesure, ramené à son 95e centile.
    activite: ParLane<Vec<f64>>,
    /// La voix est présente, par mesure.
    voix: Vec<bool>,
    /// La première mesure et le genre de chaque Section.
    sections: Vec<(usize, Genre)>,
}

/// Le `p`-ième centile de `v`, interpolé.
fn centile(v: &[f64], p: f64) -> f64 {
    let mut v = v.to_vec();
    v.sort_by(f64::total_cmp);
    let x = p / 100.0 * (v.len() - 1) as f64;
    let i = x as usize;
    let suivant = v[(i + 1).min(v.len() - 1)];
    v[i] + (x - i as f64) * (suivant - v[i])
}

/// `v` ramené à son `p`-ième centile ; un silence reste à 0.
fn normaliser(v: Vec<f64>, p: f64) -> Vec<f64> {
    let echelle = centile(&v, p) + 1e-9;
    v.into_iter().map(|x| x / echelle).collect()
}

impl Structure {
    fn de(a: &Analyse) -> Self {
        let mesures = &a.grille.mesures;
        let duree = 4.0 * a.grille.temps;
        let activite = |niveaux: &[f32]| {
            let v = mesures
                .iter()
                .map(|&t| Analyse::moyenne(niveaux, t, t + duree));
            normaliser(v.collect(), 95.0)
        };
        let activite = ParLane {
            green: activite(&a.niveaux.green),
            blue: activite(&a.niveaux.blue),
            red: activite(&a.niveaux.red),
        };
        let n = mesures.len();
        let energie: Vec<f64> = (0..n)
            .map(|k| (activite.green[k] + activite.blue[k] + activite.red[k]) / 3.0)
            .collect();
        let voix: Vec<bool> = activite.green.iter().map(|&x| x > 0.35).collect();
        let forte = centile(&energie, 60.0);
        let sections = (0..n)
            .step_by(MESURES_PAR_SECTION)
            .map(|s| {
                let fin = (s + MESURES_PAR_SECTION).min(n);
                let taille = (fin - s) as f64;
                let chantee = voix[s..fin].iter().filter(|&&v| v).count() as f64 / taille >= 0.5;
                let energie = energie[s..fin].iter().sum::<f64>() / taille;
                let genre = match chantee {
                    false if s == 0 => Genre::Intro,
                    false if fin == n => Genre::Outro,
                    false => Genre::Instru,
                    true if energie >= forte => Genre::Refrain,
                    true => Genre::Couplet,
                };
                (s, genre)
            })
            .collect();
        Self {
            activite,
            voix,
            sections,
        }
    }

    /// Le genre de la Section de la mesure `k`.
    fn genre(&self, k: usize) -> Genre {
        self.sections[k / MESURES_PAR_SECTION].1
    }

    /// La Lane la plus présente, green ou blue, à la mesure `k`.
    fn lane_dominante(&self, k: usize) -> &'static str {
        if self.activite.green[k] > self.activite.blue[k] {
            "green"
        } else {
            "blue"
        }
    }
}

fn us(secondes: f64) -> i64 {
    (secondes * 1e6).round_ties_even() as i64
}

fn note(kind: &'static str, start_us: i64) -> NoteJson {
    NoteJson {
        kind,
        lane: None,
        direction: None,
        target: None,
        start_us,
        end_us: None,
    }
}

fn zone(kind: &'static str, lane: &'static str, debut: i64, fin: i64) -> ZoneJson {
    ZoneJson {
        kind,
        lane,
        effect: None,
        sample: None,
        start_us: debut,
        end_us: fin,
    }
}

pub(super) fn chart(a: &Analyse, difficulte: Difficulty) -> String {
    let reglage = Reglage::de(difficulte);
    let structure = Structure::de(a);
    let scratchs = mesures_de_scratch(&structure, reglage.mesures_par_scratch);

    let mut notes = Vec::new();
    let mut zones = Vec::new();
    placer_scratchs(a, &scratchs, reglage.motif, &mut notes, &mut zones);
    let crossfades = crossfades(a, &structure, &scratchs);
    placer_centres_forces(&crossfades, reglage.centre_force, &mut zones);
    notes.extend(crossfades.iter().map(|&(t, cible)| NoteJson {
        target: Some(cible),
        ..note("crossfade", t)
    }));
    placer_taps(a, &structure, &scratchs, &reglage, &mut notes);
    placer_euphorie_et_filter(a, &structure, reglage.filter_refrain, &mut zones);

    notes.sort_by_key(|n| (n.start_us, n.kind));
    zones.sort_by_key(|z| (z.start_us, z.kind));
    serde_json::to_string_pretty(&ChartJson {
        format: 1,
        markers: markers(a, &structure),
        notes,
        zones,
    })
    .expect("le Chart produit est sérialisable")
}

/// Le tempo, puis les Sections, numérotées quand leur nom revient.
fn markers(a: &Analyse, structure: &Structure) -> Vec<MarkerJson> {
    let mut total: HashMap<Genre, usize> = HashMap::new();
    for (_, genre) in &structure.sections {
        *total.entry(*genre).or_default() += 1;
    }
    let mesures = &a.grille.mesures;
    let mut markers = vec![MarkerJson {
        kind: "tempo",
        start_us: us(mesures[0]),
        beat_us: Some(us(a.grille.temps) as u32),
        name: None,
    }];
    let mut vus: HashMap<Genre, usize> = HashMap::new();
    for &(s, genre) in &structure.sections {
        let vu = vus.entry(genre).or_default();
        *vu += 1;
        let nom = genre.nom();
        markers.push(MarkerJson {
            kind: "section",
            start_us: us(mesures[s]),
            beat_us: None,
            name: Some(if total[&genre] > 1 {
                format!("{nom} {vu}")
            } else {
                nom.into()
            }),
        });
    }
    markers
}

/// La mesure d'une Section où tombe sa première Scratch Zone ; aucune dans une Intro ou une Outro.
fn premiere_mesure_de_scratch(s: usize, genre: Genre) -> Option<usize> {
    match genre {
        Genre::Refrain => Some(s + 3),
        Genre::Couplet | Genre::Instru => Some(s + 6),
        Genre::Intro | Genre::Outro => None,
    }
}

/// Les mesures qui sont une Scratch Zone, avec leur Lane ; jamais la première ni la dernière.
fn mesures_de_scratch(structure: &Structure, pas: usize) -> BTreeMap<usize, &'static str> {
    let derniere = structure.voix.len() - 1;
    let mut mesures = BTreeMap::new();
    for (i, &(s, genre)) in structure.sections.iter().enumerate() {
        let Some(premiere) = premiere_mesure_de_scratch(s, genre) else {
            continue;
        };
        // Plus rare qu'une par Section : une Section sur deux.
        if pas > MESURES_PAR_SECTION && i % 2 == 1 {
            continue;
        }
        let fin = (s + MESURES_PAR_SECTION).min(derniere);
        let mut choisies: Vec<usize> = (premiere..fin).step_by(pas).collect();
        if pas < MESURES_PAR_SECTION && s + 1 < derniere {
            choisies.push(s + 1);
        }
        mesures.extend(
            choisies
                .into_iter()
                .map(|k| (k, structure.lane_dominante(k))),
        );
    }
    mesures
}

fn placer_scratchs(
    a: &Analyse,
    scratchs: &BTreeMap<usize, &'static str>,
    motif: Motif,
    notes: &mut Vec<NoteJson>,
    zones: &mut Vec<ZoneJson>,
) {
    let temps = a.grille.temps;
    for (&k, &lane) in scratchs {
        let debut = a.grille.mesures[k];
        zones.push(zone("scratch", lane, us(debut), us(debut + 4.0 * temps)));
        let nombre = match motif {
            Motif::Tenus(n) => n,
            Motif::Alternes(par_temps) => 4 * par_temps,
        };
        let duree = 4.0 * temps / f64::from(nombre);
        for j in 0..nombre {
            let t = debut + f64::from(j) * duree;
            let (direction, fin) = match motif {
                Motif::Tenus(_) => ("any", Some(us(t + duree))),
                Motif::Alternes(_) if j % 2 == 0 => ("up", None),
                Motif::Alternes(_) => ("down", None),
            };
            notes.push(NoteJson {
                lane: Some(lane),
                direction: Some(direction),
                end_us: fin,
                ..note("scratch", us(t))
            });
        }
    }
}

/// La partition du Crossfader : la même à toutes les Difficultés, au centre sur les mesures de
/// scratch du Medium et sur celles de la Difficulté.
fn crossfades(
    a: &Analyse,
    structure: &Structure,
    scratchs: &BTreeMap<usize, &'static str>,
) -> Vec<(i64, &'static str)> {
    let mesures = &a.grille.mesures;
    let derniere = mesures.len() - 1;
    let activite = &structure.activite;
    let communes: BTreeSet<usize> = structure
        .sections
        .iter()
        .filter_map(|&(s, genre)| premiere_mesure_de_scratch(s, genre))
        .collect();
    let mut partition = BTreeMap::from([(us(mesures[0]), "centre")]);
    let mut position = "centre";
    for k in 1..derniere {
        let t = mesures[k];
        let scratch = communes.contains(&k) || scratchs.contains_key(&k);
        if !scratch && structure.genre(k) == Genre::Refrain && k % 2 == 1 {
            partition.insert(us(t), "green");
            partition.insert(us(t + 2.0 * a.grille.temps), "blue");
            position = "blue";
            continue;
        }
        let voix = structure.voix[k];
        let cible = if scratch || k % 4 == 0 {
            "centre"
        } else if voix && activite.green[k] > 1.15 * activite.blue[k] {
            "green"
        } else if !voix && activite.blue[k] > 0.3 {
            "blue"
        } else {
            "centre"
        };
        if cible != position {
            partition.insert(us(t), cible);
            position = cible;
        }
    }
    partition.insert(us(mesures[derniere]), "centre");
    partition.into_iter().collect()
}

/// Un centre forcé sur chaque sortie du centre, ou sur deux sur trois.
fn placer_centres_forces(
    crossfades: &[(i64, &'static str)],
    part: CentreForce,
    zones: &mut Vec<ZoneJson>,
) {
    let sorties = crossfades.windows(2).filter(|w| w[0].1 != "centre");
    for (i, w) in sorties.enumerate() {
        let couverte = match part {
            CentreForce::Toutes => true,
            CentreForce::DeuxSurTrois => i % 3 != 2,
            CentreForce::Aucune => false,
        };
        if couverte {
            zones.push(zone("forced-centre", "red", w[0].0, w[1].0));
        }
    }
}

/// Un tap possible : un instant de la grille et la Lane qui y attaque le plus.
struct Candidat {
    force: f64,
    /// Le numéro du pas de grille depuis la première mesure.
    pas: usize,
    t: f64,
    lane: &'static str,
}

/// Les taps, sur les attaques les plus fortes, au plus un par temps.
fn placer_taps(
    a: &Analyse,
    structure: &Structure,
    scratchs: &BTreeMap<usize, &'static str>,
    reglage: &Reglage,
    notes: &mut Vec<NoteJson>,
) {
    let mesures = &a.grille.mesures;
    let (n, temps) = (mesures.len(), a.grille.temps);
    let pas_par_temps = if reglage.croches { 2 } else { 1 };
    let fin = mesures[n - 1] + 4.0 * temps - 1e-6;
    let grille: Vec<f64> = suite(mesures[0], fin, temps / pas_par_temps as f64).collect();
    let forces = |attaques: &[f32]| {
        let pics = grille.iter().map(|&t| Analyse::pic(attaques, t));
        normaliser(pics.collect(), 90.0)
    };
    let green = forces(&a.attaques.green);
    let blue = forces(&a.attaques.blue);
    let red = forces(&a.grosse_caisse);

    let mut candidats = Vec::new();
    for (pas, &t) in grille.iter().enumerate() {
        let k = pas / (4 * pas_par_temps);
        if k == 0 || k + 1 >= n {
            continue;
        }
        let mut choix = (green[pas], "green");
        for autre in [(blue[pas], "blue"), (red[pas], "red")] {
            if autre.0 > choix.0 {
                choix = autre;
            }
        }
        let (force, lane) = choix;
        let sans_voix = lane == "green" && !structure.voix[k];
        if sans_voix || (lane != "red" && scratchs.contains_key(&k)) {
            continue;
        }
        candidats.push(Candidat {
            force,
            pas,
            t,
            lane,
        });
    }
    // Les plus forts d'abord ; à égalité, les plus tardifs, comme le script Python.
    candidats.sort_by(|x, y| y.force.total_cmp(&x.force).then(y.pas.cmp(&x.pas)));
    let voulus = (reglage.taps * n.saturating_sub(2) as f64 * 4.0) as usize;
    let mut pris = BTreeSet::new();
    for c in candidats {
        if pris.len() >= voulus || c.force < 0.8 {
            break;
        }
        if pris.insert(c.pas / pas_par_temps) {
            notes.push(NoteJson {
                lane: Some(c.lane),
                ..note("tap", us(c.t))
            });
        }
    }
}

/// Euphoria au début d'un Refrain sur deux ; Filter sur blue à la fin des Instrus, et des Refrains
/// si `filter_refrain`.
fn placer_euphorie_et_filter(
    a: &Analyse,
    structure: &Structure,
    filter_refrain: bool,
    zones: &mut Vec<ZoneJson>,
) {
    let mesures = &a.grille.mesures;
    let debut = |k: usize| us(mesures[k]);
    let refrains = structure
        .sections
        .iter()
        .filter(|(_, g)| *g == Genre::Refrain);
    for &(s, _) in refrains.step_by(2) {
        if s + 4 < mesures.len() {
            zones.push(zone("euphoria", "red", debut(s), debut(s + 4)));
        }
    }
    for &(s, genre) in &structure.sections {
        let fin = (s + MESURES_PAR_SECTION).min(mesures.len() - 1);
        let filtree = genre == Genre::Instru || (filter_refrain && genre == Genre::Refrain);
        if filtree && fin > s + 2 {
            zones.push(ZoneJson {
                effect: Some("filter"),
                ..zone("fx", "blue", debut(fin - 2), debut(fin))
            });
        }
    }
}
