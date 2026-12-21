//! Le Chart généré, comparé à `tools/auto-chart.py` (docs/import/auto-chart.md).

#[path = "chart_genere/morceaux.rs"]
mod morceaux;

use std::collections::BTreeMap;
use std::path::Path;

use flacenc::component::BitRepr;
use flacenc::error::Verify;
use morceaux::{Morceau, ACCELERE, CHANSON, COURT, INSTRUMENTAL, REFERENCES, SR};
use rro_adapters::validate_chart;
use rro_core::Difficulty;
use rro_import::chart_genere::{Analyse, ErreurAnalyse, StemMono};
use serde_json::Value;

const DIFFICULTES: [Difficulty; 5] = Difficulty::ALL;

fn mono(m: &Morceau) -> [StemMono; 3] {
    m.stems().map(|s| {
        let pcm: Vec<f32> = s.iter().map(|&x| f32::from(x) / 32768.0).collect();
        StemMono::depuis_stereo(&pcm)
    })
}

fn analyser(m: &Morceau, bpm: Option<f64>) -> Result<Analyse, ErreurAnalyse> {
    let [green, blue, red] = mono(m);
    Analyse::nouvelle(&green, &blue, &red, bpm)
}

fn frames(m: &Morceau) -> usize {
    m.secondes * SR
}

fn reference(m: &Morceau, d: Difficulty) -> Value {
    let chemin = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/chart_genere/references")
        .join(m.nom)
        .join(format!("chart_{}.json", d.name()));
    serde_json::from_str(&std::fs::read_to_string(chemin).unwrap()).unwrap()
}

/// Le nombre d'éléments de chaque type, Notes et Zones.
fn comptes(chart: &Value) -> BTreeMap<String, usize> {
    let mut n = BTreeMap::new();
    for tableau in ["notes", "zones"] {
        for x in chart[tableau].as_array().unwrap() {
            *n.entry(format!("{tableau} {}", x["type"].as_str().unwrap()))
                .or_default() += 1;
        }
    }
    n
}

fn sections(chart: &Value) -> Vec<&str> {
    let markers = chart["markers"].as_array().unwrap();
    markers.iter().filter_map(|m| m["name"].as_str()).collect()
}

/// La part des éléments d'`attendu` retrouvés dans `obtenu`, identiques aux temps près (10 ms).
fn part_retrouvee(attendu: &Value, obtenu: &Value, tableau: &str) -> f64 {
    let sans_temps = |x: &Value| {
        let mut o = x.as_object().unwrap().clone();
        o.remove("start_us");
        o.remove("end_us");
        o
    };
    let proche = |a: &Value, b: &Value| match (a.as_i64(), b.as_i64()) {
        (Some(a), Some(b)) => (a - b).abs() <= 10_000,
        (a, b) => a == b,
    };
    let attendus = attendu[tableau].as_array().unwrap();
    let obtenus = obtenu[tableau].as_array().unwrap();
    let trouves = attendus.iter().filter(|a| {
        obtenus.iter().any(|b| {
            proche(&a["start_us"], &b["start_us"])
                && proche(&a["end_us"], &b["end_us"])
                && sans_temps(a) == sans_temps(b)
        })
    });
    trouves.count() as f64 / attendus.len().max(1) as f64
}

