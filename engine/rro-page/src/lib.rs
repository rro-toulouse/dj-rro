//! Façade WASM du thread principal (ADR 0014 et 0015 amendés, PRD M13) : le Judge et la Timeline
//! d'une Partie, pour la classe TS `Partie` et le highway.
//!
//! Une API C (`extern "C"`, pointeurs dans la mémoire linéaire, aucune chaîne), sans
//! `wasm-bindgen`, comme `rro-web`. C'est un autre binaire : il tourne sur le thread principal,
//! le moteur dans l'AudioWorklet.
//!
//! Cycle de vie, côté page :
//! 1. [`rro_page_new`] ;
//! 2. [`rro_page_chart_alloc`], la page y écrit les octets du Chart, puis [`rro_page_create`] :
//!    la Timeline se lit ensuite dans [`rro_page_notes`], [`rro_page_zones`] et
//!    [`rro_page_markers`] ;
//! 3. à chaque frame : les Engine Events vidés de la file sont copiés dans [`rro_page_events`],
//!    puis [`rro_page_update`] écrit les jugements dans [`rro_page_results`], les commandes pour
//!    le moteur dans [`rro_page_commands`] et l'état dans [`rro_page_state`].
//!
//! Validation d'un Mix à l'import (PRD M16, ticket 2), indépendante du Judge : pour chaque
//! fichier, [`rro_page_mix_alloc`], la page y écrit ses octets bruts, puis [`rro_page_mix_add`]
//! avec son slot (`MIX_SLOT_*`) ; enfin [`rro_page_mix_validate`]. Un fichier audio n'est gardé
//! que le temps d'en lire l'en-tête : la mémoire tient le plus gros fichier, pas tout le Mix.
//!
//! Chart généré (ADR 0016), dans un Web Worker : pour chaque Lane, [`rro_page_stem_alloc`], la
//! page y écrit le PCM du Stem, puis [`rro_page_stem_add`] ; ensuite [`rro_page_analyse`], et
//! [`rro_page_chart_generate`] par Difficulté, à lire dans [`rro_page_chart_text`].
//!
//! Le Judge alloue : la mémoire du WASM peut grandir à chaque appel, et la page refait ses vues
//! quand `memory.buffer` change. Ce n'est pas le thread audio.

mod erreurs;
mod generateur;
mod messages;

use erreurs::Erreur;
use generateur::Generateur;
pub use messages::*;

use rro_adapters::{
    chart_file_name, probe_audio, stem_file_names, validate_chart, validate_mix, MemoryMixHeaders,
    MixSummary, STEM_EXTENSIONS, STEM_LANES,
};
use rro_core::{Difficulty, EngineEvent};
use rro_judge::{playable_notes, Judge, JudgeConfig};

/// Engine Events jugés au plus par [`rro_page_update`] : la capacité de la file des Engine Events.
pub const EVENT_CAPACITY: usize = 1_024;
/// Jugements écrits au plus par [`rro_page_update`] ; au-delà, ils sont comptés.
pub const RESULT_CAPACITY: usize = 256;
/// Commandes du Judge écrites au plus par [`rro_page_update`].
pub const COMMAND_CAPACITY: usize = 16;

/// Slot de validation de `mix.json`.
pub const MIX_SLOT_MIX_JSON: u32 = 0;
/// `MIX_SLOT_STEM + 3 × c + l` : le Stem de la Lane `l` (0 à 2 : green, blue, red) dans le codec
/// `c` (0 : `.flac`, 1 : `.opus`), selon la table des noms de `rro_adapters::stem_file_names`.
pub const MIX_SLOT_STEM: u32 = 2;
/// `MIX_SLOT_CHART + d` : le Chart de la Difficulté `d` (1 à 5 : Beginner à Expert).
pub const MIX_SLOT_CHART: u32 = 10;
/// `MIX_SLOT_SAMPLE + n` : le sample `samples/NN.wav` (n de 1 à 99).
pub const MIX_SLOT_SAMPLE: u32 = 100;

