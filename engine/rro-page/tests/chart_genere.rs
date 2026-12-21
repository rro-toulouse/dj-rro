//! Seam : le Chart généré par l'API C de `rro-page` (ADR 0016). Les règles de génération sont
//! vérifiées dans `rro-import` ; ce test vérifie le passage des Stems, du BPM et des Charts.

mod common;

#[path = "../../rro-import/tests/chart_genere/morceaux.rs"]
#[allow(dead_code)] // Un seul des morceaux de référence sert ici.
mod morceaux;

use common::Facade;
use morceaux::{COURT, SR};
use rro_core::Difficulty;
use rro_import::chart_genere::{Analyse, StemMono};
use rro_page::*;
use serde_json::{json, Value};

/// Les Stems du Mix de référence, en PCM stéréo entrelacé.
fn stems() -> [Vec<f32>; 3] {
    COURT
        .stems()
        .map(|s| s.iter().map(|&x| f32::from(x) / 32768.0).collect())
}

fn ajouter(f: &Facade, lane: u32, pcm: &[f32]) -> i32 {
    let ptr = unsafe { rro_page_stem_alloc(f.0, (pcm.len() / 2) as u32) };
    unsafe { std::ptr::copy_nonoverlapping(pcm.as_ptr(), ptr, pcm.len()) };
    unsafe { rro_page_stem_add(f.0, lane) }
}

fn charger(f: &Facade, stems: &[Vec<f32>; 3]) {
    for (lane, pcm) in stems.iter().enumerate() {
        assert_eq!(ajouter(f, lane as u32, pcm), 0);
    }
}

fn chart(f: &Facade, difficulte: u32) -> String {
    assert_eq!(unsafe { rro_page_chart_generate(f.0, difficulte) }, 0);
    let octets = unsafe {
        std::slice::from_raw_parts(
            rro_page_chart_text(f.0),
            rro_page_chart_text_len(f.0) as usize,
        )
    };
    String::from_utf8(octets.to_vec()).expect("Chart en UTF-8")
}

fn code(f: &Facade, retour: i32) -> (String, Value) {
    assert_eq!(retour, -1);
    f.code()
}

/// La façade donne, à l'octet près, les Charts de `rro-import` ; le moteur les charge.
#[test]
fn les_charts_de_la_facade_sont_ceux_du_generateur() {
    let stems = stems();
    let [green, blue, red] = [0, 1, 2].map(|i| StemMono::depuis_stereo(&stems[i]));
    let mut attendue = Analyse::nouvelle(&green, &blue, &red, None).unwrap();

    let mut f = Facade::new();
    charger(&f, &stems);
    assert_eq!(unsafe { rro_page_analyse(f.0, 0.0) }, 0);
    assert_eq!(unsafe { rro_page_analyse_bpm(f.0) }, attendue.bpm());
    assert_eq!(unsafe { rro_page_analyse_unstable(f.0) }, 0);
    for (i, d) in Difficulty::ALL.into_iter().enumerate() {
        let obtenu = chart(&f, i as u32 + 1);
        assert_eq!(obtenu, attendue.chart(d));
        f.creer(
            obtenu.as_bytes(),
            i as u32 + 1,
            (COURT.secondes * SR) as f64,
        )
        .unwrap();
    }

    // Corriger le BPM ne demande pas de redonner les Stems.
    assert_eq!(unsafe { rro_page_analyse_set_bpm(f.0, 55.0) }, 0);
    attendue.changer_bpm(55.0).unwrap();
    assert_eq!(unsafe { rro_page_analyse_bpm(f.0) }, 55.0);
    assert_eq!(chart(&f, 5), attendue.chart(Difficulty::Expert));
}

/// Sans tempo détectable, les Stems restent : la page redemande l'analyse avec un BPM.
#[test]
fn tempo_introuvable_puis_bpm_impose() {
    let f = Facade::new();
    let silence = vec![0.0f32; 30 * SR * 2];
    charger(&f, &[silence.clone(), silence.clone(), silence]);
    let e = code(&f, unsafe { rro_page_analyse(f.0, 0.0) });
    assert_eq!(e, ("TempoIntrouvable".to_owned(), json!({})));
    assert_eq!(unsafe { rro_page_analyse_bpm(f.0) }, 0.0);
    assert_eq!(unsafe { rro_page_analyse(f.0, 120.0) }, 0);
    assert_eq!(unsafe { rro_page_analyse_bpm(f.0) }, 120.0);
}

#[test]
fn refus_avec_leur_code() {
    let f = Facade::new();
    let seconde = vec![0.0f32; SR * 2];
    let c = |retour| code(&f, retour).0;

    assert_eq!(c(ajouter(&f, 3, &seconde)), "LaneInconnue");
    assert_eq!(
        c(unsafe { rro_page_chart_generate(f.0, 1) }),
        "AnalyseAbsente"
    );
    assert_eq!(
        c(unsafe { rro_page_analyse_set_bpm(f.0, 120.0) }),
        "AnalyseAbsente"
    );
    assert_eq!(ajouter(&f, 0, &seconde), 0);
    let e = code(&f, unsafe { rro_page_analyse(f.0, 120.0) });
    assert_eq!(e, ("StemManquant".to_owned(), json!({ "lane": 1 })));
    assert_eq!(ajouter(&f, 1, &seconde), 0);
    assert_eq!(ajouter(&f, 2, &vec![0.0; 2 * SR * 2]), 0);
    assert_eq!(
        c(unsafe { rro_page_analyse(f.0, 120.0) }),
        "StemsDeDureesDifferentes"
    );
    assert_eq!(ajouter(&f, 2, &seconde), 0);
    let e = code(&f, unsafe { rro_page_analyse(f.0, 5.0) });
    assert_eq!(e, ("BpmInvalide".to_owned(), json!({ "bpm": 5.0 })));
    assert_eq!(c(unsafe { rro_page_analyse(f.0, 120.0) }), "MixTropCourt");

    let f = Facade::new();
    charger(&f, &stems());
    assert_eq!(unsafe { rro_page_analyse(f.0, 0.0) }, 0);
    assert_eq!(
        code(&f, unsafe { rro_page_chart_generate(f.0, 6) }).0,
        "DifficulteInconnue"
    );
    // Un nouveau Stem commence un autre Mix : l'analyse précédente ne vaut plus.
    assert_eq!(ajouter(&f, 0, &seconde), 0);
    assert_eq!(
        code(&f, unsafe { rro_page_chart_generate(f.0, 1) }).0,
        "AnalyseAbsente"
    );
}