/// Compare les cinq Charts d'`analyse` à ceux du script Python, que donne `attendu`.
fn comparer(nom: &str, analyse: &Analyse, frames: usize, attendu: impl Fn(Difficulty) -> Value) {
    for d in DIFFICULTES {
        let cas = format!("{nom} {}", d.name());
        let json = analyse.chart(d);
        validate_chart(&json, frames).unwrap_or_else(|e| panic!("{cas} : {e}"));
        let obtenu: Value = serde_json::from_str(&json).unwrap();
        let attendu = attendu(d);
        let tempo = |c: &Value, champ: &str| c["markers"][0][champ].as_f64().unwrap();
        let bpm = |c: &Value| 60e6 / tempo(c, "beat_us");
        assert!((bpm(&obtenu) - bpm(&attendu)).abs() <= 0.1, "{cas} : BPM");
        let phase = tempo(&obtenu, "start_us") - tempo(&attendu, "start_us");
        assert!(
            phase.abs() <= 10_000.0,
            "{cas} : phase décalée de {phase} µs"
        );
        assert_eq!(sections(&obtenu), sections(&attendu), "{cas}");
        let (o, a) = (comptes(&obtenu), comptes(&attendu));
        assert!(o.keys().eq(a.keys()), "{cas} : {o:?}, attendu {a:?}");
        for (genre, &n) in &a {
            let ecart = o[genre].abs_diff(n) as f64;
            assert!(
                ecart <= (n as f64 * 0.05).max(1.0),
                "{cas}, {genre} : {} au lieu de {n}",
                o[genre]
            );
        }
        for tableau in ["notes", "zones"] {
            let part = part_retrouvee(&attendu, &obtenu, tableau);
            println!("{cas} : {tableau} retrouvées à {:.1} %", part * 100.0);
            assert!(part >= 0.9, "{cas} : {tableau} retrouvées à {part}");
        }
    }
}

#[test]
fn chanson_comme_le_script_python() {
    let a = analyser(&CHANSON, None).unwrap();
    assert!(!a.tempo_instable());
    comparer(CHANSON.nom, &a, frames(&CHANSON), |d| {
        reference(&CHANSON, d)
    });
}

/// Un Mix sans voix. Le tempo est détecté au double, comme par le script : au joueur de corriger.
#[test]
fn instrumental_comme_le_script_python() {
    let a = analyser(&INSTRUMENTAL, None).unwrap();
    comparer(INSTRUMENTAL.nom, &a, frames(&INSTRUMENTAL), |d| {
        reference(&INSTRUMENTAL, d)
    });
}

#[test]
fn mix_de_30_secondes_comme_le_script_python() {
    let a = analyser(&COURT, None).unwrap();
    comparer(COURT.nom, &a, frames(&COURT), |d| reference(&COURT, d));
}

/// Corriger le BPM donne les mêmes Charts que l'imposer dès l'analyse.
#[test]
fn bpm_impose_ou_corrige() {
    let mut corrigee = analyser(&INSTRUMENTAL, None).unwrap();
    corrigee.changer_bpm(93.7).unwrap();
    let imposee = analyser(&INSTRUMENTAL, Some(93.7)).unwrap();
    assert_eq!(corrigee.bpm(), 93.7);
    for d in DIFFICULTES {
        let json = corrigee.chart(d);
        assert_eq!(json, imposee.chart(d));
        validate_chart(&json, frames(&INSTRUMENTAL)).unwrap();
    }
}

#[test]
fn tempo_instable_signale() {
    let mut a = analyser(&ACCELERE, None).unwrap();
    assert!(a.tempo_instable());
    // Le constat porte sur le Song : un BPM corrigé ne le lève pas.
    a.changer_bpm(112.0).unwrap();
    assert!(a.tempo_instable());
    for d in DIFFICULTES {
        validate_chart(&a.chart(d), frames(&ACCELERE)).unwrap();
    }
}

#[test]
fn silence_sans_tempo() {
    let s = StemMono::depuis_stereo(&vec![0.0; 30 * SR * 2]);
    let e = Analyse::nouvelle(&s, &s, &s, None).err();
    assert_eq!(e, Some(ErreurAnalyse::TempoIntrouvable));
    // Avec un BPM imposé, des Charts valides, même sans rien à jouer.
    let a = Analyse::nouvelle(&s, &s, &s, Some(120.0)).unwrap();
    for d in DIFFICULTES {
        validate_chart(&a.chart(d), 30 * SR).unwrap();
    }
}

#[test]
fn entrees_refusees() {
    let s = StemMono::depuis_stereo(&vec![0.0; SR * 2]);
    let long = StemMono::depuis_stereo(&vec![0.0; 2 * SR * 2]);
    let essai = |red: &StemMono, bpm| Analyse::nouvelle(&s, &s, red, Some(bpm)).err();
    assert_eq!(essai(&s, 120.0), Some(ErreurAnalyse::TropCourt));
    assert_eq!(essai(&long, 120.0), Some(ErreurAnalyse::DureesDifferentes));
    for bpm in [0.0, -1.0, f64::NAN, f64::INFINITY, 5.0, 2000.0] {
        assert_eq!(essai(&s, bpm), Some(ErreurAnalyse::BpmInvalide), "{bpm}");
    }
}