/// Le nom, dans le Mix, du fichier du slot `slot`, et s'il est audio.
fn fichier_du_slot(slot: u32) -> Option<(String, bool)> {
    match slot {
        MIX_SLOT_MIX_JSON => Some(("mix.json".to_owned(), false)),
        s if s >= MIX_SLOT_STEM && s < MIX_SLOT_STEM + (3 * STEM_EXTENSIONS.len()) as u32 => {
            let i = (s - MIX_SLOT_STEM) as usize;
            let noms = stem_file_names(STEM_LANES[i % 3]);
            Some((noms[i / 3].clone(), true))
        }
        s if s > MIX_SLOT_CHART && s <= MIX_SLOT_CHART + Difficulty::ALL.len() as u32 => {
            let d = Difficulty::ALL[(s - MIX_SLOT_CHART - 1) as usize];
            Some((chart_file_name(d), false))
        }
        s if s > MIX_SLOT_SAMPLE && s < MIX_SLOT_SAMPLE + 100 => {
            Some((format!("samples/{:02}.wav", s - MIX_SLOT_SAMPLE), true))
        }
        _ => None,
    }
}

/// Le Judge d'une Partie, sa Timeline et ses tampons.
pub struct Page {
    chart: Vec<u8>,
    /// Le JSON de la dernière erreur ([`rro_page_last_error`]).
    last_error: String,
    judge: Option<Judge>,
    notes: Vec<NoteMessage>,
    zones: Vec<ZoneMessage>,
    markers: Vec<MarkerMessage>,
    events: Box<[EventMessage]>,
    decoded: Vec<EngineEvent>,
    results: Box<[ResultMessage]>,
    commands: Box<[JudgeCommandMessage]>,
    state: StateMessage,
    fichier: Vec<u8>,
    mix: MemoryMixHeaders,
    mix_frames: f64,
    generateur: Generateur,
}

impl Page {
    fn new() -> Self {
        Self {
            chart: Vec::new(),
            last_error: String::new(),
            judge: None,
            notes: Vec::new(),
            zones: Vec::new(),
            markers: Vec::new(),
            events: vec![EventMessage::default(); EVENT_CAPACITY].into_boxed_slice(),
            decoded: Vec::with_capacity(EVENT_CAPACITY),
            results: vec![ResultMessage::default(); RESULT_CAPACITY].into_boxed_slice(),
            commands: vec![JudgeCommandMessage::default(); COMMAND_CAPACITY].into_boxed_slice(),
            state: StateMessage::default(),
            fichier: Vec::new(),
            mix: MemoryMixHeaders::new(),
            mix_frames: 0.0,
            generateur: Generateur::default(),
        }
    }

    fn chart_alloc(&mut self, len: usize) -> *mut u8 {
        self.chart = vec![0; len];
        self.chart.as_mut_ptr()
    }

    fn mix_alloc(&mut self, len: usize) -> *mut u8 {
        self.fichier = vec![0; len];
        self.fichier.as_mut_ptr()
    }

    fn mix_add(&mut self, slot: u32) -> Result<(), Erreur> {
        let octets = std::mem::take(&mut self.fichier);
        let (nom, audio) = fichier_du_slot(slot).ok_or_else(|| Erreur::slot_inconnu(slot))?;
        if audio {
            self.mix.insert_audio(&nom, probe_audio(&nom, &octets));
        } else {
            self.mix.insert_file(&nom, octets);
        }
        Ok(())
    }

    fn mix_validate(&mut self) -> Result<u32, Erreur> {
        let resultat = validate_mix(&mut self.mix);
        self.mix.clear();
        self.mix_frames = 0.0;
        let MixSummary {
            frames,
            difficulties,
        } = resultat?;
        self.mix_frames = frames as f64;
        Ok(difficulties
            .iter()
            .map(|d| 1 << Difficulty::ALL.iter().position(|x| x == d).unwrap_or(0))
            .sum())
    }

    fn create(&mut self, difficulty: u32, mix_frames: f64) -> Result<(), Erreur> {
        self.judge = None;
        self.notes.clear();
        self.zones.clear();
        self.markers.clear();
        self.state = StateMessage::default();
        let octets = std::mem::take(&mut self.chart);
        let difficulty = (difficulty as usize)
            .checked_sub(1)
            .and_then(|i| Difficulty::ALL.get(i).copied())
            .ok_or_else(|| Erreur::difficulte_inconnue(difficulty))?;
        let texte = String::from_utf8(octets).map_err(|_| Erreur::chart_non_utf8())?;
        if mix_frames.is_nan() || mix_frames < 0.0 {
            return Err(Erreur::duree_invalide(mix_frames));
        }
        let timeline =
            validate_chart(&texte, mix_frames as usize).map_err(|e| Erreur::chart(&e))?;
        let notes = playable_notes(&timeline);
        self.notes = notes.iter().map(NoteMessage::from).collect();
        self.zones = timeline.zones().iter().map(ZoneMessage::from).collect();
        self.markers = timeline
            .tempo_markers()
            .iter()
            .map(MarkerMessage::tempo)
            .chain(
                timeline
                    .sections()
                    .iter()
                    .enumerate()
                    .map(|(i, s)| MarkerMessage::section(i, s)),
            )
            .collect();
        self.judge = Some(Judge::new(notes, JudgeConfig::for_difficulty(difficulty)));
        self.update_state();
        Ok(())
    }

