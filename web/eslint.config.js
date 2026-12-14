// ESLint du front web. La règle du thread audio (CLAUDE.md) vaut pour le JS de process() : dans
// src/temps-reel/, seuls les constructeurs et les méthodes statiques allouent (PRD M12, CA-3).
//
// CA-2 du PRD M18 : un texte affiché par le DOM passe par t(). La règle refuse un littéral qui
// contient une lettre, assigné à textContent, innerText, innerHTML, title, placeholder, ou donné à
// setAttribute pour un attribut visible. banc.html (src/page/) est un outil de développement, exclu
// pour de bon ; src/temps-reel/ a sa propre règle. Les composants Svelte : tests/i18n/balayage.test.ts.

import tseslint from "typescript-eslint";

const METHODE = ":matches(MethodDefinition[kind!='constructor'][static!=true], FunctionDeclaration)";
// Le corps d'une méthode est lui-même une FunctionExpression : les closures sont cherchées dedans.
const CORPS = ":matches(MethodDefinition[kind!='constructor'][static!=true] > FunctionExpression, FunctionDeclaration)";
const message = (quoi) =>
  `${quoi} alloue : interdit dans le code temps réel de src/temps-reel/, hors constructeurs et méthodes statiques`;

const LETTRE = "/[A-Za-zÀ-ÖØ-öø-ÿ]/";
const PROPRIETE = "/^(textContent|innerText|innerHTML|outerHTML|title|placeholder|alt)$/";
const ATTRIBUT = "/^(title|aria-label|aria-description|placeholder|alt)$/";
const AFFICHE = "affiché en dur : le texte passe par t() (PRD M18, src/i18n/)";

/** Les écrans en TS pas encore extraits (PRD M18) : aucun, vérifié par tests/i18n/regle-textes.test.ts (#354). */
const TEXTES_EN_ATTENTE = [];

export default tseslint.config(
  { ignores: ["node_modules/", "dist/"] },
  ...tseslint.configs.recommended,
  {
    files: ["src/temps-reel/**/*.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        { selector: `${METHODE} NewExpression`, message: message("new") },
        { selector: `${METHODE} ObjectExpression`, message: message("Un littéral objet") },
        { selector: `${METHODE} ArrayExpression`, message: message("Un littéral tableau") },
        { selector: `${CORPS} :matches(ArrowFunctionExpression, FunctionExpression)`, message: message("Une closure") },
        { selector: `${METHODE} TemplateLiteral`, message: message("Un gabarit de chaîne") },
        { selector: `${METHODE} SpreadElement`, message: message("Un étalement (...)") },
        {
          selector: `${METHODE} CallExpression[callee.property.name=/^(postMessage|subarray|slice|map|filter|concat|bind|from|of|join|split|toString)$/]`,
          message: message("Cet appel"),
        },
      ],
    },
  },
  {
    files: ["src/**/*.ts"],
    ignores: ["src/temps-reel/**", "src/page/**", ...TEXTES_EN_ATTENTE],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: `AssignmentExpression[left.property.name=${PROPRIETE}] > Literal.right[value=${LETTRE}]`,
          message: `Un littéral ${AFFICHE}`,
        },
        {
          selector: `AssignmentExpression[left.property.name=${PROPRIETE}] > TemplateLiteral.right:has(TemplateElement[value.raw=${LETTRE}])`,
          message: `Un gabarit ${AFFICHE}`,
        },
        {
          selector: `CallExpression[callee.property.name="setAttribute"][arguments.0.value=${ATTRIBUT}][arguments.1.value=${LETTRE}]`,
          message: `Un attribut ${AFFICHE}`,
        },
      ],
    },
  },
);