/// Un BPM imposé, si loin soit-il du vrai, donne toujours des Charts que le moteur accepte ; les
/// BPM bas ne laissent que quelques mesures.
#[test]
fn tout_bpm_impose_donne_des_charts_valides() {
    let mut a = analyser(&COURT, None).unwrap();
    for bpm in (20..=400).step_by(4) {
        a.changer_bpm(f64::from(bpm)).unwrap();
        for d in DIFFICULTES {
            validate_chart(&a.chart(d), frames(&COURT))
                .unwrap_or_else(|e| panic!("{bpm} BPM, {} : {e}", d.name()));
        }
    }
}

/// Un BPM refusé laisse la grille en place.
#[test]
fn bpm_refuse_sans_effet() {
    let mut a = analyser(&COURT, None).unwrap();
    let avant = (a.bpm(), a.chart(Difficulty::Expert));
    assert_eq!(a.changer_bpm(0.0), Err(ErreurAnalyse::BpmInvalide));
    assert_eq!((a.bpm(), a.chart(Difficulty::Expert)), avant);
}

/// De vrais Mix, hors du repo : `RRO_MIXES` contient un dossier par Mix, avec ses Stems FLAC et les
/// Charts que `tools/auto-chart.py` vient d'y écrire.
#[test]
#[ignore = "demande de vrais Mix dans RRO_MIXES"]
fn vrais_mix_comme_le_script_python() {
    use rro_adapters::SymphoniaDecoder;
    use rro_core::ports::AudioDecoder;
    let racine = std::env::var("RRO_MIXES").expect("RRO_MIXES : le dossier des Mix");
    for mix in std::fs::read_dir(racine).unwrap() {
        let mix = mix.unwrap().path();
        let mut n = 0;
        let [green, blue, red] = ["green", "blue", "red"].map(|s| {
            let audio = SymphoniaDecoder
                .decode(&mix.join(format!("{s}.flac")))
                .unwrap();
            n = audio.samples.len() / 2;
            StemMono::depuis_stereo(&audio.samples)
        });
        let debut = std::time::Instant::now();
        let a = Analyse::nouvelle(&green, &blue, &red, None).unwrap();
        println!(
            "{} : {} BPM, instable : {}, {:?}",
            mix.display(),
            a.bpm(),
            a.tempo_instable(),
            debut.elapsed()
        );
        comparer(&mix.display().to_string(), &a, n, |d| {
            let texte = std::fs::read_to_string(mix.join(format!("chart_{}.json", d.name())));
            serde_json::from_str(&texte.unwrap()).unwrap()
        });
    }
}

/// Écrit les Stems des morceaux de référence dans `RRO_STEMS`, pour refaire les références :
/// voir docs/import/auto-chart.md.
#[test]
#[ignore = "outil : écrit les Stems des références dans RRO_STEMS"]
fn ecrire_les_stems() {
    let racine = std::env::var("RRO_STEMS").expect("RRO_STEMS : le dossier où écrire");
    for m in REFERENCES {
        let dossier = Path::new(&racine).join(m.nom);
        std::fs::create_dir_all(&dossier).unwrap();
        for (nom, stem) in ["green", "blue", "red"].iter().zip(m.stems()) {
            let echantillons: Vec<i32> = stem.iter().map(|&x| i32::from(x)).collect();
            let config = flacenc::config::Encoder::default().into_verified().unwrap();
            let source = flacenc::source::MemSource::from_samples(&echantillons, 2, 16, SR);
            let flux =
                flacenc::encode_with_fixed_block_size(&config, source, config.block_size).unwrap();
            let mut sink = flacenc::bitsink::ByteSink::new();
            flux.write(&mut sink).unwrap();
            std::fs::write(dossier.join(format!("{nom}.flac")), sink.as_slice()).unwrap();
        }
    }
}