    fn update(&mut self, count: usize, position: f64) -> usize {
        self.state.result_count = 0;
        self.state.command_count = 0;
        let Some(judge) = self.judge.as_mut() else {
            return 0;
        };
        self.decoded.clear();
        self.decoded.extend(
            self.events[..count.min(EVENT_CAPACITY)]
                .iter()
                .filter_map(decode_event),
        );
        let results = judge.update(&self.decoded, position as i64);
        let commands = judge.take_commands();
        let n = results.len().min(RESULT_CAPACITY);
        for (slot, r) in self.results.iter_mut().zip(&results) {
            *slot = r.into();
        }
        let dropped = (results.len() - n) as u32;
        let c = commands.len().min(COMMAND_CAPACITY);
        for (slot, command) in self.commands.iter_mut().zip(&commands) {
            *slot = command.into();
        }
        self.update_state();
        self.state.result_count = n as u32;
        self.state.command_count = c as u32;
        self.state.results_dropped = self.state.results_dropped.saturating_add(dropped);
        n
    }

    /// 0, ou −1 en gardant l'erreur pour [`rro_page_last_error`].
    fn retour(&mut self, resultat: Result<(), Erreur>) -> i32 {
        match resultat {
            Ok(()) => 0,
            Err(erreur) => {
                self.last_error = erreur.json();
                -1
            }
        }
    }

    fn update_state(&mut self) {
        let Some(judge) = self.judge.as_ref() else {
            return;
        };
        let s = &mut self.state;
        s.score = judge.score() as f64;
        s.streak = judge.streak();
        s.best_streak = judge.best_streak();
        s.multiplier = judge.multiplier();
        s.euphoria_segments = judge.euphoria_segments();
        s.euphoria_active = u32::from(judge.euphoria_active());
        s.euphoria_beats_left = judge.euphoria_beats_left();
        s.euphoria_phrase = phrase_code(judge.euphoria_phrase());
        s.rewind_charges = judge.rewind_charges();
        s.replaying = u32::from(judge.replaying());
    }
}

/// Crée une façade, sans Judge jusqu'à [`rro_page_create`].
#[no_mangle]
pub extern "C" fn rro_page_new() -> *mut Page {
    Box::into_raw(Box::new(Page::new()))
}

/// Libère une façade créée par [`rro_page_new`].
///
/// # Safety
/// `page` vient de [`rro_page_new`] et n'est plus utilisée ensuite.
#[no_mangle]
pub unsafe extern "C" fn rro_page_free(page: *mut Page) {
    if !page.is_null() {
        drop(unsafe { Box::from_raw(page) });
    }
}

/// Réserve `len` octets pour le Chart et renvoie où les écrire. Le pointeur reste valable jusqu'à
/// [`rro_page_create`].
///
/// # Safety
/// `page` vient de [`rro_page_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_page_chart_alloc(page: *mut Page, len: u32) -> *mut u8 {
    unsafe { &mut *page }.chart_alloc(len as usize)
}

/// Parse le Chart réservé, pour un Mix de `mix_frames` frames, et crée le Judge de `difficulty`
/// (1 à 5 : Beginner à Expert). Renvoie 0, ou −1 avec l'erreur de [`rro_page_last_error`] :
/// la façade n'a alors ni Judge ni Timeline. Le Chart réservé est consommé dans les deux cas.
///
/// # Safety
/// `page` vient de [`rro_page_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_page_create(page: *mut Page, difficulty: u32, mix_frames: f64) -> i32 {
    let page = unsafe { &mut *page };
    match page.create(difficulty, mix_frames) {
        Ok(()) => 0,
        Err(erreur) => {
            page.last_error = erreur.json();
            -1
        }
    }
}

/// La dernière erreur, en JSON et en UTF-8 : son code, ses paramètres et un message de secours
/// (`docs/web/page.md`, « Errors ») ; sa longueur est [`rro_page_last_error_len`].
///
/// # Safety
/// `page` vient de [`rro_page_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_page_last_error(page: *const Page) -> *const u8 {
    unsafe { &*page }.last_error.as_ptr()
}

