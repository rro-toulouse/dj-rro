"""Aides communes aux scripts d'assets (ADR 0011) : nommage, biseau et matériau repère."""

import bpy


def nommer(objet, nom):
    """Donne au maillage et à l'objet le nom de l'asset (préfixe SM_)."""
    objet.name = nom
    objet.data.name = nom


def biseauter(objet, largeur, segments=2):
    """Biseau sur les arêtes vives, appliqué à l'export."""
    biseau = objet.modifiers.new("Biseau", "BEVEL")
    biseau.width = largeur
    biseau.segments = segments
    biseau.limit_method = "ANGLE"


def materiau_repere(objet, nom):
    """Matériau repère `nom` (préfixe M_) : le front web le remplace par le matériau du thème."""
    materiau = bpy.data.materials.new(nom)
    materiau.use_nodes = True
    bsdf = next(n for n in materiau.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (0.02, 0.02, 0.03, 1.0)
    bsdf.inputs["Emission Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    bsdf.inputs["Emission Strength"].default_value = 2.0
    objet.data.materials.append(materiau)


# --- Style néon (docs/art/notes.md §1.2 et §1.3, #227) -------------------------------------------
# Les fiches donnent les cotes dans le repère des fiches (X en travers, Y vers le haut, Z vers
# l'horizon), celui de la scène de M8 et M9. Un point écrit (x, y, z) dans build() est le point
# (−x, z, −y) de ce repère : un point des fiches (X, Y, Z) s'écrit donc (−X, −Z, Y) dans Blender, ce
# que fait `blender`. build_asset.orienter le passe ensuite dans le repère de Three.js.

SLOTS = ("M_Body", "M_Edge", "M_Fill", "M_Core")
BODY, EDGE, FILL, CORE = SLOTS


def blender(x, y, z):
    """Point des fiches (X, Y, Z) en coordonnées Blender."""
    return (-x, -z, y)


def aire(contour):
    """Aire signée d'un contour (u, v) : positive dans le sens trigonométrique."""
    return sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(contour, contour[1:] + contour[:1])) / 2


def retrait(contour, distance):
    """Contour décalé vers l'intérieur de `distance`, sommet par sommet (onglet), sens trigonométrique."""
    n = len(contour)
    resultat = []
    for i, (x, y) in enumerate(contour):
        normales = []
        for a, b in ((contour[i - 1], (x, y)), ((x, y), contour[(i + 1) % n])):
            dx, dy = b[0] - a[0], b[1] - a[1]
            longueur = (dx * dx + dy * dy) ** 0.5
            normales.append((-dy / longueur, dx / longueur))
        (ax, ay), (bx, by) = normales
        k = distance / (1 + ax * bx + ay * by)
        resultat.append((x + k * (ax + bx), y + k * (ay + by)))
    return resultat


class Maillage:
    """Faces posées une à une, chacune avec son slot ; `finir` crée l'objet de l'asset."""

    def __init__(self):
        import bmesh
        self.bm = bmesh.new()
        self.faces = []

    def sommets(self, points):
        """Sommets de points des fiches (X, Y, Z)."""
        return [self.bm.verts.new(blender(*p)) for p in points]

    def face(self, sommets, slot):
        self.faces.append((self.bm.faces.new(sommets), slot))

    def anneau(self, bas, haut, slot):
        """Quads entre deux boucles de même longueur."""
        n = len(bas)
        for i in range(n):
            j = (i + 1) % n
            self.face([bas[i], bas[j], haut[j], haut[i]], slot)

    def finir(self, nom):
        import bmesh
        utilises = [s for s in SLOTS if any(slot == s for _, slot in self.faces)]
        for face, slot in self.faces:
            face.material_index = utilises.index(slot)
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        maillage = bpy.data.meshes.new(nom)
        self.bm.to_mesh(maillage)
        self.bm.free()
        objet = bpy.data.objects.new(nom, maillage)
        bpy.context.collection.objects.link(objet)
        for slot in utilises:
            maillage.materials.append(materiau_slot(slot))
        return objet


def materiau_slot(nom):
    """Matériau repère d'un slot : le front web le peint selon le thème (web/src/art/neon.ts)."""
    materiau = bpy.data.materials.get(nom)
    if materiau is not None:
        return materiau
    materiau = bpy.data.materials.new(nom)
    materiau.use_nodes = True
    bsdf = next(n for n in materiau.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    sombre = nom == BODY
    bsdf.inputs["Base Color"].default_value = (0.02, 0.03, 0.05, 1.0) if sombre else (1.0, 1.0, 1.0, 1.0)
    bsdf.inputs["Emission Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    bsdf.inputs["Emission Strength"].default_value = 0.0 if sombre else (0.3 if nom == FILL else 2.0)
    return materiau


def prisme(m, contour, plan, bas, haut, chanfrein_bas=0.0, chanfrein_haut=0.0, chapeau_haut=True, corps=BODY):
    """Prisme d'un contour (u, v), de w = `bas` à w = `haut`, flancs droits en `corps` (M_Body).

    `plan(u, v, w)` rend le point des fiches. Les chanfreins à 45° des contours de chaque bout sont des
    arêtes lumineuses (M_Edge) ; les fonds sont en `corps`. Rend la boucle du dessus (le fond haut,
    à poser soi-même si `chapeau_haut` est faux).
    """
    if aire(contour) < 0:
        contour = list(reversed(contour))

    def boucle(points, w):
        return m.sommets([plan(u, v, w) for u, v in points])

    fond_bas = boucle(retrait(contour, chanfrein_bas), bas) if chanfrein_bas else None
    flanc_bas = boucle(contour, bas + chanfrein_bas)
    flanc_haut = boucle(contour, haut - chanfrein_haut)
    fond_haut = boucle(retrait(contour, chanfrein_haut), haut) if chanfrein_haut else flanc_haut
    if fond_bas:
        m.anneau(fond_bas, flanc_bas, EDGE)
    m.face(list(reversed(fond_bas or flanc_bas)), corps)
    m.anneau(flanc_bas, flanc_haut, corps)
    if chanfrein_haut:
        m.anneau(flanc_haut, fond_haut, EDGE)
    if chapeau_haut:
        m.face(fond_haut, corps)
    return fond_haut


def barre_coudee(points, largeur):
    """Contour (u, v) d'une barre de `largeur` le long d'une ligne brisée, coudée en onglet."""
    def normale(a, b):
        dx, dy = b[0] - a[0], b[1] - a[1]
        longueur = (dx * dx + dy * dy) ** 0.5
        return (-dy / longueur, dx / longueur)

    normales = [normale(a, b) for a, b in zip(points, points[1:])]
    d = largeur / 2

    def decale(i, cote):
        if i == 0:
            nx, ny = normales[0]
            k = d
        elif i == len(points) - 1:
            nx, ny = normales[-1]
            k = d
        else:
            (ax, ay), (bx, by) = normales[i - 1], normales[i]
            nx, ny = ax + bx, ay + by
            k = d / (1 + ax * bx + ay * by)
        return (points[i][0] + cote * k * nx, points[i][1] + cote * k * ny)

    gauche = [decale(i, 1) for i in range(len(points))]
    droite = [decale(i, -1) for i in range(len(points))]
    return gauche + list(reversed(droite))


def vers_le_haut(u, v, w):
    """Contour vu de dessus (X, Z), extrudé vers le haut (Y)."""
    return (u, w, v)


def vers_l_horizon(u, v, w):
    """Contour vu de face (X, Y), extrudé en profondeur (Z)."""
    return (u, v, w)


def ruban(m, profil, slots, plan, longueur, bouts=BODY):
    """Profil (u, v) extrudé sur `longueur` centrée : la face de chaque arête du profil prend le
    slot de même rang ; les bouts sont en `bouts`."""
    assert len(slots) == len(profil), "un slot par arête du profil"
    arriere = m.sommets([plan(u, v, -longueur / 2) for u, v in profil])
    avant = m.sommets([plan(u, v, longueur / 2) for u, v in profil])
    n = len(profil)
    for i in range(n):
        j = (i + 1) % n
        m.face([arriere[i], arriere[j], avant[j], avant[i]], slots[i])
    m.face(list(reversed(arriere)), bouts)
    m.face(avant, bouts)


def profil_chanfreine(largeur, hauteur, chanfrein):
    """Section rectangulaire centrée, aux deux arêtes du dessus chanfreinées, depuis le coin bas
    gauche. Ses arêtes, dans l'ordre : dessous, flanc droit, chanfrein droit, dessus, chanfrein
    gauche, flanc gauche."""
    l, h, c = largeur / 2, hauteur / 2, chanfrein
    return [(-l, -h), (l, -h), (l, h - c), (l - c, h), (-l + c, h), (-l, h - c)]


# --- Traits des Notes (docs/art/notes.md §1.3, N1 à N5, N14, N16) --------------------------------
# Les Notes reprennent les traits de la maquette « Cordes » : des bandes lumineuses en relief. Leur
# hauteur compte autant que leur largeur : de loin, un trait en travers n'est vu que par sa tranche.

TRAIT, RELIEF = 0.05, 0.05


def trait(m, points, slot, largeur=TRAIT, hauteur=RELIEF):
    """Trait lumineux le long d'une ligne brisée (X, Z), couché, centré en hauteur."""
    bloc(m, barre_coudee(points, largeur), vers_le_haut, -hauteur / 2, hauteur / 2, slot)


def cadre(m, contour, plan, bas, haut, slot, largeur=TRAIT):
    """Cadre lumineux de `largeur` à l'intérieur d'un contour (u, v), de w = `bas` à w = `haut`."""
    if aire(contour) < 0:
        contour = list(reversed(contour))
    boucles = [m.sommets([plan(u, v, w) for u, v in points])
               for points, w in ((contour, bas), (contour, haut),
                                 (retrait(contour, largeur), haut), (retrait(contour, largeur), bas))]
    for a, b in zip(boucles, boucles[1:] + boucles[:1]):
        m.anneau(a, b, slot)


# --- Icônes de Zone (docs/art/notes.md N6, N8, N9, N12, #230) ------------------------------------
# Dressées face au joueur : le contour est vu de face (X, Y) et les reliefs avancent vers lui (−Z).


def vers_le_joueur(u, v, w):
    """Contour vu de face (X, Y), extrudé vers le joueur (−Z) : w = 0 au plan de l'icône."""
    return (u, v, -w)


def rectangle(cu, cv, largeur, hauteur, angle=0.0):
    """Rectangle (u, v) centré en (cu, cv), `hauteur` le long de la direction `angle` (radians,
    mesuré depuis +v dans le sens horaire, comme une aiguille)."""
    import math
    s, c = math.sin(angle), math.cos(angle)
    l, h = largeur / 2, hauteur / 2
    return [(cu + x * c + y * s, cv - x * s + y * c) for x, y in ((-l, -h), (l, -h), (l, h), (-l, h))]


def bloc(m, contour, plan, bas, haut, slot):
    """Prisme d'un contour (u, v), de w = `bas` à w = `haut`, tout entier dans `slot`."""
    if aire(contour) < 0:
        contour = list(reversed(contour))
    dessous = m.sommets([plan(u, v, bas) for u, v in contour])
    dessus = m.sommets([plan(u, v, haut) for u, v in contour])
    m.face(list(reversed(dessous)), slot)
    m.anneau(dessous, dessus, slot)
    m.face(dessus, slot)
