//! Calcul sur le cercle d'un dial d'effets, qui tourne sans fin.

/// Écart signé de `b` à `a` sur un cercle de `positions`, dans [−positions/2 ; positions/2[.
pub(crate) fn delta(a: i32, b: i32, positions: i32) -> i32 {
    (a - b + positions / 2).rem_euclid(positions) - positions / 2
}

/// Médiane circulaire des `N` dernières positions.
#[derive(Debug, Clone)]
pub(crate) struct CircularMedian<const N: usize> {
    positions: i32,
    recent: [i32; N],
    len: usize,
    next: usize,
}

impl<const N: usize> CircularMedian<N> {
    pub(crate) fn new(positions: i32) -> Self {
        Self {
            positions,
            recent: [0; N],
            len: 0,
            next: 0,
        }
    }

    /// Ajoute `raw` et renvoie l'écart à `pivot` de la médiane : chaque position est vue comme un
    /// écart à `pivot`.
    pub(crate) fn push(&mut self, raw: i32, pivot: i32) -> i32 {
        self.recent[self.next] = raw;
        self.next = (self.next + 1) % N;
        self.len = (self.len + 1).min(N);
        let mut deltas = [0i32; N];
        for (d, &position) in deltas.iter_mut().zip(&self.recent[..self.len]) {
            *d = delta(position, pivot, self.positions);
        }
        let deltas = &mut deltas[..self.len];
        deltas.sort_unstable();
        deltas[self.len / 2]
    }
}