/// Longueur en octets de [`rro_page_last_error`].
///
/// # Safety
/// `page` vient de [`rro_page_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_page_last_error_len(page: *const Page) -> u32 {
    unsafe { &*page }.last_error.len() as u32
}

/// Les Notes jugées, dans l'ordre du Judge : leur index est celui des jugements.
///
/// # Safety
/// `page` vient de [`rro_page_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_page_notes(page: *const Page) -> *const NoteMessage {
    unsafe { &*page }.notes.as_ptr()
}

/// Nombre de [`rro_page_notes`].
///
/// # Safety
/// `page` vient de [`rro_page_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_page_note_count(page: *const Page) -> u32 {
    unsafe { &*page }.notes.len() as u32
}

/// Les Zones du Chart, triées par début.
///
/// # Safety
/// `page` vient de [`rro_page_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_page_zones(page: *const Page) -> *const ZoneMessage {
    unsafe { &*page }.zones.as_ptr()
}

/// Nombre de [`rro_page_zones`].
///
/// # Safety
/// `page` vient de [`rro_page_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_page_zone_count(page: *const Page) -> u32 {
    unsafe { &*page }.zones.len() as u32
}

/// Les Markers : ceux de tempo, puis les Sections, chacun trié par début.
///
/// # Safety
/// `page` vient de [`rro_page_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_page_markers(page: *const Page) -> *const MarkerMessage {
    unsafe { &*page }.markers.as_ptr()
}

/// Nombre de [`rro_page_markers`].
///
/// # Safety
/// `page` vient de [`rro_page_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_page_marker_count(page: *const Page) -> u32 {
    unsafe { &*page }.markers.len() as u32
}

/// Les [`EVENT_CAPACITY`] messages où la page copie les Engine Events à juger.
///
/// # Safety
/// `page` vient de [`rro_page_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_page_events(page: *mut Page) -> *mut EventMessage {
    unsafe { &mut *page }.events.as_mut_ptr()
}

/// Juge les `count` premiers Engine Events de [`rro_page_events`], dans l'ordre, puis clôt ce qui
/// est passé à la Song Position `position`. Écrit les jugements dans [`rro_page_results`] et les
/// commandes dans [`rro_page_commands`], et renvoie le nombre de jugements. Sans Judge, ne fait
/// rien. Les Engine Events inconnus sont ignorés.
///
/// # Safety
/// `page` vient de [`rro_page_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_page_update(page: *mut Page, count: u32, position: f64) -> u32 {
    unsafe { &mut *page }.update(count as usize, position) as u32
}

/// Les jugements du dernier [`rro_page_update`] ([`RESULT_CAPACITY`] places).
///
/// # Safety
/// `page` vient de [`rro_page_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_page_results(page: *const Page) -> *const ResultMessage {
    unsafe { &*page }.results.as_ptr()
}

/// Les commandes du dernier [`rro_page_update`] ([`COMMAND_CAPACITY`] places), dans l'ordre.
///
/// # Safety
/// `page` vient de [`rro_page_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_page_commands(page: *const Page) -> *const JudgeCommandMessage {
    unsafe { &*page }.commands.as_ptr()
}

/// L'état du Judge après le dernier [`rro_page_update`].
///
/// # Safety
/// `page` vient de [`rro_page_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_page_state(page: *const Page) -> *const StateMessage {
    &unsafe { &*page }.state
}

/// Réserve `len` octets pour un fichier du Mix à valider et renvoie où les écrire. Le pointeur
/// reste valable jusqu'à [`rro_page_mix_add`].
///
/// # Safety
/// `page` vient de [`rro_page_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_page_mix_alloc(page: *mut Page, len: u32) -> *mut u8 {
    unsafe { &mut *page }.mix_alloc(len as usize)
}

/// Ajoute au Mix à valider le fichier réservé, sous le slot `slot` (`MIX_SLOT_*`) : un fichier
/// audio n'en garde que l'en-tête. Renvoie 0, ou −1 pour un slot inconnu, avec l'erreur de
/// [`rro_page_last_error`]. Le fichier réservé est consommé dans les deux cas.
///
/// # Safety
/// `page` vient de [`rro_page_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_page_mix_add(page: *mut Page, slot: u32) -> i32 {
    let page = unsafe { &mut *page };
    match page.mix_add(slot) {
        Ok(()) => 0,
        Err(erreur) => {
            page.last_error = erreur.json();
            -1
        }
    }
}

