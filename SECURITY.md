# Security policy

## Supported versions

Only the latest release, the `main` branch and the online demo at <https://dj-rro.party> receive security fixes.

## Reporting a vulnerability

Please **do not open a public issue** for a vulnerability.

Report it privately through GitHub's private vulnerability reporting: on this repository, open the **Security** tab, then **Report a vulnerability**. Include:

- what is affected (the game in the browser, the container image, the online demo, the native test bench, a script in `tools/`…) and the version or commit;
- the steps to reproduce, and what an attacker could do;
- if you have one, a suggested fix.

The report stays private between you and the maintainers. We will acknowledge it, keep you informed while we investigate, and credit you in the advisory when the fix is published, unless you prefer to stay anonymous.

## Scope

dj-rro runs entirely in the browser: there is no game server and no account, and the player's data stays in their browser. Relevant reports include, for example:

- a crafted Mix, Chart or imported Song that runs code, escapes the page or corrupts the player's saved data;
- a weakness in the container image or in the headers it serves (cross-origin isolation);
- a problem in the CI or in the release workflows of this repository.

Issues in a browser, in Docker or in a third-party dependency should go to their own maintainers; tell us too if dj-rro needs to change because of them.
