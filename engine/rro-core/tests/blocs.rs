//! Seam : `Renderer::render` avec des tailles de buffer quelconques (PRD M1, CA-8).
//!
//! Propriété : pour les mêmes commandes appliquées à la même Output Clock, le PCM rendu ne dépend
//! pas de la découpe en buffers. Les deux rendus viennent du même binaire, donc la comparaison se fait au bit près.

use rro_core::{
    Command, Mix, OverrideSource, Renderer, RendererConfig, Stem, TransportCommand, TransportState,
    TurntableState,
};

const PREROLL: i64 = 300;
const MIX_FRAMES: usize = 12_000;

/// Stems en rampes distinctes : une frame décalée change le PCM.
fn mix_rampes() -> Mix {
    let rampe = |pente: f32| {
        Stem::from_interleaved(
            (0..MIX_FRAMES * 2)
                .map(|i| ((i / 2) as f32 * pente).sin())
                .collect(),
        )
    };
    Mix::new(rampe(0.001), rampe(0.0037), rampe(0.011))
}

/// Commande `Input` qui ne porte que la position du Crossfader.
const fn fader(x: f32) -> Command {
    Command::Input(TurntableState {
        platter_speed: 0.0,
        buttons: 0,
        crossfader: x,
        effects_dial: 0.0,
        timestamp_us: 0,
    })
}

/// Pré-roll, lecture, Crossfader (lissé), pause, reprise, seek en arrière, seek au-delà de la fin,
/// relance depuis Ended.
const COMMANDES: &[(i64, Command)] = &[
    (0, Command::Transport(TransportCommand::Play)),
    (777, fader(-1.0)),
    (2_050, fader(-0.9)),
    (
        2_600,
        Command::CrossfaderOverride {
            source: OverrideSource::Centre,
            target: Some(0.0),
        },
    ),
    (3_001, Command::Transport(TransportCommand::Pause)),
    (3_500, fader(1.0)),
    (4_517, Command::Transport(TransportCommand::Play)),
    (6_203, Command::Transport(TransportCommand::Seek(1_234))),
    (
        6_500,
        Command::CrossfaderOverride {
            source: OverrideSource::Centre,
            target: None,
        },
    ),
    (7_001, fader(0.3)),
    (9_999, Command::Transport(TransportCommand::Seek(50_000))),
    (10_400, Command::Transport(TransportCommand::Seek(9_000))),
];
const TOTAL_FRAMES: usize = 16_000;

/// Rend `TOTAL_FRAMES` frames en buffers dont les tailles parcourent `tailles` en boucle.
/// Un buffer est coupé à l'`at` d'une commande pour qu'elle s'applique à la même Output Clock.
fn rendre(tailles: &[usize]) -> Vec<f32> {
    let mut renderer = Renderer::new(RendererConfig {
        preroll_frames: PREROLL,
        ..RendererConfig::default()
    });
    renderer.load(mix_rampes());
    let mut out = vec![f32::NAN; TOTAL_FRAMES * 2];
    let mut debut = 0usize;
    let mut commandes = COMMANDES.iter().peekable();
    for &taille in tailles.iter().cycle() {
        if debut == TOTAL_FRAMES {
            break;
        }
        while let Some((_, commande)) = commandes.next_if(|(at, _)| *at as usize <= debut) {
            renderer.apply(*commande);
        }
        let prochaine = commandes
            .peek()
            .map_or(TOTAL_FRAMES, |(at, _)| *at as usize);
        let fin = (debut + taille).min(prochaine).min(TOTAL_FRAMES);
        renderer.render(&mut out[debut * 2..fin * 2]);
        debut = fin;
    }
    assert_eq!(renderer.snapshot().output_clock_frames, TOTAL_FRAMES as i64);
    assert_eq!(renderer.snapshot().state, TransportState::Ended);
    out
}

fn assert_identiques(reference: &[f32], autre: &[f32], tailles: &[usize]) {
    let premiere = reference
        .iter()
        .zip(autre)
        .position(|(a, b)| a.to_bits() != b.to_bits());
    assert_eq!(
        premiere.map(|i| i / 2),
        None,
        "blocs {tailles:?} : PCM différent du rendu en blocs de 128 à partir de cette frame"
    );
}

#[test]
fn le_pcm_ne_depend_pas_de_la_taille_des_buffers() {
    let reference = rendre(&[128]);
    for tailles in [
        &[37, 500, 4096, 5000][..],
        &[1][..],
        &[5000][..],
        &[7, 4096, 129, 64, 1, 4097][..],
    ] {
        assert_identiques(&reference, &rendre(tailles), tailles);
    }
}