/// Valide le Mix ajouté par [`rro_page_mix_add`], par les règles du chargement. Renvoie le masque
/// de ses Difficultés (bit `d − 1` pour la Difficulté `d`), ou −1 avec l'erreur de
/// [`rro_page_last_error`]. Les fichiers ajoutés sont oubliés dans les deux cas.
///
/// # Safety
/// `page` vient de [`rro_page_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_page_mix_validate(page: *mut Page) -> i32 {
    let page = unsafe { &mut *page };
    match page.mix_validate() {
        Ok(masque) => masque as i32,
        Err(erreur) => {
            page.last_error = erreur.json();
            -1
        }
    }
}

/// La durée, en frames, du dernier Mix validé par [`rro_page_mix_validate`] ; 0 s'il a été refusé.
///
/// # Safety
/// `page` vient de [`rro_page_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_page_mix_frames(page: *const Page) -> f64 {
    unsafe { &*page }.mix_frames
}

/// Réserve un Stem de `frames` frames et renvoie où écrire son PCM : stéréo entrelacée à 48 kHz,
/// soit 2 × `frames` `f32`. Le pointeur reste valable jusqu'à [`rro_page_stem_add`].
///
/// # Safety
/// `page` vient de [`rro_page_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_page_stem_alloc(page: *mut Page, frames: u32) -> *mut f32 {
    unsafe { &mut *page }.generateur.stem_alloc(frames as usize)
}

/// Ajoute le Stem réservé à la Lane `lane` (0 à 2 : green, blue, red) : seul son mono réduit est
/// gardé. L'analyse précédente est oubliée. Renvoie 0, ou −1 avec l'erreur de
/// [`rro_page_last_error`].
///
/// # Safety
/// `page` vient de [`rro_page_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_page_stem_add(page: *mut Page, lane: u32) -> i32 {
    let page = unsafe { &mut *page };
    let resultat = page.generateur.stem_add(lane);
    page.retour(resultat)
}

/// Analyse les trois Stems, au BPM `bpm` ou, à 0, au tempo détecté dans red. Les Stems sont
/// libérés après une analyse réussie, et gardés après un refus. Renvoie 0, ou −1 avec l'erreur de
/// [`rro_page_last_error`].
///
/// # Safety
/// `page` vient de [`rro_page_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_page_analyse(page: *mut Page, bpm: f64) -> i32 {
    let page = unsafe { &mut *page };
    let resultat = page.generateur.analyser(bpm);
    page.retour(resultat)
}

/// Impose le BPM de l'analyse : immédiat. Renvoie 0, ou −1 avec l'erreur de
/// [`rro_page_last_error`], l'ancien BPM restant en place.
///
/// # Safety
/// `page` vient de [`rro_page_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_page_analyse_set_bpm(page: *mut Page, bpm: f64) -> i32 {
    let page = unsafe { &mut *page };
    let resultat = page.generateur.changer_bpm(bpm);
    page.retour(resultat)
}

/// Le BPM de l'analyse, détecté ou imposé ; 0 sans analyse.
///
/// # Safety
/// `page` vient de [`rro_page_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_page_analyse_bpm(page: *mut Page) -> f64 {
    unsafe { &*page }.generateur.bpm()
}

/// 1 si les temps détectés s'écartent d'un tempo constant : le BPM est à vérifier.
///
/// # Safety
/// `page` vient de [`rro_page_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_page_analyse_unstable(page: *mut Page) -> u32 {
    u32::from(unsafe { &*page }.generateur.tempo_instable())
}

/// Génère le Chart de la Difficulté `difficulty` (1 à 5 : Beginner à Expert), à lire dans
/// [`rro_page_chart_text`]. Renvoie 0, ou −1 avec l'erreur de [`rro_page_last_error`].
///
/// # Safety
/// `page` vient de [`rro_page_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_page_chart_generate(page: *mut Page, difficulty: u32) -> i32 {
    let page = unsafe { &mut *page };
    let resultat = page.generateur.generer(difficulty);
    page.retour(resultat)
}

/// Le texte de `chart_<difficulté>.json` du dernier [`rro_page_chart_generate`], en UTF-8 ; sa
/// longueur est [`rro_page_chart_text_len`].
///
/// # Safety
/// `page` vient de [`rro_page_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_page_chart_text(page: *mut Page) -> *const u8 {
    unsafe { &*page }.generateur.chart.as_ptr()
}

/// Longueur en octets de [`rro_page_chart_text`].
///
/// # Safety
/// `page` vient de [`rro_page_new`].
#[no_mangle]
pub unsafe extern "C" fn rro_page_chart_text_len(page: *mut Page) -> u32 {
    unsafe { &*page }.generateur.chart.len() as u32
}
